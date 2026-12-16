import fs from 'node:fs'
import path from 'node:path'
import { createError } from '../shared/errors.js'
import { emitEvent } from '../shared/events.js'
import { createPublicationRouteHandlers, decoratePublicationSummary } from './publications.js'
import { importLegacyArticles, importTopicPool } from '../domain/importer.js'
import {
  actorDisplay,
  backupList,
  channelDto,
  credentialsPresence,
  currentChannels,
  fileResponse,
  findChannel,
  loadArticleVersion,
  normalizeChecks,
  parseOffset,
  parsePositiveInt,
  preflightForChannel,
  publicSettings,
  rawResponse,
  requireObject,
  requireString,
  resolveAdapter,
  resolveRouteActor,
  stripSnakeKeys,
  validateHttpUrl,
  versionDetail,
  versionSummary,
} from './helpers.js'

const TARGET_GATE_BY_CHANNEL = { 'site-vitepress': 'site', wechat: 'export' }
const PREPARE_JOB_TYPE = { 'site-vitepress': 'site.preview_build', wechat: 'wechat.prepare' }

export function prepareJobTypeFor(channel) {
  if (channel.id === 'site-vitepress') return 'site.preview_build'
  if (channel.id === 'wechat') return 'wechat.prepare'
  return 'manual-export.prepare'
}

export function prepareTargetGateFor(channel) {
  return TARGET_GATE_BY_CHANNEL[channel.id] ?? 'manual'
}

export function registerPreparedArtifacts(services, { article, version, channel, artifacts }) {
  const out = []
  for (const item of Array.isArray(artifacts) ? artifacts : []) {
    if (!item || typeof item !== 'object') continue
    if (typeof item.id === 'string' && item.id.length > 0) {
      try {
        const existing = services.artifacts.get(item.id)
        if (existing) { out.push(existing); continue }
      } catch { /* register new */ }
    }
    if (typeof item.path !== 'string' || typeof item.kind !== 'string') continue
    const registered = services.artifacts.register({
      articleId: article.id,
      versionId: version.id,
      channelId: channel.id,
      ...item,
    })
    out.push(registered)
  }
  return out
}

export function makePrepareHandler(services, { articleId, versionId, channelId, options }) {
  return async ({ job, log }) => {
    const article = services.articles.get(articleId)
    const version = services.versions.get(versionId)
    const channel = findChannel(services, channelId)
    const adapter = resolveAdapter(services, channel)
    if (typeof adapter.prepare !== 'function') throw createError('capability_unavailable', `渠道适配器不支持 prepare：${channel.id}`)
    const result = await adapter.prepare({ article, version, options: options ?? {}, channelId, job, log })
    const registered = registerPreparedArtifacts(services, { article, version, channel, artifacts: result?.artifacts })
    return {
      versionId: version.id,
      contentHash: version.contentHash,
      channelId: channel.id,
      artifacts: registered.map((artifact) => artifact.id),
      summary: result?.summary ?? null,
    }
  }
}

