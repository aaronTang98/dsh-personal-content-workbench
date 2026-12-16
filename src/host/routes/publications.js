import { createError, normalizeError } from '../shared/errors.js'
import { emitEvent } from '../shared/events.js'
import { computeActionDigest, buildEvidenceHash } from '../domain/confirm.js'
import { publicationToDto, jobToDto, versionToDto } from '../domain/dto.js'
import { redactText } from '../domain/redact.js'
import {
  actorDisplay,
  findChannel,
  preflightForChannel,
  resolveAdapter,
  validateHttpUrl,
  requireObject,
  requireString,
} from './helpers.js'

function parseJson(value, fallback) {
  if (value === null || value === undefined) return fallback
  try { return JSON.parse(value) } catch { return fallback }
}

function nowOf(services) {
  return services.clock.now()
}

function pubDto(row) {
  return publicationToDto(row)
}

function jobsForPublication(services, publicationId) {
  return services.db.query('SELECT * FROM jobs WHERE publication_id = ? ORDER BY created_at DESC, rowid DESC', publicationId).map(jobToDto)
}

function gateAChallengeAvailability(services, row) {
  try {
    if (!row || row.status !== 'pending' || row.gate_a_confirm_by) return false
    const article = services.articles.get(row.article_id)
    if (article.currentVersionId !== row.version_id) return false
    const version = services.versions.get(row.version_id)
    return hasRecentSitePreview(services, row.article_id, version)
  } catch {
    return false
  }
}

export function decoratePublicationSummary(services, publication) {
  let row = null
  try { row = loadPublicationRow(services, publication.id) } catch { row = null }
  const jobs = jobsForPublication(services, publication.id)
  return {
    ...publication,
    latestJobId: jobs[0]?.id ?? null,
    gateAChallengeAvailable: row ? gateAChallengeAvailability(services, row) : Boolean(publication.gateAChallengeAvailable),
    gateBChallengeAvailable: row
      ? row.status === 'pending' && Boolean(row.gate_a_confirmed_at) && Boolean(row.gate_a_result_json)
      : Boolean(publication.gateBChallengeAvailable),
  }
}

function pubDetail(services, row) {
  const jobs = jobsForPublication(services, row.id)
  return { ...decoratePublicationSummary(services, pubDto(row)), jobs }
}

function loadPublicationRow(services, id) {
  const row = services.db.get('SELECT * FROM publications WHERE id = ?', id)
  if (!row) throw createError('not_found', `发布记录不存在：${String(id)}`, { publicationId: id })
  return row
}

function adapterIdOf(channel, adapter) {
  return channel.adapterId ?? adapter?.id ?? channel.id
}

function makeDigest({ article, version, channel, adapter, publicationId, gate, options, evidence }) {
  const input = {
    v: 1,
    publicationId,
    articleId: article.id,
    versionId: version.id,
    contentHash: version.contentHash,
    channelId: channel.id,
    adapterId: adapterIdOf(channel, adapter),
    gate,
    options: options ?? {},
  }
  const digestInput = {
    publicationId: input.publicationId,
    articleId: input.articleId,
    versionId: input.versionId,
    contentHash: input.contentHash,
    channelId: input.channelId,
    adapterId: input.adapterId,
    gate: input.gate,
    options: input.options,
  }
  if (gate === 'B') digestInput.buildEvidenceHash = buildEvidenceHash(evidence ?? {})
  return computeActionDigest(digestInput)
}

function actionSummaryFor(gate, article, channel, version) {
  const title = article?.title ?? ''
  if (gate === 'A') return `Gate A：对《${title}》执行站点构建/审校前阶段（渠道 ${channel.name}，版本 v${version.versionNo}）`
  return `Gate B：确认后将执行不可逆发布（站点 deploy，渠道 ${channel.name}，版本 v${version.versionNo}）`
}

function targetInfo(services, channel, version, options) {
  const channelConfig = channel.config ?? {}
  return {
    repo: channelConfig.blogRepoDir ?? services.config.blogRepoDir ?? null,
    branch: channelConfig.branch ?? 'master',
    siteBaseUrl: channelConfig.siteBaseUrl ?? services.config.siteBaseUrl ?? null,
    pagesRepoUrl: channelConfig.pagesRepoUrl ?? services.config.pagesRepoUrl ?? null,
    contentHash: version.contentHash,
    versionId: version.id,
    options: options ?? {},
  }
}

function hasRecentSitePreview(services, articleId, version) {
  const rows = services.db.query("SELECT * FROM jobs WHERE article_id = ? AND type = 'site.preview_build' AND status = 'succeeded' ORDER BY created_at DESC, rowid DESC LIMIT 20", articleId)
  return rows.some((row) => {
    const payload = parseJson(row.payload_json, {}) ?? {}
    const result = parseJson(row.result_json, {}) ?? {}
    const payloadMatch = (payload.versionId && payload.versionId === version.id) || (payload.contentHash && payload.contentHash === version.contentHash)
    const resultMatch = (result.versionId && result.versionId === version.id) || (result.contentHash && result.contentHash === version.contentHash)
    return payloadMatch || resultMatch
  })
}

