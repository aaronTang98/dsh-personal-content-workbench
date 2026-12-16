// Agent tools (contract §6): 18 content_* tools sharing domain services with HTTP routes.
// Tools can read/local-write/read-only-refresh/prepare/create pending request only.
// They cannot confirm, publish externally, write credentials, restore backups, or delete data.
import { createError, normalizeError } from './shared/errors.js'
import { redactValue } from './domain/redact.js'
import { importTopicPool } from './domain/importer.js'
import { assertContentToolDefinition } from './tools/schema.js'
import {
  channelDto,
  credentialsPresence,
  currentChannels,
  findChannel,
  preflightForChannel,
  resolveAdapter,
  stripSnakeKeys,
  versionSummary,
} from './routes/helpers.js'
import { makePrepareHandler, prepareJobTypeFor, prepareTargetGateFor, runPreflightForArticle } from './routes/index.js'
import { requestPendingPublicationTool } from './routes/publications.js'

export { assertContentToolDefinition, assertToolSchema, validateToolSchema, ToolSchemaError } from './tools/schema.js'

const AGENT_ACTOR = (toolName) => ({ type: 'agent', id: toolName })

function truncateValue(value, depth = 0) {
  if (depth > 4) return '[deep]'
  if (typeof value === 'string') return value.length > 200 ? `${value.slice(0, 200)}…[truncated]` : value
  if (Array.isArray(value)) return value.slice(0, 20).map((item) => truncateValue(item, depth + 1))
  if (value && typeof value === 'object') {
    const out = {}
    let count = 0
    for (const [key, child] of Object.entries(value)) {
      if (count >= 30) { out['…'] = '[truncated]'; break }
      out[key] = truncateValue(child, depth + 1)
      count += 1
    }
    return out
  }
  return value
}

function summarizeArgs(services, args) {
  try {
    return truncateValue(redactValue(args ?? {}, services?.secretsRegistry ?? []))
  } catch {
    return { redacted: true }
  }
}

function logToolCall(services, toolName, actor, argsSummary, result) {
  if (!services?.events?.emit) return
  try {
    services.events.emit({
      action: 'tool.invoked',
      entityType: 'tool',
      entityId: toolName,
      actor,
      payload: { tool: toolName, argsSummary, ok: Boolean(result?.ok), ...(result?.code ? { code: result.code } : {}) },
    })
  } catch { /* audit logging must not hide the tool result/error */ }
}

function makeTool(services, name, description, parameters, executeFn) {
  const actor = AGENT_ACTOR(name)
  const execute = async (rawArgs = {}, context = {}) => {
    const args = rawArgs && typeof rawArgs === 'object' && !Array.isArray(rawArgs) ? rawArgs : {}
    const argsSummary = summarizeArgs(services, args)
    try {
      const result = await executeFn(args, { actor, context })
      const cleaned = stripSnakeKeys(result && typeof result === 'object' && !Array.isArray(result) ? result : { result })
      logToolCall(services, name, actor, argsSummary, { ok: true })
      return { ok: true, ...cleaned }
    } catch (error) {
      const appError = normalizeError(error)
      logToolCall(services, name, actor, argsSummary, { ok: false, code: appError.code })
      throw appError
    }
  }
  const definition = {
    name,
    description,
    parameters,
    output: {
      schema: { type: 'object' },
      render: (_args, value) => [{ type: 'text', text: JSON.stringify(value) }],
    },
    execute,
  }
  assertContentToolDefinition(definition)
  return definition
}

const OBJ = (properties = {}, required = []) => ({ type: 'object', properties, required, additionalProperties: false })
const STR = (description) => ({ type: 'string', ...(description ? { description } : {}) })
const NUM = (description) => ({ type: 'integer', ...(description ? { description } : {}) })
const BOOL = (description) => ({ type: 'boolean', ...(description ? { description } : {}) })
const ANY = (description) => ({ description })

function paginate(items, args) {
  const limit = Number.isInteger(args.limit) ? Math.max(0, Math.min(200, args.limit)) : 50
  const offset = Number.isInteger(args.offset) ? Math.max(0, args.offset) : 0
  return { items: items.slice(offset, offset + limit), count: items.length, limit, offset }
}