export async function runPreflightForArticle(services, { articleId, body = {}, actor } = {}) {
  const article = services.articles.get(articleId)
  const version = services.versions.getCurrent(article.id)
  const advanceRequested = body.advance === true
  let channels
  if (body.channelIds !== undefined) {
    if (!Array.isArray(body.channelIds)) throw createError('bad_request', 'channelIds 必须是数组', { field: 'channelIds' })
    if (advanceRequested && body.channelIds.length === 0) {
      throw createError('bad_request', 'advance 预检需要至少评估 site-vitepress 或指定渠道', { field: 'channelIds' })
    }
    channels = [...new Set(body.channelIds.map((id) => requireString(id, 'channelIds')))]
      .map((id) => findChannel(services, id))
  } else {
    channels = currentChannels(services).filter((channel) => channel.enabled)
  }
  if (advanceRequested && !channels.some((channel) => channel.id === 'site-vitepress')) {
    // advance must always evaluate the default site gate (contract §2.3/§12.4).
    channels = [...channels, findChannel(services, 'site-vitepress')]
  }
  const results = []
  for (const channel of channels) {
    results.push(await preflightForChannel(services, { article, version, channel, target: { channelId: channel.id, gate: null }, options: body.options }))
  }
  const allChecks = results.flatMap((result) => result.checks)
  services.db.transaction(() => emitEvent(services.events, {
    action: 'preflight.completed', entityType: 'article', entityId: article.id, actor,
    payload: {
      articleId: article.id,
      versionId: version?.id ?? null,
      contentHash: version?.contentHash ?? null,
      checks: allChecks,
      results: results.map((result) => ({ channelId: result.channelId, adapterId: result.adapterId, checks: result.checks, gateStatus: result.gateStatus })),
    },
  }))
  if (body.advance === true && version) {
    const siteResult = results.find((result) => result.channelId === 'site-vitepress')
    const noSiteBlockers = Boolean(siteResult && siteResult.gateStatus && siteResult.gateStatus.site === true)
    const current = services.articles.get(article.id)
    if (noSiteBlockers && ['drafting', 'in_review', 'needs_revision'].includes(current.status)) {
      if (current.status === 'drafting') {
        // Contract §2.3 special advance: drafting -> ready via preflight (not a general state-machine edge);
        // write one status_changed event (from drafting to ready).
        services.db.transaction(() => {
          const latest = services.articles.get(article.id)
          if (latest.status !== 'drafting') return
          const at = services.clock.now()
          const nextRevision = Number(latest.revision) + 1
          services.db.run("UPDATE articles SET status = 'ready', revision = ?, updated_at = ? WHERE id = ?", nextRevision, at, article.id)
          emitEvent(services.events, {
            action: 'article.status_changed', entityType: 'article', entityId: article.id, actor,
            payload: { from: 'drafting', to: 'ready', reason: 'preflight.advance', revision: nextRevision },
          })
        })
      } else {
        services.articles.updateStatus(article.id, { to: 'ready', reason: 'preflight.advance' }, { actor })
      }
    }
  }
  return { articleId: article.id, versionId: version?.id ?? null, contentHash: version?.contentHash ?? null, results }
}