async function previewMatchesCurrentRepo(services, { articleId, version, channel, options }) {
  const adapter = resolveAdapter(services, channel)
  if (typeof adapter.repoState !== 'function') return hasRecentSitePreview(services, articleId, version)
  const rows = services.db.query("SELECT * FROM jobs WHERE article_id = ? AND type = 'site.preview_build' AND status = 'succeeded' ORDER BY created_at DESC, rowid DESC LIMIT 20", articleId)
  const matching = rows.filter((row) => {
    const payload = parseJson(row.payload_json, {}) ?? {}
    const result = parseJson(row.result_json, {}) ?? {}
    const payloadMatch = (payload.versionId && payload.versionId === version.id) || (payload.contentHash && payload.contentHash === version.contentHash)
    const resultMatch = (result.versionId && result.versionId === version.id) || (result.contentHash && result.contentHash === version.contentHash)
    return payloadMatch || resultMatch
  })
  if (matching.length === 0) return false
  const current = await adapter.repoState({ options })
  if (!current || !current.repoHead) return false
  return matching.some((row) => {
    const result = parseJson(row.result_json, {}) ?? {}
    const summary = result.summary && typeof result.summary === 'object' ? result.summary : result
    if (typeof summary.repoHeadBefore !== 'string' || summary.repoHeadBefore.length === 0) return false
    const previewStatus = Array.isArray(summary.repoStatusBefore) ? summary.repoStatusBefore : []
    const currentStatus = Array.isArray(current.repoStatus) ? current.repoStatus : []
    return summary.repoHeadBefore === current.repoHead &&
      Boolean(summary.repoDirtyBefore) === Boolean(current.repoDirty) &&
      JSON.stringify(previewStatus) === JSON.stringify(currentStatus)
  })
}

function normalizeGateResult(result, version, job) {
  const src = result && typeof result === 'object' ? (result.gateResult && typeof result.gateResult === 'object' ? result.gateResult : result) : {}
  return {
    contentHash: version.contentHash,
    commitBefore: src.commitBefore ?? null,
    commitAfter: src.commitAfter ?? null,
    changedFiles: Array.isArray(src.changedFiles) ? src.changedFiles.map(String) : [],
    artifactPaths: Array.isArray(src.artifactPaths) ? src.artifactPaths.map(String) : [],
    review: src.review && typeof src.review === 'object' ? src.review : { ok: true },
    logPath: job?.logPath ?? null,
    ...(src.stub === true ? { stub: true } : {}),
  }
}

function errorString(error) {
  const code = error?.code ?? 'publication_failed'
  const message = String(error?.message ?? error ?? 'publication failed')
  return `${code}: ${message}`
}

function enqueueGateA(services, { article, version, publication, channel, adapter, options, actor }) {
  const job = services.queue.enqueue({
    type: 'site.sync_build',
    payload: { articleId: article.id, versionId: version.id, contentHash: version.contentHash, publicationId: publication.id, channelId: channel.id, options },
    articleId: article.id,
    channelId: channel.id,
    publicationId: publication.id,
    actor,
    timeoutMs: services.config.queue?.jobTimeoutDefaults?.['site.sync_build'] ?? services.config.previewTimeoutMs ?? 300000,
    handler: async ({ job: jobDto, log }) => {
      if (typeof adapter.gateA === 'function') {
        const out = await adapter.gateA({ article, version, publication: pubDto(publication), options, job: jobDto, log })
        return { gateResult: normalizeGateResult(out, version, jobDto) }
      }
      if (typeof adapter.syncBuild === 'function') {
        const out = await adapter.syncBuild({ article, version, publication: pubDto(publication), options, job: jobDto, log })
        return { gateResult: normalizeGateResult(out, version, jobDto) }
      }
      return { gateResult: normalizeGateResult({ stub: true }, version, jobDto) }
    },
    hooks: {
      onSucceeded: (jobDto) => {
        const current = services.db.get('SELECT * FROM publications WHERE id = ?', publication.id)
        if (!current || current.status !== 'pending' || !current.gate_a_confirm_by) return
        const gateResult = jobDto?.result?.gateResult ?? normalizeGateResult(jobDto?.result, version, jobDto)
        const at = nowOf(services)
        services.db.transaction(() => {
          services.db.run('UPDATE publications SET gate_a_result_json = ?, updated_at = ? WHERE id = ?', JSON.stringify(gateResult), at, publication.id)
          emitEvent(services.events, {
            action: 'publication.gate_a_stage_succeeded',
            entityType: 'publication',
            entityId: publication.id,
            actor,
            payload: {
              publicationId: publication.id,
              gate: 'A',
              contentHash: version.contentHash,
              changedFiles: gateResult.changedFiles ?? [],
              artifactPaths: gateResult.artifactPaths ?? [],
              buildEvidenceHash: buildEvidenceHash(gateResult),
            },
          })
        })
      },
      onFailed: (failedJob, error, meta = {}) => {
        const current = services.db.get('SELECT * FROM publications WHERE id = ?', publication.id)
        if (!current || ['not_applicable', 'published', 'manual_done'].includes(current.status)) return
        const at = nowOf(services)
        const appError = normalizeError(error, 'publication_failed')
        const safeMessage = redactText(`${appError.code ?? 'publication_failed'}: ${appError.message ?? appError}`, services.secretsRegistry)
        services.db.transaction(() => {
          services.db.run("UPDATE publications SET status = 'failed', error = ?, outcome_unknown = ?, updated_at = ? WHERE id = ?", safeMessage, meta.timedOut ? 1 : 0, at, publication.id)
          emitEvent(services.events, {
            action: 'publication.gate_a_stage_failed', entityType: 'publication', entityId: publication.id, actor,
            payload: { publicationId: publication.id, gate: 'A', code: appError.code ?? 'publication_failed', message: appError.message ?? safeMessage, timedOut: Boolean(meta.timedOut) },
          })
          emitEvent(services.events, {
            action: 'publication.failed', entityType: 'publication', entityId: publication.id, actor,
            payload: { publicationId: publication.id, gate: 'A', code: appError.code ?? 'publication_failed', message: appError.message ?? safeMessage, outcomeUnknown: Boolean(meta.timedOut) },
          })
        })
        try {
          const currentArticle = services.articles.get(article.id)
          if (currentArticle.status === 'publishing') services.articles.updateStatus(article.id, { to: 'ready', reason: 'gate-a-failed' }, { actor })
        } catch { /* ignore */ }
      },
    },
  })
  return job
}