function requireToolString(value, field) {
  if (typeof value !== 'string' || value.trim().length === 0) throw createError('bad_request', `${field} 必填`, { field })
  return value.trim()
}

function articleDetailForTool(services, id) {
  const article = services.articles.get(id)
  return {
    ...article,
    versions: services.versions.list(id).map(versionSummary),
    tasks: services.tasks ? services.tasks.list({ articleId: id }) : [],
    comments: services.comments ? services.comments.list({ entityType: 'article', entityId: id }) : [],
  }
}

function articleSummaryForTool(article) {
  const publications = Array.isArray(article.publications) ? article.publications : []
  const staleCount = publications.filter((publication) => publication.status === 'stale').length
  return {
    id: article.id,
    title: article.title,
    slug: article.slug,
    status: article.status,
    currentVersion: article.currentVersion ? versionSummary(article.currentVersion) : null,
    sourceUpdated: Boolean(article.sourceUpdated),
    staleCount,
    channelOverrides: article.channelOverrides ?? {},
    canonicalUrl: article.canonicalUrl ?? null,
    yuqueDocId: article.yuqueDocId ?? null,
    publications: publications.map((publication) => ({
      id: publication.id, channelId: publication.channelId, versionId: publication.versionId,
      status: publication.status, targetUrl: publication.targetUrl ?? null, staleAt: publication.staleAt ?? null,
    })),
    revision: article.revision,
  }
}

function refreshArticleWithSource(services, articleId, actor) {
  const article = services.articles.get(articleId)
  const source = services.yuqueSource
  if (!source || typeof source.fetchDocument !== 'function') {
    throw createError('external_auth', '语雀来源连接器尚未接入（T7）', { articleId: article.id })
  }
  return Promise.resolve(services.versions.refresh({
    articleId: article.id,
    fetchDocument: async ({ article: articleArg }) => source.fetchDocument({ article: articleArg, config: services.config, services }),
    actor,
  })).then((result) => {
    for (const publicationId of result.stalePublicationIds ?? []) services.confirm.invalidateTokens(publicationId, 'version_changed')
    return result
  })
}