function createHandlers(services, config) {
  const pub = createPublicationRouteHandlers({ services, config })
  const loadArticleWithDetail = (id) => {
    const article = services.articles.get(id)
    const decorated = { ...article, publications: (article.publications ?? []).map((publication) => decoratePublicationSummary(services, publication)) }
    const versions = services.versions.list(id).map(versionSummary)
    const tasks = services.tasks ? services.tasks.list({ articleId: id }) : []
    const comments = services.comments ? services.comments.list({ entityType: 'article', entityId: id }) : []
    const checklists = tasks.map((task) => ({ taskId: task.id, items: task.checklist ?? [] }))
    return { ...decorated, versions, tasks, comments, checklists }
  }

  async function getState(ctx) {
    const revision = services.db.getRevision()
    const etag = `W/"${revision}"`
    const ifNoneMatch = ctx.req.headers?.['if-none-match']
    if (typeof ifNoneMatch === 'string' && (ifNoneMatch.trim() === etag || ifNoneMatch.trim() === `"${revision}"`)) {
      return rawResponse({ status: 304, headers: { ETag: etag } })
    }
    const articles = services.articles.list().map((article) => ({
      ...article,
      publications: (article.publications ?? []).map((publication) => decoratePublicationSummary(services, publication)),
      channelBadges: (article.publications ?? []).map((publication) => ({ channelId: publication.channelId, status: publication.status, staleAt: publication.staleAt ?? null })),
    }))
    const data = {
      revision,
      ideas: services.ideas.list(),
      articles,
      tasks: services.tasks ? services.tasks.list() : [],
      channels: currentChannels(services).map(channelDto),
      credentials: { yuque: await credentialsPresence(services) },
      jobs: { active: services.jobs.listActive(), recent: services.jobs.listRecent(20) },
      settings: publicSettings(services),
      backups: backupList(services),
      serverTime: services.clock.now(),
    }
    return rawResponse({ status: 200, headers: { ETag: etag }, data })
  }

  async function getArticle(ctx) {
    return loadArticleWithDetail(ctx.params.id)
  }

  async function getArticleVersions(ctx) {
    services.articles.get(ctx.params.id)
    return services.versions.list(ctx.params.id).map(versionSummary)
  }

  async function getArticleVersion(ctx) {
    services.articles.get(ctx.params.id)
    const version = loadArticleVersion(services, ctx.params.id, ctx.params.versionId)
    return versionDetail(version, services)
  }

  async function getJob(ctx) {
    return services.jobs.get(ctx.params.id)
  }

  async function getJobLog(ctx) {
    const job = services.jobs.get(ctx.params.id)
    const offset = ctx.query.has('offset') ? parseOffset(ctx.query.get('offset')) : undefined
    const limit = ctx.query.has('limit') ? parsePositiveInt(ctx.query.get('limit'), { field: 'limit', min: 1, max: 262144 }) : undefined
    try {
      return services.logs.readTail(job.id, { ...(offset !== undefined ? { offset } : {}), ...(limit !== undefined ? { limit } : {}) })
    } catch (error) {
      if (error?.code === 'not_found') return { offset: 0, nextOffset: 0, truncated: false, text: '' }
      throw error
    }
  }

  async function getArtifactFile(ctx) {
    const resolved = services.artifacts.resolveFile(ctx.params.id)
    return fileResponse({ path: resolved.path, mime: resolved.mime, size: resolved.size, fileName: path.basename(resolved.path) })
  }

  async function getBackups() {
    return { backups: backupList(services) }
  }

  async function getChannelHealth(ctx) {
    const channel = findChannel(services, ctx.params.id)
    const adapter = resolveAdapter(services, channel)
    if (typeof adapter.healthCheck !== 'function') throw createError('capability_unavailable', `渠道适配器不支持 healthCheck：${channel.id}`)
    const remote = ['1', 'true'].includes(String(ctx.query.get('remote') ?? ''))
    const result = await adapter.healthCheck({ remote })
    return {
      channelId: channel.id,
      adapterId: channel.adapterId,
      name: channel.name,
      enabled: channel.enabled,
      tier: adapter.tier ?? channel.capabilities?.tier ?? null,
      capabilities: channel.capabilities ?? {},
      credentials: {},
      healthy: result?.ok !== false && result?.healthy !== false,
      remote,
      checks: Array.isArray(result?.checks) ? result.checks : [],
      ...(result?.detail !== undefined ? { detail: result.detail } : {}),
    }
  }

  async function createIdea(ctx) {
    return services.ideas.create(ctx.body, { actor: ctx.actor })
  }

  async function updateIdea(ctx) {
    return services.ideas.update(ctx.params.id, ctx.body, { actor: ctx.actor })
  }

  async function importIdeas(ctx) {
    const body = ctx.body && typeof ctx.body === 'object' ? ctx.body : {}
    return importTopicPool(services, { path: body.path, actor: ctx.actor })
  }

  async function importLegacy(ctx) {
    const body = ctx.body && typeof ctx.body === 'object' ? ctx.body : {}
    return importLegacyArticles(services, { path: body.path, actor: ctx.actor })
  }

  async function createArticle(ctx) {
    return services.articles.create(ctx.body, { actor: ctx.actor })
  }

  async function updateArticle(ctx) {
    return services.articles.update(ctx.params.id, ctx.body, { actor: ctx.actor })
  }

  async function updateArticleStatus(ctx) {
    const body = requireObject(ctx.body)
    const to = requireString(body.to, 'to')
    return services.articles.updateStatus(ctx.params.id, { to, reason: typeof body.reason === 'string' ? body.reason : undefined }, { actor: ctx.actor })
  }

  async function refreshArticle(ctx) {
    const body = ctx.body && typeof ctx.body === 'object' ? ctx.body : {}
    const article = services.articles.get(ctx.params.id)
    const source = services.yuqueSource
    if (!source || typeof source.fetchDocument !== 'function') {
      throw createError('external_auth', '语雀来源连接器尚未接入（T7）', { articleId: article.id })
    }
    const result = await services.versions.refresh({
      articleId: article.id,
      fetchDocument: async ({ article: articleArg }) => source.fetchDocument({ article: articleArg, config: services.config, services, options: body.options ?? {} }),
      actor: ctx.actor,
    })
    for (const publicationId of result.stalePublicationIds ?? []) services.confirm.invalidateTokens(publicationId, 'version_changed')
    return result
  }

  async function preflightArticle(ctx) {
    return runPreflightForArticle(services, { articleId: ctx.params.id, body: ctx.body && typeof ctx.body === 'object' ? ctx.body : {}, actor: ctx.actor })
  }

  async function prepareArticle(ctx) {
    const body = requireObject(ctx.body)
    const channelId = requireString(body.channelId, 'channelId')
    const article = services.articles.get(ctx.params.id)
    const channel = findChannel(services, channelId)
    const version = article.currentVersionId ? services.versions.get(article.currentVersionId) : null
    const targetGate = prepareTargetGateFor(channel)
    const isManualExport = channel.id === 'wechat' || channel.id === 'jianshu' || channel.id === 'generic' || channel.adapterId === 'manual-export'
    const preflightOptions = isManualExport ? { ...(body.options && typeof body.options === 'object' ? body.options : {}), resolveAssets: true } : body.options
    const preflight = await preflightForChannel(services, { article, version, channel, target: { channelId: channel.id, gate: targetGate }, options: preflightOptions })
    if (!preflight.gateStatus[targetGate]) {
      throw createError('preflight_failed', `渠道预检存在阻断项（gate=${targetGate}）`, { checks: preflight.checks, gateStatus: preflight.gateStatus, channelId: channel.id, gate: targetGate })
    }
    const options = body.options && typeof body.options === 'object' ? body.options : {}
    const jobType = prepareJobTypeFor(channel)
    const handler = makePrepareHandler(services, { articleId: article.id, versionId: version.id, channelId: channel.id, options })
    const job = services.queue.enqueue({
      type: jobType,
      payload: { articleId: article.id, versionId: version.id, contentHash: version.contentHash, channelId: channel.id, options },
      articleId: article.id,
      channelId: channel.id,
      actor: ctx.actor,
      timeoutMs: config.queue?.jobTimeoutDefaults?.[jobType] ?? config.previewTimeoutMs ?? 300000,
      handler,
    })
    return { jobId: job.id }
  }

  async function reviewArticle(ctx) {
    const body = requireObject(ctx.body)
    const conclusion = requireString(body.conclusion, 'conclusion')
    if (!['pass', 'changes_requested', 'notes'].includes(conclusion)) {
      throw createError('bad_request', 'review conclusion 非法', { field: 'conclusion' })
    }
    if (body.note !== undefined && body.note !== null && typeof body.note !== 'string') throw createError('bad_request', 'note 必须是字符串', { field: 'note' })
    if (body.checklist !== undefined && !Array.isArray(body.checklist)) throw createError('bad_request', 'checklist 必须是数组', { field: 'checklist' })
    const article = services.articles.get(ctx.params.id)
    let version
    if (body.versionId) {
      version = loadArticleVersion(services, article.id, String(body.versionId))
    } else if (article.currentVersionId) {
      version = services.versions.get(article.currentVersionId)
    }
    if (!version) throw createError('bad_request', '审校需要已有版本', { field: 'versionId' })
    const note = typeof body.note === 'string' ? body.note : null
    const checklist = Array.isArray(body.checklist) ? body.checklist : null
    const event = services.db.transaction(() => emitEvent(services.events, {
      action: 'review.completed',
      entityType: 'article',
      entityId: article.id,
      actor: ctx.actor,
      payload: {
        articleId: article.id,
        versionId: version.id,
        contentHash: version.contentHash,
        conclusion,
        note,
        checklist,
        actor: ctx.actor,
      },
    }))
    return {
      review: {
        id: event?.id ?? null,
        conclusion,
        note,
        versionId: version.id,
        contentHash: version.contentHash,
        actor: ctx.actor,
        createdAt: event?.createdAt ?? services.clock.now(),
      },
    }
  }

  async function addArticleComment(ctx) {
    const body = requireObject(ctx.body)
    const text = typeof body.body === 'string' ? body.body : body.text
    return services.comments.create({ entityType: 'article', entityId: ctx.params.id, body: text, actor: ctx.actor })
  }

  async function addTaskComment(ctx) {
    const body = requireObject(ctx.body)
    const text = typeof body.body === 'string' ? body.body : body.text
    return services.comments.create({ entityType: 'task', entityId: ctx.params.id, body: text, actor: ctx.actor })
  }

  async function addArticleLink(ctx) {
    const body = requireObject(ctx.body)
    return services.links.add({
      entityType: 'article',
      entityId: ctx.params.id,
      kind: body.kind,
      label: body.label,
      url: body.url,
      actor: ctx.actor,
    })
  }

  async function deleteLink(ctx) {
    const removed = services.links.removeById(ctx.params.id, { actor: ctx.actor })
    return { id: removed.id, deleted: true }
  }

  async function createTask(ctx) {
    return services.tasks.create(ctx.body, { actor: ctx.actor })
  }

  async function updateTask(ctx) {
    return services.tasks.update(ctx.params.id, ctx.body, { actor: ctx.actor })
  }

  async function configureChannel(ctx) {
    const body = requireObject(ctx.body)
    const channel = findChannel(services, ctx.params.id)
    const adapter = resolveAdapter(services, channel)
    const schema = adapter.configSchema && typeof adapter.configSchema === 'object' ? adapter.configSchema : {}
    const properties = schema.properties && typeof schema.properties === 'object' ? schema.properties : {}
    const allowedKeys = Object.keys(properties)
    for (const key of Object.keys(body)) {
      if (/(secret|token|password|credential|api[_-]?key)/i.test(key)) throw createError('bad_request', `渠道配置不允许密钥字段：${key}`, { field: key })
      if (!allowedKeys.includes(key)) throw createError('bad_request', `渠道配置字段不支持：${key}`, { field: key })
      const spec = properties[key]
      if (spec?.type === 'string' && typeof body[key] !== 'string') throw createError('bad_request', `渠道配置字段类型非法：${key}`, { field: key })
    }
    const nextConfig = { ...(channel.config ?? {}), ...body }
    const at = services.clock.now()
    services.db.transaction(() => {
      services.db.run('UPDATE channels SET config_json = ?, updated_at = ? WHERE id = ?', JSON.stringify(nextConfig), at, channel.id)
      emitEvent(services.events, { action: 'channel.configured', entityType: 'channel', entityId: channel.id, actor: ctx.actor, payload: { channelId: channel.id, fields: Object.keys(body) } })
    })
    const updated = findChannel(services, channel.id)
    return { channel: channelDto(updated) }
  }

  async function setCredential(ctx) {
    const body = requireObject(ctx.body)
    const key = typeof body.key === 'string' ? body.key : ''
    if (key !== 'yuque.token') throw createError('unknown_credential_key', `凭证 key 不在 Phase 1 白名单：${key || '(empty)'}`, { key })
    const value = requireString(body.value, 'value', { max: 4096 })
    await services.credentials.set('yuque.token', value)
    services.db.transaction(() => emitEvent(services.events, { action: 'credential.updated', entityType: 'credentials', entityId: 'yuque.token', actor: ctx.actor, payload: { key: 'yuque.token', configured: true } }))
    const presence = await credentialsPresence(services)
    return { key: 'yuque.token', configured: presence.configured, source: presence.source }
  }

  async function backupExport(ctx) {
    const stored = services.snapshot.writeStored({ reason: 'manual' })
    services.db.transaction(() => emitEvent(services.events, { action: 'snapshot.exported', entityType: 'snapshot', entityId: stored.id, actor: ctx.actor, payload: { snapshotId: stored.id, bytes: stored.bytes, revision: stored.revision, reason: stored.reason } }))
    return { snapshotId: stored.id, path: stored.path, bytes: stored.bytes, revision: stored.revision }
  }

  async function backupRestore(ctx) {
    const body = requireObject(ctx.body)
    const snapshotId = requireString(body.snapshotId, 'snapshotId')
    if (body.confirm !== true) throw createError('confirm_required', '恢复快照需要 confirm:true', { field: 'confirm' })
    const restored = services.snapshot.restore({ snapshotId, confirm: true })
    return restored
  }

  async function retryPrepare(ctx) {
    const original = services.jobs.get(ctx.params.id)
    const channelId = original.payload?.channelId ?? null
    let handler
    if (channelId && original.articleId && original.payload?.versionId) {
      handler = makePrepareHandler(services, {
        articleId: original.articleId,
        versionId: original.payload.versionId,
        channelId,
        options: original.payload.options ?? {},
      })
    }
    const retried = await services.queue.retryPrepare(original.id, { handler, channelId, actor: ctx.actor })
    return { jobId: retried.id, job: retried }
  }

  return {
    getState, getArticle, getArticleVersions, getArticleVersion, getJob, getJobLog, getArtifactFile,
    getBackups, getChannelHealth, createIdea, updateIdea, importIdeas, importLegacy, createArticle,
    updateArticle, updateArticleStatus, refreshArticle, preflightArticle, prepareArticle, reviewArticle,
    addArticleComment, addTaskComment, addArticleLink, deleteLink, createTask, updateTask, configureChannel,
    setCredential, backupExport, backupRestore, retryPrepare, pub,
  }
}