function enqueueGateB(services, { article, version, publication, channel, adapter, options, actor }) {
  const job = services.queue.enqueue({
    type: 'site.deploy',
    payload: { articleId: article.id, versionId: version.id, contentHash: version.contentHash, publicationId: publication.id, channelId: channel.id, options },
    articleId: article.id,
    channelId: channel.id,
    publicationId: publication.id,
    actor,
    timeoutMs: services.config.queue?.jobTimeoutDefaults?.['site.deploy'] ?? services.config.deployTimeoutMs ?? 600000,
    handler: async ({ job: jobDto, log }) => {
      if (typeof adapter.publish !== 'function') throw createError('capability_unavailable', '渠道适配器不支持 publish')
      const out = await adapter.publish({ article, version, publication: pubDto(publication), options, job: jobDto, log })
      if (out && typeof out === 'object' && out.ok === false) {
        const err = createError(out.code ?? 'publication_failed', out.message ?? out.error ?? '发布失败')
        if (out.outcomeUnknown) err.outcomeUnknown = true
        throw err
      }
      return out && typeof out === 'object' ? out : { ok: true }
    },
    hooks: {
      onSucceeded: (jobDto) => {
        const current = services.db.get('SELECT * FROM publications WHERE id = ?', publication.id)
        if (!current) return
        const at = nowOf(services)
        const result = jobDto?.result && typeof jobDto.result === 'object' ? jobDto.result : {}
        const targetUrl = result.targetUrl ?? result.url ?? null
        const deploySha = result.deploySha ?? result.sha ?? null
        const meta = { ...(parseJson(current.meta_json, {}) ?? {}), deployShaSource: deploySha ? 'publish' : 'unavailable' }
        services.db.transaction(() => {
          services.db.run(
            "UPDATE publications SET status = 'published', target_url = ?, deploy_sha = ?, published_at = ?, error = NULL, outcome_unknown = 0, meta_json = ?, updated_at = ? WHERE id = ?",
            targetUrl, deploySha, at, JSON.stringify(meta), at, publication.id,
          )
          emitEvent(services.events, {
            action: 'publication.published', entityType: 'publication', entityId: publication.id, actor,
            payload: { publicationId: publication.id, articleId: article.id, channelId: channel.id, targetUrl, deploySha, publishedAt: at },
          })
        })
        try {
          const currentArticle = services.articles.get(article.id)
          if (currentArticle.status === 'publishing') services.articles.updateStatus(article.id, { to: 'published', reason: 'publication.published' }, { actor })
        } catch { /* ignore */ }
      },
      onFailed: (failedJob, error, meta = {}) => {
        const current = services.db.get('SELECT * FROM publications WHERE id = ?', publication.id)
        if (!current || ['not_applicable', 'published', 'manual_done'].includes(current.status)) return
        const at = nowOf(services)
        const appError = normalizeError(error, 'publication_failed')
        const safeMessage = redactText(`${appError.code ?? 'publication_failed'}: ${appError.message ?? appError}`, services.secretsRegistry)
        const outcomeUnknown = Boolean(meta.timedOut) || Boolean(appError.outcomeUnknown)
        services.db.transaction(() => {
          services.db.run("UPDATE publications SET status = 'failed', error = ?, outcome_unknown = ?, updated_at = ? WHERE id = ?", safeMessage, outcomeUnknown ? 1 : 0, at, publication.id)
          emitEvent(services.events, {
            action: 'publication.failed', entityType: 'publication', entityId: publication.id, actor,
            payload: { publicationId: publication.id, gate: 'B', code: appError.code ?? 'publication_failed', message: appError.message ?? safeMessage, outcomeUnknown, timedOut: Boolean(meta.timedOut) },
          })
        })
        try {
          const currentArticle = services.articles.get(article.id)
          if (currentArticle.status === 'publishing') services.articles.updateStatus(article.id, { to: 'ready', reason: 'publication.failed' }, { actor })
        } catch { /* ignore */ }
      },
      onCancelled: (cancelledJob) => {
        const current = services.db.get('SELECT * FROM publications WHERE id = ?', publication.id)
        if (!current || ['published', 'manual_done', 'not_applicable'].includes(current.status)) return
        const at = nowOf(services)
        services.db.transaction(() => {
          services.db.run("UPDATE publications SET status = 'failed', error = ?, updated_at = ? WHERE id = ?", 'job cancelled', at, publication.id)
          emitEvent(services.events, { action: 'publication.failed', entityType: 'publication', entityId: publication.id, actor, payload: { publicationId: publication.id, gate: 'B', code: 'cancelled', message: 'job cancelled' } })
        })
      },
    },
  })
  return job
}