export function createContentTools(services = {}) {
  const tools = []
  const add = (name, description, parameters, executeFn) => {
    tools.push(makeTool(services, name, description, parameters, (args, ctx) => executeFn(args, ctx)))
  }

  add('content_list_ideas', '列出选题摘要（可按状态过滤，分页）', OBJ({
    status: STR('选题状态'), limit: NUM('分页大小'), offset: NUM('偏移'),
  }), (args) => {
    const items = services.ideas.list({ ...(args.status ? { status: args.status } : {}) })
    return paginate(items, args)
  })

  add('content_create_idea', '创建选题（本地写）', OBJ({
    title: STR('选题标题'), angle: STR('核心角度'), column: STR('栏目'), audience: STR('目标读者'), thesis: STR('核心观点'),
    channelFit: STR('渠道适配'), sourceRefs: ANY('素材/切入点'), visualNote: STR('视觉设计'),
  }, ['title']), (args, { actor }) => {
    const idea = services.ideas.create({
      title: args.title,
      ...(args.angle !== undefined ? { angle: args.angle } : {}),
      ...(args.column !== undefined ? { column: args.column } : {}),
      ...(args.audience !== undefined ? { audience: args.audience } : {}),
      ...(args.thesis !== undefined ? { thesis: args.thesis } : {}),
      ...(args.channelFit !== undefined ? { channelFit: args.channelFit } : {}),
      ...(args.sourceRefs !== undefined ? { sourceRefs: args.sourceRefs } : {}),
      ...(args.visualNote !== undefined ? { visualNote: args.visualNote } : {}),
    }, { actor })
    return { ...idea }
  })

  add('content_update_idea', '更新选题字段（本地写）', OBJ({
    id: STR('选题 ID'), title: STR('标题'), angle: STR('核心角度'), column: STR('栏目'), audience: STR('目标读者'), thesis: STR('核心观点'),
    channelFit: STR('渠道适配'), sourceRefs: ANY('素材/切入点'), visualNote: STR('视觉设计'), status: STR('选题状态'),
  }, ['id']), (args, { actor }) => {
    const id = requireToolString(args.id, 'id')
    const patch = { ...args }
    delete patch.id
    delete patch.ifRevision
    return { ...services.ideas.update(id, patch, { actor }) }
  })

  add('content_list_articles', '列出文章摘要（状态/渠道/stale 过滤，分页）', OBJ({
    status: STR('文章状态'), channelId: STR('渠道过滤'), staleOnly: BOOL('仅源已更新/stale'), limit: NUM('分页大小'), offset: NUM('偏移'),
  }), (args) => {
    let articles = services.articles.list()
    if (args.status) articles = articles.filter((article) => article.status === args.status)
    if (args.channelId) articles = articles.filter((article) => (article.publications ?? []).some((publication) => publication.channelId === args.channelId) || Object.hasOwn(article.channelOverrides ?? {}, args.channelId))
    if (args.staleOnly === true) articles = articles.filter((article) => {
      const staleCount = (article.publications ?? []).filter((publication) => publication.status === 'stale').length
      return article.sourceUpdated || staleCount > 0
    })
    const page = paginate(articles.map(articleSummaryForTool), args)
    return page
  })

  add('content_get_article', '读取文章详情摘要（元数据/版本/发布/任务/评论/链接，不返回正文全文）', OBJ({
    id: STR('文章 ID'), includeBody: BOOL('是否附带当前版本正文（默认 false）'),
  }, ['id']), (args) => {
    const id = requireToolString(args.id, 'id')
    const detail = articleDetailForTool(services, id)
    if (args.includeBody === true && detail.currentVersion) {
      return { ...detail }
    }
    let currentVersion = null
    if (detail.currentVersion) {
      currentVersion = { ...detail.currentVersion }
      delete currentVersion.canonicalJson
      delete currentVersion.canonical
    }
    return { ...detail, currentVersion }
  })

  add('content_get_version', '读取版本 canonical 文本与元数据（默认当前版本，正文超长截断保护）', OBJ({
    articleId: STR('文章 ID'), versionId: STR('版本 ID（可选）'),
  }, ['articleId']), (args) => {
    const articleId = requireToolString(args.articleId, 'articleId')
    services.articles.get(articleId)
    const version = args.versionId ? services.versions.get(requireToolString(args.versionId, 'versionId')) : services.versions.getCurrent(articleId)
    if (!version) throw createError('not_found', '文章没有版本', { articleId })
    if (version.articleId !== articleId) throw createError('not_found', '版本不属于文章', { versionId: version.id })
    let canonical = null
    try { canonical = typeof version.canonicalJson === 'string' ? JSON.parse(version.canonicalJson) : null } catch { canonical = null }
    const maxText = args.maxText && Number.isInteger(args.maxText) ? Math.max(1000, Math.min(50000, args.maxText)) : 20000
    const body = typeof canonical?.body === 'string' ? canonical.body : ''
    const truncated = body.length > maxText
    return {
      articleId,
      versionId: version.id,
      versionNo: version.versionNo,
      contentHash: version.contentHash,
      source: version.source,
      wordCount: version.wordCount,
      gateMeta: version.gateMeta ?? null,
      canonical: canonical ? { ...canonical, body: truncated ? body.slice(0, maxText) : body } : null,
      truncated,
    }
  })

  add('content_create_article', '创建文章并可选关联选题/语雀（本地写；由选题创建按映射状态）', OBJ({
    ideaId: STR('来源选题 ID'), title: STR('标题'), slug: STR('slug'), yuqueDocId: STR('语雀 doc_id'), yuqueUrl: STR('语雀 URL'), date: STR('日期'), topic: STR('主题'), status: STR('状态'),
  }, ['title']), (args, { actor }) => {
    const article = services.articles.create({
      ...(args.ideaId ? { ideaId: args.ideaId } : {}),
      title: args.title,
      ...(args.slug ? { slug: args.slug } : {}),
      ...(args.yuqueDocId ? { yuqueDocId: args.yuqueDocId } : {}),
      ...(args.yuqueUrl ? { yuqueUrl: args.yuqueUrl } : {}),
      ...(args.date ? { date: args.date } : {}),
      ...(args.topic ? { topic: args.topic } : {}),
      ...(args.status ? { status: args.status } : {}),
    }, { actor })
    return { ...article }
  })

  add('content_refresh_yuque', '只读语雀刷新当前文章版本（无 force；不写语雀）', OBJ({
    articleId: STR('文章 ID'),
  }, ['articleId']), async (args, { actor }) => {
    const articleId = requireToolString(args.articleId, 'articleId')
    const result = await refreshArticleWithSource(services, articleId, actor)
    return { ...result }
  })

  add('content_preflight', '执行渠道预检（纯检查；可选 advance 触发 ready 迁移）', OBJ({
    articleId: STR('文章 ID'), channelIds: { type: 'array', items: STR('渠道 ID') }, advance: BOOL('无阻断时推进 ready'),
  }, ['articleId']), async (args, { actor }) => {
    const articleId = requireToolString(args.articleId, 'articleId')
    return runPreflightForArticle(services, { articleId, body: { ...(args.channelIds ? { channelIds: args.channelIds } : {}), ...(args.advance !== undefined ? { advance: args.advance } : {}) }, actor })
  })

  add('content_prepare_channel', '入队渠道 prepare job 生成产物（不触外部写）', OBJ({
    articleId: STR('文章 ID'), channelId: STR('渠道 ID'), options: ANY('prepare 选项'),
  }, ['articleId', 'channelId']), async (args, { actor }) => {
    const articleId = requireToolString(args.articleId, 'articleId')
    const channelId = requireToolString(args.channelId, 'channelId')
    const article = services.articles.get(articleId)
    const channel = findChannel(services, channelId)
    const version = article.currentVersionId ? services.versions.get(article.currentVersionId) : null
    const targetGate = prepareTargetGateFor(channel)
    const isManualExportChannel = channel.id === 'wechat' || channel.id === 'jianshu' || channel.id === 'generic' || channel.adapterId === 'manual-export'
    const toolPreflightOptions = isManualExportChannel ? { ...(args.options && typeof args.options === 'object' ? args.options : {}), resolveAssets: true } : args.options
    const preflight = await preflightForChannel(services, { article, version, channel, target: { channelId: channel.id, gate: targetGate }, options: toolPreflightOptions })
    if (!preflight.gateStatus[targetGate]) {
      throw createError('preflight_failed', `渠道预检存在阻断项（gate=${targetGate}）`, { checks: preflight.checks, gateStatus: preflight.gateStatus, channelId: channel.id, gate: targetGate })
    }
    const options = args.options && typeof args.options === 'object' ? args.options : {}
    const jobType = prepareJobTypeFor(channel)
    const handler = makePrepareHandler(services, { articleId: article.id, versionId: version.id, channelId: channel.id, options })
    const job = services.queue.enqueue({
      type: jobType,
      payload: { articleId: article.id, versionId: version.id, contentHash: version.contentHash, channelId: channel.id, options },
      articleId: article.id,
      channelId: channel.id,
      actor,
      timeoutMs: services.config.queue?.jobTimeoutDefaults?.[jobType] ?? services.config.previewTimeoutMs ?? 300000,
      handler,
    })
    return { jobId: job.id, jobType }
  })

  add('content_import_topic_pool', '从 topic-pool.md 导入选题（路径限制在 blogRepoDir 内，按 title 去重）', OBJ({
    path: STR('相对于 blogRepoDir 的路径'),
  }), (args, { actor }) => {
    return importTopicPool(services, { path: args.path, actor })
  })

  add('content_request_publish', '为站点渠道创建 pending 发布请求（不返回、不签发 confirm token；wechat/手工渠道仅返回指引）', OBJ({
    articleId: STR('文章 ID'), channelId: STR('渠道 ID'), versionId: STR('版本 ID（可选）'), options: ANY('发布选项'),
  }, ['articleId', 'channelId']), async (args, { actor }) => {
    return requestPendingPublicationTool({
      services,
      config: services.config,
      articleId: args.articleId,
      channelId: args.channelId,
      versionId: args.versionId,
      options: args.options,
      actor,
    })
  })

  add('content_list_tasks', '查询修订/内容任务（可按文章/类型/状态过滤，分页）', OBJ({
    articleId: STR('文章 ID'), type: STR('任务类型 revise|content'), status: STR('任务状态'), limit: NUM('分页大小'), offset: NUM('偏移'),
  }), (args) => {
    const filters = {}
    if (args.articleId) filters.articleId = args.articleId
    if (args.type) filters.type = args.type
    if (args.status) filters.status = args.status
    const tasks = services.tasks.list(filters)
    return paginate(tasks, args)
  })

  add('content_update_task', '更新内容/修订任务（状态/清单/阻塞原因/外部链接/评论；不自动 re-publish）', OBJ({
    id: STR('任务 ID'), taskId: STR('任务 ID（别名）'), ifRevision: NUM('乐观锁 revision'), title: STR('标题'), status: STR('状态'),
    owner: STR('负责人'), checklist: ANY('清单'), blockedReason: STR('阻塞原因'), externalLinks: ANY('外部链接'), dueAt: NUM('到期时间'), comment: STR('附带评论'),
  }), (args, { actor }) => {
    const taskId = requireToolString(args.taskId ?? args.id, 'id')
    const patch = { ...args }
    delete patch.id
    delete patch.taskId
    delete patch.comment
    const task = services.tasks.update(taskId, patch, { actor })
    if (typeof args.comment === 'string' && args.comment.trim().length > 0) {
      services.comments.create({ entityType: 'task', entityId: taskId, body: args.comment, actor })
    }
    return { ...task }
  })

  add('content_add_comment', '添加评论（entityType: article|task）', OBJ({
    entityType: STR('实体类型 article|task|publication'), entityId: STR('实体 ID'), text: STR('评论内容'),
  }, ['entityType', 'entityId', 'text']), (args, { actor }) => {
    const entityType = requireToolString(args.entityType, 'entityType')
    if (!['article', 'task', 'publication'].includes(entityType)) throw createError('bad_request', 'entityType 仅支持 article|task|publication', { field: 'entityType' })
    const entityId = requireToolString(args.entityId, 'entityId')
    const text = requireToolString(args.text, 'text')
    return { ...services.comments.create({ entityType, entityId, body: text, actor }) }
  })

  add('content_list_channels', '列出渠道、tier、capabilities 与凭证 presence（不返回凭证值）', OBJ({}), async () => {
    const presence = await credentialsPresence(services)
    const channels = currentChannels(services).map((channel) => {
      const adapter = (() => { try { return resolveAdapter(services, channel) } catch { return null } })()
      return {
        ...channelDto(channel),
        tier: adapter?.tier ?? channel.capabilities?.tier ?? null,
        note: channel.id === 'wechat' ? '仅导出（草稿推送后置）' : undefined,
      }
    })
    return { channels, credentials: { yuque: presence } }
  })

  add('content_get_job', '读取 job 状态/进度/结果摘要/错误', OBJ({ jobId: STR('Job ID') }, ['jobId']), (args) => {
    const jobId = requireToolString(args.jobId, 'jobId')
    return { ...services.jobs.get(jobId) }
  })

  add('content_get_job_log', '读取 job 脱敏日志尾（默认最后 64KB，最大 256KB）', OBJ({
    jobId: STR('Job ID'), offset: NUM('偏移'), limit: NUM('读取字节数'),
  }, ['jobId']), (args) => {
    const jobId = requireToolString(args.jobId, 'jobId')
    services.jobs.get(jobId)
    const options = {}
    if (Number.isInteger(args.offset) && args.offset >= 0) options.offset = args.offset
    if (Number.isInteger(args.limit) && args.limit > 0) options.limit = Math.min(262144, args.limit)
    try {
      const tail = services.logs.readTail(jobId, options)
      return { jobId, ...tail }
    } catch (error) {
      if (error?.code === 'not_found') return { jobId, offset: 0, nextOffset: 0, truncated: false, text: '' }
      throw error
    }
  })

  return tools
}

export function registerContentTools(ctx, tools = []) {
  const disposers = []
  try {
    for (const tool of tools) {
      assertContentToolDefinition(tool)
      const dispose = ctx.tools.register(tool)
      if (typeof dispose === 'function') disposers.push(dispose)
    }
  } catch (error) {
    for (const dispose of disposers.splice(0).reverse()) {
      try { dispose() } catch { /* ignore */ }
    }
    throw error
  }
  return () => {
    for (const dispose of disposers.splice(0).reverse()) {
      try { dispose() } catch { /* ignore */ }
    }
  }
}