function compileRoutes(services, config) {
  const h = createHandlers(services, config)
  return [
    { method: 'GET', path: '/ping', handler: (ctx) => ({ pong: true, plugin: 'personal-content-workbench', version: config.appVersion, time: services.clock.nowIso() }) },
    { method: 'GET', path: '/state', handler: h.getState },
    { method: 'GET', path: '/articles/:id', handler: h.getArticle },
    { method: 'GET', path: '/articles/:id/versions', handler: h.getArticleVersions },
    { method: 'GET', path: '/articles/:id/versions/:versionId', handler: h.getArticleVersion },
    { method: 'GET', path: '/publications/:id', handler: h.pub.getOne },
    { method: 'GET', path: '/jobs/:id', handler: h.getJob },
    { method: 'GET', path: '/jobs/:id/log', handler: h.getJobLog },
    { method: 'GET', path: '/artifacts/:id/file', handler: h.getArtifactFile },
    { method: 'GET', path: '/channels/:id/health', handler: h.getChannelHealth },
    { method: 'GET', path: '/backups', handler: h.getBackups },
    { method: 'POST', path: '/ideas', handler: h.createIdea },
    { method: 'POST', path: '/ideas/import', handler: h.importIdeas },
    { method: 'POST', path: '/ideas/:id', handler: h.updateIdea },
    { method: 'POST', path: '/articles/import-legacy', handler: h.importLegacy },
    { method: 'POST', path: '/articles', handler: h.createArticle },
    { method: 'POST', path: '/articles/:id', handler: h.updateArticle },
    { method: 'POST', path: '/articles/:id/status', handler: h.updateArticleStatus },
    { method: 'POST', path: '/articles/:id/yuque/refresh', handler: h.refreshArticle },
    { method: 'POST', path: '/articles/:id/preflight', handler: h.preflightArticle },
    { method: 'POST', path: '/articles/:id/prepare', handler: h.prepareArticle },
    { method: 'POST', path: '/articles/:id/review', handler: h.reviewArticle },
    { method: 'POST', path: '/articles/:id/comments', handler: h.addArticleComment },
    { method: 'POST', path: '/articles/:id/links', handler: h.addArticleLink },
    { method: 'POST', path: '/links/:id/delete', handler: h.deleteLink },
    { method: 'POST', path: '/tasks', handler: h.createTask },
    { method: 'POST', path: '/tasks/:id', handler: h.updateTask },
    { method: 'POST', path: '/tasks/:id/comments', handler: h.addTaskComment },
    { method: 'POST', path: '/channels/:id/config', handler: h.configureChannel },
    { method: 'POST', path: '/credentials', handler: h.setCredential },
    { method: 'POST', path: '/publications/request', handler: h.pub.request },
    { method: 'POST', path: '/publications/mark-published', handler: h.pub.markPublished },
    { method: 'POST', path: '/publications/:id/confirm', handler: h.pub.confirm },
    { method: 'POST', path: '/publications/:id/gate-a-challenge', handler: h.pub.gateAChallenge },
    { method: 'POST', path: '/publications/:id/gate-b-challenge', handler: h.pub.gateBChallenge },
    { method: 'POST', path: '/publications/:id/cancel', handler: h.pub.cancel },
    { method: 'POST', path: '/publications/:id/verify', handler: h.pub.verify },
    { method: 'POST', path: '/backup/export', handler: h.backupExport },
    { method: 'POST', path: '/backup/restore', handler: h.backupRestore },
    { method: 'POST', path: '/jobs/:id/retry-prepare', handler: h.retryPrepare },
  ]
}