export function createPublicationRouteHandlers({ services, config }) {
  async function request(ctx) {
    const body = requireObject(ctx.body)
    const articleId = requireString(body.articleId, 'articleId')
    const channelId = requireString(body.channelId, 'channelId')
    const article = services.articles.get(articleId)
    const channel = findChannel(services, channelId)
    if (channel.id !== 'site-vitepress') {
      throw createError('capability_unavailable', `该渠道不支持系统确认发布，请使用 prepare + 人工回填：${channel.id}`, { channelId: channel.id })
    }
    const adapter = resolveAdapter(services, channel)
    let version
    if (body.versionId) {
      version = services.versions.get(String(body.versionId))
      if (version.articleId !== article.id) throw createError('not_found', `版本不属于文章：${body.versionId}`, { versionId: body.versionId })
      if (!article.currentVersionId || version.id !== article.currentVersionId) {
        throw createError('preview_required', '发布请求仅支持当前版本', { field: 'versionId', articleId: article.id, versionId: version.id, currentVersionId: article.currentVersionId ?? null })
      }
    } else if (article.currentVersionId) {
      version = services.versions.get(article.currentVersionId)
    }
    if (!version) throw createError('preview_required', '发布请求需要当前版本与站点预览', { articleId: article.id })
    const options = body.options && typeof body.options === 'object' ? body.options : {}
    const preflight = await preflightForChannel(services, { article, version, channel, target: { channelId: channel.id, gate: 'site' }, options })
    if (!preflight.gateStatus.site) {
      throw createError('preflight_failed', '站点预检存在阻断项', { checks: preflight.checks, gateStatus: preflight.gateStatus, channelId: channel.id, gate: 'site' })
    }
    if (!(await previewMatchesCurrentRepo(services, { articleId: article.id, version, channel, options }))) {
      throw createError('preview_required', '需要先完成当前版本的站点预览且真实仓库状态未变化（site.preview_build）', { articleId: article.id, versionId: version.id, contentHash: version.contentHash })
    }
    const idempotencyKey = `${article.id}:${version.contentHash}:${channel.id}`
    const existing = services.db.get('SELECT * FROM publications WHERE idempotency_key = ?', idempotencyKey)
    const activeStatuses = ['pending', 'queued', 'published', 'draft_pushed', 'manual_done', 'stale']
    if (existing && activeStatuses.includes(existing.status)) {
      throw createError('conflict', '该发布记录已存在', { publication: pubDto(existing) })
    }
    const actor = ctx.actor
    const at = nowOf(services)
    const result = services.db.transaction(() => {
      let row
      if (existing) {
        services.confirm.invalidateTokens(existing.id, 'reset')
        const attemptNo = Number(existing.attempt_no ?? 1) + 1
        services.db.run(
          `UPDATE publications SET version_id = ?, status = 'pending', attempt_no = ?, gate_a_confirm_by = NULL, gate_a_confirmed_at = NULL, gate_b_confirm_by = NULL, gate_b_confirmed_at = NULL, gate_a_result_json = NULL, gate_b_requested_at = NULL, target_url = NULL, external_id = NULL, deploy_sha = NULL, verify_http_status = NULL, verify_at = NULL, confirm_by = NULL, confirmed_at = NULL, manual_published_by = NULL, published_at = NULL, error = NULL, outcome_unknown = 0, stale_at = NULL, stale_to_version_id = NULL, meta_json = ?, updated_at = ? WHERE id = ?`,
          version.id, attemptNo, JSON.stringify({ options }), at, existing.id,
        )
        row = loadPublicationRow(services, existing.id)
      } else {
        const id = services.ids.next('publication')
        services.db.run(
          `INSERT INTO publications (id, article_id, version_id, channel_id, status, idempotency_key, attempt_no, meta_json, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?,?,?)`,
          id, article.id, version.id, channel.id, 'pending', idempotencyKey, 1, JSON.stringify({ options }), at, at,
        )
        row = loadPublicationRow(services, id)
      }
      emitEvent(services.events, {
        action: 'publication.requested', entityType: 'publication', entityId: row.id, actor,
        payload: { publicationId: row.id, articleId: article.id, versionId: version.id, channelId: channel.id, attemptNo: Number(row.attempt_no), idempotencyKey },
      })
      const digest = makeDigest({ article, version, channel, adapter, publicationId: row.id, gate: 'A', options })
      const issued = services.confirm.issueToken({ publicationId: row.id, gate: 'A', digest, ttlMs: config.confirmTtlMs, actor })
      emitEvent(services.events, {
        action: 'publication.gate_a_challenge_issued', entityType: 'publication', entityId: row.id, actor,
        payload: { publicationId: row.id, gate: 'A', digest, expiresAt: issued.expiresAt },
      })
      return { row: loadPublicationRow(services, row.id), gateA: { gate: 'A', token: issued.token, digest, expiresAt: issued.expiresAt, actionSummary: actionSummaryFor('A', article, channel, version), target: targetInfo(services, channel, version, options) } }
    })
    return { publication: pubDto(result.row), gateA: result.gateA }
  }

  async function confirm(ctx) {
    const body = requireObject(ctx.body)
    const gate = body.gate
    if (gate !== 'A' && gate !== 'B') throw createError('bad_request', 'gate 必须是 A 或 B', { field: 'gate' })
    if (typeof body.token !== 'string' || body.token.length === 0) throw createError('confirm_invalid', '缺少确认令牌', { reason: 'missing' })
    const row = loadPublicationRow(services, ctx.params.id)
    const article = services.articles.get(row.article_id)
    const version = versionToDto(services.versions.get(row.version_id))
    const channel = findChannel(services, row.channel_id)
    const adapter = resolveAdapter(services, channel)
    const actor = ctx.actor
    const pubMeta = parseJson(row.meta_json, {}) ?? {}
    const options = pubMeta.options ?? {}
    if (article.currentVersionId !== row.version_id) {
      services.confirm.invalidateTokens(row.id, 'version_changed')
      throw createError('confirm_digest_mismatch', '发布版本已变化，令牌已作废，请重新发起发布请求', { publicationId: row.id })
    }
    if (gate === 'A') {
      if (!(await previewMatchesCurrentRepo(services, { articleId: article.id, version, channel, options }))) {
        throw createError('preview_required', '真实仓库状态已变化，请重新完成当前版本的站点预览（site.preview_build）', { articleId: article.id, versionId: version.id, contentHash: version.contentHash })
      }
      const digest = makeDigest({ article, version, channel, adapter, publicationId: row.id, gate: 'A', options })
      services.confirm.verifyAndConsume({ token: body.token, publicationId: row.id, gate: 'A', digest })
      if (row.status !== 'pending' || row.gate_a_confirmed_at) {
        throw createError('invalid_state_transition', '当前发布记录状态不能确认 Gate A', { status: row.status })
      }
      const at = nowOf(services)
      services.db.transaction(() => {
        services.db.run('UPDATE publications SET gate_a_confirm_by = ?, gate_a_confirmed_at = ?, updated_at = ? WHERE id = ?', actorDisplay(actor), at, at, row.id)
        emitEvent(services.events, {
          action: 'publication.gate_a_confirmed', entityType: 'publication', entityId: row.id, actor,
          payload: { publicationId: row.id, gate: 'A', digest, confirmedAt: at },
        })
      })
      const job = enqueueGateA(services, { article, version, publication: loadPublicationRow(services, row.id), channel, adapter, options, actor })
      return { publication: pubDto(loadPublicationRow(services, row.id)), job }
    }
    const gateResult = parseJson(row.gate_a_result_json, null)
    if (!gateResult) throw createError('invalid_state_transition', 'Gate A 尚未确认或阶段结果尚未生成，不能确认 Gate B', { status: row.status })
    const evidence = {
      contentHash: gateResult.contentHash ?? version.contentHash,
      commitBefore: gateResult.commitBefore ?? null,
      commitAfter: gateResult.commitAfter ?? null,
      changedFiles: gateResult.changedFiles ?? [],
      artifactPaths: gateResult.artifactPaths ?? [],
    }
    const digest = makeDigest({ article, version, channel, adapter, publicationId: row.id, gate: 'B', options, evidence })
    services.confirm.verifyAndConsume({ token: body.token, publicationId: row.id, gate: 'B', digest })
    if (row.status !== 'pending' || !row.gate_a_confirmed_at) {
      throw createError('invalid_state_transition', '当前状态不能确认 Gate B', { status: row.status })
    }
    const at = nowOf(services)
    services.db.transaction(() => {
      services.db.run(
        "UPDATE publications SET status = 'queued', gate_b_confirm_by = ?, gate_b_confirmed_at = ?, confirm_by = ?, confirmed_at = ?, updated_at = ? WHERE id = ?",
        actorDisplay(actor), at, actorDisplay(actor), at, at, row.id,
      )
      emitEvent(services.events, {
        action: 'publication.gate_b_confirmed', entityType: 'publication', entityId: row.id, actor,
        payload: { publicationId: row.id, gate: 'B', digest, confirmedAt: at },
      })
    })
    try {
      const currentArticle = services.articles.get(article.id)
      if (currentArticle.status === 'ready') services.articles.updateStatus(article.id, { to: 'publishing', reason: 'gate-b-confirmed' }, { actor })
    } catch { /* ignore */ }
    const job = enqueueGateB(services, { article, version, publication: loadPublicationRow(services, row.id), channel, adapter, options, actor })
    return { publication: pubDto(loadPublicationRow(services, row.id)), job }
  }

  async function gateAChallenge(ctx) {
    const row = loadPublicationRow(services, ctx.params.id)
    if (row.status !== 'pending' || row.gate_a_confirm_by) {
      throw createError('invalid_state_transition', '当前发布记录状态不能签发 Gate A challenge', { status: row.status })
    }
    const article = services.articles.get(row.article_id)
    if (article.currentVersionId !== row.version_id) {
      services.db.transaction(() => services.confirm.invalidateTokens(row.id, 'version_changed', { gate: 'A' }))
      throw createError('confirm_digest_mismatch', '发布版本已变化，无法签发 Gate A challenge', { publicationId: row.id })
    }
    const version = versionToDto(services.versions.get(row.version_id))
    const channel = findChannel(services, row.channel_id)
    const adapter = resolveAdapter(services, channel)
    const pubMeta = parseJson(row.meta_json, {}) ?? {}
    const options = pubMeta.options ?? {}
    if (!(await previewMatchesCurrentRepo(services, { articleId: article.id, version, channel, options }))) {
      throw createError('preview_required', '真实仓库状态已变化，请重新完成当前版本的站点预览（site.preview_build）', { articleId: article.id, versionId: version.id, contentHash: version.contentHash })
    }
    const digest = makeDigest({ article, version, channel, adapter, publicationId: row.id, gate: 'A', options })
    const actor = ctx.actor
    const issued = services.db.transaction(() => {
      services.confirm.invalidateTokens(row.id, 'rechallenge', { gate: 'A' })
      const token = services.confirm.issueToken({ publicationId: row.id, gate: 'A', digest, ttlMs: config.confirmTtlMs, actor })
      const at = nowOf(services)
      services.db.run('UPDATE publications SET updated_at = ? WHERE id = ?', at, row.id)
      emitEvent(services.events, {
        action: 'publication.gate_a_challenge_issued', entityType: 'publication', entityId: row.id, actor,
        payload: { publicationId: row.id, gate: 'A', digest, expiresAt: token.expiresAt, rechallenge: true },
      })
      return token
    })
    return {
      gate: 'A',
      token: issued.token,
      digest,
      expiresAt: issued.expiresAt,
      actionSummary: actionSummaryFor('A', article, channel, version),
      target: targetInfo(services, channel, version, options),
    }
  }

  async function gateBChallenge(ctx) {
    const row = loadPublicationRow(services, ctx.params.id)
    if (row.status !== 'pending' || !row.gate_a_confirmed_at) {
      throw createError('invalid_state_transition', 'Gate A 尚未确认，不能签发 Gate B challenge', { status: row.status })
    }
    const gateResult = parseJson(row.gate_a_result_json, null)
    if (!gateResult) throw createError('invalid_state_transition', 'Gate A 阶段结果尚未生成', { publicationId: row.id })
    const article = services.articles.get(row.article_id)
    const version = versionToDto(services.versions.get(row.version_id))
    const channel = findChannel(services, row.channel_id)
    const adapter = resolveAdapter(services, channel)
    const pubMeta = parseJson(row.meta_json, {}) ?? {}
    const options = pubMeta.options ?? {}
    const evidence = {
      contentHash: gateResult.contentHash ?? version.contentHash,
      commitBefore: gateResult.commitBefore ?? null,
      commitAfter: gateResult.commitAfter ?? null,
      changedFiles: gateResult.changedFiles ?? [],
      artifactPaths: gateResult.artifactPaths ?? [],
    }
    const digest = makeDigest({ article, version, channel, adapter, publicationId: row.id, gate: 'B', options, evidence })
    const actor = ctx.actor
    const issued = services.db.transaction(() => {
      services.confirm.invalidateTokens(row.id, 'rechallenge', { gate: 'B' })
      const token = services.confirm.issueToken({ publicationId: row.id, gate: 'B', digest, ttlMs: config.confirmTtlMs, actor })
      const at = nowOf(services)
      services.db.run('UPDATE publications SET gate_b_requested_at = ?, updated_at = ? WHERE id = ?', at, at, row.id)
      emitEvent(services.events, {
        action: 'publication.gate_b_challenge_issued', entityType: 'publication', entityId: row.id, actor,
        payload: { publicationId: row.id, gate: 'B', digest, expiresAt: token.expiresAt, buildEvidenceHash: buildEvidenceHash(evidence) },
      })
      return token
    })
    const impact = {
      repo: channel.config?.blogRepoDir ?? config.blogRepoDir ?? null,
      branch: channel.config?.branch ?? 'master',
      pagesRepoUrl: channel.config?.pagesRepoUrl ?? config.pagesRepoUrl ?? null,
      siteBaseUrl: channel.config?.siteBaseUrl ?? config.siteBaseUrl ?? null,
      commitBefore: evidence.commitBefore,
      commitAfter: evidence.commitAfter,
      changedFiles: evidence.changedFiles,
      artifactPaths: evidence.artifactPaths,
      contentHash: version.contentHash,
      versionId: version.id,
    }
    return {
      gate: 'B',
      token: issued.token,
      digest,
      expiresAt: issued.expiresAt,
      actionSummary: actionSummaryFor('B', article, channel, version),
      impact,
      buildEvidenceHash: buildEvidenceHash(evidence),
    }
  }

  async function cancel(ctx) {
    const row = loadPublicationRow(services, ctx.params.id)
    if (!['pending', 'failed'].includes(row.status)) {
      throw createError('invalid_state_transition', `当前发布记录状态不可取消：${row.status}`, { status: row.status })
    }
    const body = ctx.body && typeof ctx.body === 'object' ? ctx.body : {}
    const reason = typeof body.reason === 'string' ? body.reason.trim() : ''
    const meta = { ...(parseJson(row.meta_json, {}) ?? {}), cancelReason: reason || null }
    const at = nowOf(services)
    services.db.transaction(() => {
      services.db.run("UPDATE publications SET status = 'not_applicable', meta_json = ?, updated_at = ? WHERE id = ?", JSON.stringify(meta), at, row.id)
      services.confirm.invalidateTokens(row.id, 'cancelled')
      emitEvent(services.events, {
        action: 'publication.cancelled', entityType: 'publication', entityId: row.id, actor: ctx.actor,
        payload: { publicationId: row.id, reason: reason || null },
      })
    })
    return { publication: pubDto(loadPublicationRow(services, row.id)) }
  }

  async function markPublished(ctx) {
    const body = requireObject(ctx.body)
    const articleId = requireString(body.articleId, 'articleId')
    const channelId = requireString(body.channelId, 'channelId')
    const url = validateHttpUrl(body.url, 'url')
    const article = services.articles.get(articleId)
    const channel = findChannel(services, channelId)
    if (channel.id === 'site-vitepress') {
      throw createError('capability_unavailable', '站点渠道通过确认门发布，不使用人工回填', { channelId: channel.id })
    }
    const adapter = resolveAdapter(services, channel)
    let version
    if (body.versionId) {
      version = services.versions.get(String(body.versionId))
      if (version.articleId !== article.id) throw createError('not_found', `版本不属于文章：${body.versionId}`, { versionId: body.versionId })
      if (!article.currentVersionId || version.id !== article.currentVersionId) {
        throw createError('bad_request', '人工回填仅支持当前版本', { field: 'versionId', articleId: article.id, versionId: version.id, currentVersionId: article.currentVersionId ?? null })
      }
    } else if (article.currentVersionId) {
      version = services.versions.get(article.currentVersionId)
    }
    if (!version) throw createError('preview_required', '人工回填需要当前版本', { articleId: article.id })
    const manualPreflightOptions = (channel.id === 'wechat' || channel.adapterId === 'manual-export') ? { resolveAssets: true } : undefined
    const preflight = await preflightForChannel(services, { article, version, channel, target: { channelId: channel.id, gate: 'manual' }, options: manualPreflightOptions })
    if (!preflight.gateStatus.manual) {
      throw createError('preflight_failed', 'manual gate 预检存在阻断项', { checks: preflight.checks, gateStatus: preflight.gateStatus, channelId: channel.id, gate: 'manual' })
    }
    const idempotencyKey = `${article.id}:${version.contentHash}:${channel.id}`
    const existing = services.db.get('SELECT * FROM publications WHERE idempotency_key = ?', idempotencyKey)
    if (existing && existing.status === 'manual_done' && existing.target_url === url) {
      return { publication: pubDto(existing) }
    }
    if (existing && !['failed', 'not_applicable', 'manual_done'].includes(existing.status)) {
      throw createError('conflict', '该发布记录已存在', { publication: pubDto(existing) })
    }
    const actor = ctx.actor
    const at = nowOf(services)
    const note = typeof body.note === 'string' ? body.note : null
    const publication = services.db.transaction(() => {
      let id
      if (existing) {
        id = existing.id
        const meta = { ...(parseJson(existing.meta_json, {}) ?? {}), note }
        services.db.run(
          `UPDATE publications SET version_id = ?, status = 'manual_done', target_url = ?, confirm_by = ?, confirmed_at = ?, manual_published_by = ?, published_at = ?, error = NULL, outcome_unknown = 0, stale_at = NULL, stale_to_version_id = NULL, meta_json = ?, updated_at = ? WHERE id = ?`,
          version.id, url, actorDisplay(actor), at, actorDisplay(actor), at, JSON.stringify(meta), at, existing.id,
        )
      } else {
        id = services.ids.next('publication')
        services.db.run(
          `INSERT INTO publications (id, article_id, version_id, channel_id, status, idempotency_key, attempt_no, target_url, confirm_by, confirmed_at, manual_published_by, published_at, outcome_unknown, meta_json, created_at, updated_at)
           VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
          id, article.id, version.id, channel.id, 'manual_done', idempotencyKey, 1, url, actorDisplay(actor), at, actorDisplay(actor), at, 0, JSON.stringify({ note }), at, at,
        )
      }
      emitEvent(services.events, {
        action: 'publication.manual_done', entityType: 'publication', entityId: id, actor,
        payload: { publicationId: id, articleId: article.id, versionId: version.id, channelId: channel.id, targetUrl: url, note },
      })
      const currentArticle = services.articles.get(article.id)
      if (!['published', 'needs_revision', 'archived'].includes(currentArticle.status)) {
        services.db.run("UPDATE articles SET status = 'published', revision = revision + 1, updated_at = ? WHERE id = ?", at, article.id)
        emitEvent(services.events, {
          action: 'article.status_changed', entityType: 'article', entityId: article.id, actor,
          payload: { from: currentArticle.status, to: 'published', reason: 'manual_published', revision: currentArticle.revision + 1 },
        })
      }
      return loadPublicationRow(services, id)
    })
    return { publication: pubDto(publication) }
  }

  async function verify(ctx) {
    const row = loadPublicationRow(services, ctx.params.id)
    const url = typeof row.target_url === 'string' ? row.target_url : ''
    if (!url) throw createError('bad_request', '该发布记录没有可校验的 target_url', { field: 'targetUrl' })
    let httpStatus = 0
    let errorMessage = null
    try {
      const signal = AbortSignal.timeout(Number(config.verifyTimeoutMs) > 0 ? Number(config.verifyTimeoutMs) : 10000)
      const response = await services.fetch(url, { method: 'GET', redirect: 'manual', signal })
      httpStatus = Number(response?.status)
      if (!Number.isFinite(httpStatus)) httpStatus = 0
    } catch (error) {
      httpStatus = 0
      errorMessage = redactText(String(error?.message ?? error), services.secretsRegistry)
    }
    const at = nowOf(services)
    services.db.transaction(() => {
      services.db.run('UPDATE publications SET verify_http_status = ?, verify_at = ?, updated_at = ? WHERE id = ?', httpStatus, at, at, row.id)
      emitEvent(services.events, {
        action: 'publication.verified', entityType: 'publication', entityId: row.id, actor: ctx.actor,
        payload: { publicationId: row.id, targetUrl: url, httpStatus, ok: httpStatus >= 200 && httpStatus < 400, ...(errorMessage ? { error: errorMessage } : {}) },
      })
    })
    return { publication: pubDto(loadPublicationRow(services, row.id)) }
  }

  async function getOne(ctx) {
    const row = loadPublicationRow(services, ctx.params.id)
    return pubDetail(services, row)
  }

  return { request, confirm, gateAChallenge, gateBChallenge, cancel, markPublished, verify, getOne }
}

export async function requestPendingPublicationTool({ services, config, articleId, channelId, versionId, options, actor } = {}) {
  if (typeof articleId !== 'string' || !articleId) throw createError('bad_request', 'articleId 必填', { field: 'articleId' })
  if (typeof channelId !== 'string' || !channelId) throw createError('bad_request', 'channelId 必填', { field: 'channelId' })
  const article = services.articles.get(articleId)
  const channel = findChannel(services, channelId)
  if (channel.id !== 'site-vitepress') {
    return {
      publicationId: null,
      preflight: null,
      nextStep: `渠道 ${channel.id} 仅支持先 prepare 生成产物后人工回填（mark-published），不创建可执行发布`,
      guide: { mode: 'manual', channelId: channel.id, steps: ['调用 content_prepare_channel 生成导出产物', '在工作台结果页人工粘贴/发布', '发布后在工作台回填链接（mark-published）'] },
    }
  }
  const adapter = resolveAdapter(services, channel)
  let version
  if (versionId) {
    version = services.versions.get(String(versionId))
    if (version.articleId !== article.id) throw createError('not_found', `版本不属于文章：${versionId}`, { versionId })
    if (!article.currentVersionId || version.id !== article.currentVersionId) {
      throw createError('preview_required', '发布请求仅支持当前版本', { field: 'versionId', articleId: article.id, versionId: version.id, currentVersionId: article.currentVersionId ?? null })
    }
  } else if (article.currentVersionId) {
    version = services.versions.get(article.currentVersionId)
  }
  if (!version) throw createError('preview_required', '发布请求需要当前版本与站点预览', { articleId: article.id })
  const preflight = await preflightForChannel(services, { article, version, channel, target: { channelId: channel.id, gate: 'site' }, options })
  if (!preflight.gateStatus.site) {
    throw createError('preflight_failed', '站点预检存在阻断项', { checks: preflight.checks, gateStatus: preflight.gateStatus, channelId: channel.id, gate: 'site' })
  }
  const opts = options && typeof options === 'object' ? options : {}
  if (!(await previewMatchesCurrentRepo(services, { articleId: article.id, version, channel, options: opts }))) {
    throw createError('preview_required', '需要先完成当前版本的站点预览且真实仓库状态未变化（site.preview_build）', { articleId: article.id, versionId: version.id, contentHash: version.contentHash })
  }
  const idempotencyKey = `${article.id}:${version.contentHash}:${channel.id}`
  const existing = services.db.get('SELECT * FROM publications WHERE idempotency_key = ?', idempotencyKey)
  const activeStatuses = ['pending', 'queued', 'published', 'draft_pushed', 'manual_done', 'stale']
  if (existing && activeStatuses.includes(existing.status)) {
    const error = createError('conflict', '该发布记录已存在', { publication: pubDto(existing) })
    error.existingPublication = pubDto(existing)
    throw error
  }
  const at = nowOf(services)
  const publication = services.db.transaction(() => {
    let id
    if (existing) {
      id = existing.id
      services.confirm.invalidateTokens(existing.id, 'reset')
      const attemptNo = Number(existing.attempt_no ?? 1) + 1
      services.db.run(
        `UPDATE publications SET version_id = ?, status = 'pending', attempt_no = ?, gate_a_confirm_by = NULL, gate_a_confirmed_at = NULL, gate_b_confirm_by = NULL, gate_b_confirmed_at = NULL, gate_a_result_json = NULL, gate_b_requested_at = NULL, target_url = NULL, external_id = NULL, deploy_sha = NULL, verify_http_status = NULL, verify_at = NULL, confirm_by = NULL, confirmed_at = NULL, manual_published_by = NULL, published_at = NULL, error = NULL, outcome_unknown = 0, stale_at = NULL, stale_to_version_id = NULL, meta_json = ?, updated_at = ? WHERE id = ?`,
        version.id, attemptNo, JSON.stringify({ options: opts }), at, existing.id,
      )
    } else {
      id = services.ids.next('publication')
      services.db.run(
        `INSERT INTO publications (id, article_id, version_id, channel_id, status, idempotency_key, attempt_no, meta_json, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?,?,?)`,
        id, article.id, version.id, channel.id, 'pending', idempotencyKey, 1, JSON.stringify({ options: opts }), at, at,
      )
    }
    emitEvent(services.events, {
      action: 'publication.requested', entityType: 'publication', entityId: id, actor,
      payload: { publicationId: id, articleId: article.id, versionId: version.id, channelId: channel.id, attemptNo: existing ? Number(existing.attempt_no ?? 1) + 1 : 1, idempotencyKey, via: 'tool' },
    })
    return loadPublicationRow(services, id)
  })
  void adapter
  void config
  return {
    publicationId: publication.id,
    publication: pubDto(publication),
    preflight: { channelId: preflight.channelId, adapterId: preflight.adapterId, checks: preflight.checks, gateStatus: preflight.gateStatus },
    nextStep: '请在工作台结果页确认 Gate A',
  }
}