function matchPath(routeSegments, pathSegments) {
  if (routeSegments.length !== pathSegments.length) return null
  const params = {}
  for (let i = 0; i < routeSegments.length; i += 1) {
    const segment = routeSegments[i]
    if (segment.startsWith(':')) {
      try { params[segment.slice(1)] = decodeURIComponent(pathSegments[i]) } catch { return null }
    } else if (segment !== pathSegments[i]) {
      return null
    }
  }
  return params
}

export function createRouter({ services, config }) {
  const routes = compileRoutes(services, config).map((route) => {
    const segments = route.path.split('/').filter(Boolean)
    const staticCount = segments.filter((segment) => !segment.startsWith(':')).length
    return { ...route, segments, staticCount }
  }).sort((a, b) => b.staticCount - a.staticCount)
  return {
    routes,
    dispatch({ method, path: pathname, req, query, body }) {
      const pathSegments = String(pathname).split('/').filter(Boolean)
      let methodMatched = false
      for (const route of routes) {
        const params = matchPath(route.segments, pathSegments)
        if (!params) continue
        if (route.method !== method) { methodMatched = true; continue }
        const ctx = {
          services,
          config,
          req,
          params,
          query,
          body,
          actor: resolveRouteActor(services),
        }
        return { matched: true, handler: route.handler, ctx }
      }
      if (methodMatched) {
        return { matched: false, methodNotAllowed: true, allowed: [...new Set(routes.filter((route) => matchPath(route.segments, pathSegments)).map((route) => route.method))] }
      }
      return { matched: false, methodNotAllowed: false }
    },
  }
}
