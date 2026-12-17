import test from 'node:test'
import assert from 'node:assert/strict'
import { createContentTools, registerContentTools } from '../../src/host/tools.js'
import { createT5Host, createArticleWithVersion, makeStubSiteAdapter, prepareSitePreview } from '../helpers/t5-fixtures.mjs'

const EXPECTED_TOOLS = [
  'content_list_ideas', 'content_create_idea', 'content_update_idea', 'content_list_articles',
  'content_get_article', 'content_get_version', 'content_create_article', 'content_refresh_yuque',
  'content_preflight', 'content_prepare_channel', 'content_import_topic_pool', 'content_request_publish',
  'content_list_tasks', 'content_update_task', 'content_add_comment', 'content_list_channels',
  'content_get_job', 'content_get_job_log',
]

function toolMap(tools) {
  return Object.fromEntries(tools.map((tool) => [tool.name, tool]))
}

function lastToolEvent(host, toolName) {
  const row = host.services.db.get(
    "SELECT * FROM events WHERE action = 'tool.invoked' AND entity_id = ? ORDER BY created_at DESC, rowid DESC LIMIT 1",
    toolName,
  )
  if (!row) return null
  return { ...row, actor: JSON.parse(row.actor_json), payload: JSON.parse(row.payload_json) }
}

function assertLosslessJson(value, path = 'root') {
  assert.notEqual(typeof value, 'undefined', path + ' must not be undefined')
  assert.notEqual(typeof value, 'function', path + ' must not be function')
  assert.notEqual(typeof value, 'symbol', path + ' must not be symbol')
  if (typeof value === 'number') assert.equal(Number.isFinite(value), true, path + ' must be finite number')
  if (Array.isArray(value)) { value.forEach((item, index) => assertLosslessJson(item, path + '[' + index + ']')); return }
  if (value && typeof value === 'object') {
    if (Buffer.isBuffer(value)) throw new Error(path + ' must not be Buffer')
    for (const [key, item] of Object.entries(value)) assertLosslessJson(item, path + '.' + key)
  }
}

test('T5 tools: exactly 18 contract tools, register/dispose works, no confirm/deploy/credential/restore/delete tools', async () => {
  const ctx = await createT5Host()
  const { host } = ctx
  try {
    const tools = createContentTools(host.services)
    assert.deepEqual(tools.map((tool) => tool.name).sort(), [...EXPECTED_TOOLS].sort())
    assert.equal(host.workbench.tools.length, 18)
    const forbidden = tools.filter((tool) => /(confirm|deploy|mark_published|set_credential|restore_backup|delete_|wechat_draft|publish_)/.test(tool.name))
    assert.deepEqual(forbidden, [])

    const registered = new Map()
    const fakeCtx = {
      tools: {
        register(tool) {
          if (registered.has(tool.name)) throw new Error('duplicate')
          registered.set(tool.name, tool)
          return () => registered.delete(tool.name)
        },
      },
    }
    const dispose = registerContentTools(fakeCtx, tools)
    assert.equal(registered.size, 18)
    assert.equal(fakeCtx.tools.get?.('content_list_channels'), undefined)
    assert.equal(typeof registered.get('content_request_publish').execute, 'function')
    dispose()
    assert.equal(registered.size, 0)
  } finally {
    await host.close()
  }
})

test('T5 tools: idea/article/version/preflight/refresh/import tools share domain services and audit every call', async () => {
  const ctx = await createT5Host()
  const { host, api } = ctx
  try {
    const tools = toolMap(host.workbench.tools)

    // content_create_idea / content_list_ideas / content_update_idea
    const createdIdea = await tools.content_create_idea.execute({ title: '工具创建选题', angle: '角度', sourceRefs: '素材' })
    assert.equal(createdIdea.ok, true)
    assert.ok(createdIdea.id)
    assert.equal(createdIdea.title, '工具创建选题')
    assert.equal(host.services.ideas.get(createdIdea.id).title, '工具创建选题')
    let ev = lastToolEvent(host, 'content_create_idea')
    assert.deepEqual(ev.actor, { type: 'agent', id: 'content_create_idea' })
    assert.equal(ev.payload.tool, 'content_create_idea')
    assert.equal(ev.payload.ok, true)
    assert.equal(ev.payload.argsSummary.title, '工具创建选题')

    const updatedIdea = await tools.content_update_idea.execute({ id: createdIdea.id, angle: '新角度' })
    assert.equal(updatedIdea.ok, true)
    assert.equal(updatedIdea.angle, '新角度')
    const ideaList = await tools.content_list_ideas.execute({ status: 'idea' })
    assert.equal(ideaList.ok, true)
    assert.ok(Array.isArray(ideaList.items) && ideaList.items.some((idea) => idea.id === createdIdea.id))

    await assert.rejects(() => tools.content_update_idea.execute({ id: 'missing-idea', angle: 'x' }), (error) => error.code === 'not_found')
    ev = lastToolEvent(host, 'content_update_idea')
    assert.equal(ev.payload.ok, false)
    assert.equal(ev.payload.code, 'not_found')
    assert.deepEqual(ev.actor, { type: 'agent', id: 'content_update_idea' })

    // content_import_topic_pool tool
    const imported = await tools.content_import_topic_pool.execute({})
    assert.equal(imported.ok, true)
    assert.equal(imported.imported, 4)
    assert.deepEqual(imported.skipped, [])
    assert.equal(imported.createdArticleIds.length, 1)
    assert.ok(lastToolEvent(host, 'content_import_topic_pool'))

    // content_create_article from a writing idea, then tool refresh + preflight advance + get_article/get_version
    const writingIdea = host.services.ideas.list().find((idea) => idea.status === 'writing')
    const createdArticle = await tools.content_create_article.execute({ ideaId: writingIdea.id, title: '工具写文章', slug: 'tool-article' })
    assert.equal(createdArticle.ok, true)
    assert.equal(createdArticle.status, 'drafting')
    const refreshed = await tools.content_refresh_yuque.execute({ articleId: createdArticle.id })
    assert.equal(refreshed.ok, true)
    assert.equal(refreshed.changed, true)
    assert.equal(typeof refreshed.version.contentHash, 'string')
    assert.ok(refreshed.staleCount === 0)

    const preflight = await tools.content_preflight.execute({ articleId: createdArticle.id, advance: true, channelIds: ['site-vitepress'] })
    assert.equal(preflight.ok, true)
    assert.equal(preflight.results[0].channelId, 'site-vitepress')
    assert.equal(host.services.articles.get(createdArticle.id).status, 'ready', 'tool preflight advance uses the same rule as UI')

    const getArticle = await tools.content_get_article.execute({ id: createdArticle.id })
    assert.equal(getArticle.ok, true)
    assert.equal(getArticle.id, createdArticle.id)
    assert.equal(getArticle.currentVersion.canonicalJson, undefined, 'default summary excludes body')
    assert.ok(Array.isArray(getArticle.versions) && getArticle.versions.length === 1)
    assert.equal((await api('GET', `/articles/${createdArticle.id}`)).json.data.status, 'ready')

    const getVersion = await tools.content_get_version.execute({ articleId: createdArticle.id })
    assert.equal(getVersion.ok, true)
    assert.equal(getVersion.versionId, refreshed.version.id)
    assert.ok(getVersion.canonical && typeof getVersion.canonical.body === 'string')
    assert.ok(getVersion.canonical.body.includes('正文内容'))

    const articleList = await tools.content_list_articles.execute({ status: 'ready' })
    assert.equal(articleList.ok, true)
    assert.ok(articleList.items.some((item) => item.id === createdArticle.id))
    assert.equal(articleList.items[0].sourceUpdated, false)

    // Audit redaction/truncation: long text and secret patterns never stored verbatim in argsSummary.
    const longText = 'LONG_TEXT_' + '很长的评论内容'.repeat(80) + ' access_token=SENTINEL_TOOL_TOKEN'
    const comment = await tools.content_add_comment.execute({ entityType: 'article', entityId: createdArticle.id, text: longText })
    assert.equal(comment.ok, true)
    const commentEvent = lastToolEvent(host, 'content_add_comment')
    assert.equal(commentEvent.payload.ok, true)
    const argsDump = JSON.stringify(commentEvent.payload.argsSummary)
    assert.ok(argsDump.length < 600, 'argsSummary should be truncated')
    assert.equal(argsDump.includes('SENTINEL_TOOL_TOKEN'), false, 'secret pattern must be redacted in argsSummary')
    assert.equal(commentEvent.row_json?.includes?.('SENTINEL_TOOL_TOKEN') ?? false, false)
  } finally {
    await host.close()
  }
})

test('T5 tools: prepare/request_publish (no token), blocked negatives, wechat guide, tasks/channels/jobs/comments', async () => {
  const siteStub = makeStubSiteAdapter()
  const ctx = await createT5Host({ siteAdapter: siteStub })
  const { host, api } = ctx
  try {
    const tools = toolMap(host.workbench.tools)
    const { article } = await createArticleWithVersion(ctx, { title: '工具发布文章', slug: 'tool-publish' })
    // Make article ready via tool preflight advance: draft first via HTTP status update.
    await api('POST', `/articles/${article.id}/status`, { to: 'drafting' })
    const preflight = await tools.content_preflight.execute({ articleId: article.id, advance: true })
    assert.equal(preflight.ok, true)
    assert.equal(host.services.articles.get(article.id).status, 'ready')

    // wechat/manual guide path: no publication created and no token.
    const wechatGuide = await tools.content_request_publish.execute({ articleId: article.id, channelId: 'wechat' })
    assert.equal(wechatGuide.ok, true)
    assert.equal(wechatGuide.publicationId, null)
    assert.match(wechatGuide.nextStep, /人工回填|prepare/)
    assert.equal(Object.hasOwn(wechatGuide, 'token'), false)
    assert.equal(Object.hasOwn(wechatGuide, 'gateA'), false)
    assert.equal(host.services.db.get('SELECT COUNT(*) AS n FROM publications').n, 0)
    assert.equal(host.services.db.get('SELECT COUNT(*) AS n FROM confirm_tokens').n, 0)

    // Without preview -> preview_required (tool rejected + event ok:false code).
    await assert.rejects(() => tools.content_request_publish.execute({ articleId: article.id, channelId: 'site-vitepress' }), (error) => error.code === 'preview_required')
    let rejected = lastToolEvent(host, 'content_request_publish')
    assert.equal(rejected.payload.ok, false)
    assert.equal(rejected.payload.code, 'preview_required')

    // prepare_channel enqueues site preview job and does not touch external write; blocked gate rejects with event.
    const prepared = await tools.content_prepare_channel.execute({ articleId: article.id, channelId: 'site-vitepress' })
    assert.equal(prepared.ok, true)
    assert.ok(prepared.jobId)
    assert.equal(prepared.jobType, 'site.preview_build')
    await host.services.queue.waitForJob(prepared.jobId, { timeoutMs: 5000 })

    siteStub.state.checks = [{ id: 'site.block', severity: 'block', blocks: ['site'], message: '工具门禁阻断' }]
    await assert.rejects(() => tools.content_prepare_channel.execute({ articleId: article.id, channelId: 'site-vitepress' }), (error) => error.code === 'preflight_failed')
    rejected = lastToolEvent(host, 'content_prepare_channel')
    assert.equal(rejected.payload.ok, false)
    assert.equal(rejected.payload.code, 'preflight_failed')
    siteStub.state.checks = []

    // content_request_publish creates pending without confirm token or gateA material.
    const publishReq = await tools.content_request_publish.execute({ articleId: article.id, channelId: 'site-vitepress' })
    assert.equal(publishReq.ok, true)
    assert.ok(publishReq.publicationId)
    assert.equal(publishReq.preflight.channelId, 'site-vitepress')
    assert.equal(publishReq.nextStep, '请在工作台结果页确认 Gate A')
    assert.equal(Object.hasOwn(publishReq, 'token'), false)
    assert.equal(Object.hasOwn(publishReq, 'gateA'), false)
    assert.equal(Object.hasOwn(publishReq, 'confirmToken'), false)
    assert.equal(JSON.stringify(publishReq).includes('token'), false)
    const pendingRow = host.services.db.get('SELECT * FROM publications WHERE id = ?', publishReq.publicationId)
    assert.equal(pendingRow.status, 'pending')
    assert.equal(host.services.db.get('SELECT COUNT(*) AS n FROM confirm_tokens WHERE publication_id = ?', publishReq.publicationId).n, 0, 'tool must not create a usable confirm token')
    const reqEvent = lastToolEvent(host, 'content_request_publish')
    assert.equal(reqEvent.payload.ok, true)
    assert.deepEqual(reqEvent.actor, { type: 'agent', id: 'content_request_publish' })

    // Duplicate request -> conflict (event ok:false code conflict); blocked preflight after preview -> preflight_failed.
    await assert.rejects(() => tools.content_request_publish.execute({ articleId: article.id, channelId: 'site-vitepress' }), (error) => error.code === 'conflict')
    rejected = lastToolEvent(host, 'content_request_publish')
    assert.equal(rejected.payload.ok, false)
    assert.equal(rejected.payload.code, 'conflict')

    // Tasks + comments + comments tool; task cannot auto re-publish.
    const task = await tools.content_list_tasks.execute({})
    assert.equal(task.ok, true)
    assert.ok(Array.isArray(task.items))
    const taskCreated = host.services.tasks.create({ title: '工具任务', checklist: [{ id: '1', text: '检查', done: false }] })
    const taskUpdated = await tools.content_update_task.execute({ taskId: taskCreated.id, status: 'blocked', blockedReason: '等审校', comment: '任务评论', ifRevision: taskCreated.revision })
    assert.equal(taskUpdated.ok, true)
    assert.equal(taskUpdated.status, 'blocked')
    assert.equal(host.services.tasks.get(taskCreated.id).status, 'blocked')
    assert.equal(host.services.comments.list({ entityType: 'task', entityId: taskCreated.id }).length, 1)
    const taskList = await tools.content_list_tasks.execute({ type: 'content', status: 'blocked' })
    assert.ok(taskList.items.some((item) => item.id === taskCreated.id))

    // list_channels: tier/capabilities/credentials presence, no secret values, wechat only-export note.
    await api('POST', '/credentials', { key: 'yuque.token', value: 'SENTINEL_TOOL_CHANNEL_SECRET' })
    const channels = await tools.content_list_channels.execute({})
    assert.equal(channels.ok, true)
    assert.ok(channels.channels.length >= 4)
    const wechat = channels.channels.find((channel) => channel.id === 'wechat')
    assert.equal(wechat.tier, 'export')
    assert.equal(wechat.capabilities.draftPushImplemented, false)
    assert.match(wechat.note, /仅导出/)
    assertLosslessJson(channels)
    assert.deepStrictEqual(JSON.parse(JSON.stringify(channels)), channels)
    for (const channel of channels.channels) {
      if (channel.id === 'wechat') assert.equal(typeof channel.note, 'string')
      else assert.equal(Object.hasOwn(channel, 'note'), false, `non-wechat channel ${channel.id} must omit note key (no undefined)`)
    }
    // other read-only tool outputs are also lossless JSON (no undefined own props)
    for (const toolName of ['content_list_ideas', 'content_list_articles', 'content_list_tasks']) {
      const tool = tools[toolName]
      if (!tool) continue
      const out = toolName === 'content_list_articles' ? await tool.execute({}) : await tool.execute({})
      assertLosslessJson(out, toolName)
      assert.deepStrictEqual(JSON.parse(JSON.stringify(out)), out)
    }
    assert.equal(channels.credentials.yuque.configured, true)
    assert.equal(JSON.stringify(channels).includes('SENTINEL_TOOL_CHANNEL_SECRET'), false)
    assert.equal(channels.channels.some((channel) => Object.keys(channel.credentials ?? {}).length > 0), false)

    // Jobs log tools.
    const job = await tools.content_get_job.execute({ jobId: prepared.jobId })
    assert.equal(job.ok, true)
    assert.equal(job.id, prepared.jobId)
    assert.equal(job.status, 'succeeded')
    const log = await tools.content_get_job_log.execute({ jobId: prepared.jobId })
    assert.equal(log.ok, true)
    assert.equal(log.jobId, prepared.jobId)
    assert.equal(typeof log.text, 'string')
    await assert.rejects(() => tools.content_get_job.execute({ jobId: 'missing-job' }), (error) => error.code === 'not_found')
    const missingJobEvent = lastToolEvent(host, 'content_get_job')
    assert.equal(missingJobEvent.payload.ok, false)
    assert.equal(missingJobEvent.payload.code, 'not_found')

    // Every tool invocation above wrote an audit event with agent actor; no forbidden external write occurred.
    const toolEvents = host.services.db.query("SELECT entity_id, actor_json, payload_json FROM events WHERE action = 'tool.invoked'")
    assert.ok(toolEvents.length >= 10)
    for (const row of toolEvents) {
      const actor = JSON.parse(row.actor_json)
      const payload = JSON.parse(row.payload_json)
      assert.equal(actor.type, 'agent')
      assert.equal(actor.id, row.entity_id)
      assert.equal(payload.tool, row.entity_id)
      assert.equal(typeof payload.ok, 'boolean')
    }
    assert.equal(siteStub.calls.publish, 0, 'tools must never call adapter.publish')
    assert.equal(host.services.db.get('SELECT COUNT(*) AS n FROM confirm_tokens').n, 0)
  } finally {
    await host.close()
  }
})
test('T5 tools: exactly 18 contract tools, register/dispose works, no confirm/deploy/credential/restore/delete tools', async () => {
  const ctx = await createT5Host()
  const { host } = ctx
  try {
    const tools = createContentTools(host.services)
    assert.deepEqual(tools.map((tool) => tool.name).sort(), [...EXPECTED_TOOLS].sort())
    assert.equal(host.workbench.tools.length, 18)
    const forbidden = tools.filter((tool) => /(confirm|deploy|mark_published|set_credential|restore_backup|delete_|wechat_draft|publish_)/.test(tool.name))
    assert.deepEqual(forbidden, [])

    const registered = new Map()
    const fakeCtx = {
      tools: {
        register(tool) {
          if (registered.has(tool.name)) throw new Error('duplicate')
          registered.set(tool.name, tool)
          return () => registered.delete(tool.name)
        },
      },
    }
    const dispose = registerContentTools(fakeCtx, tools)
    assert.equal(registered.size, 18)
    assert.equal(fakeCtx.tools.get?.('content_list_channels'), undefined)
    assert.equal(typeof registered.get('content_request_publish').execute, 'function')
    dispose()
    assert.equal(registered.size, 0)
  } finally {
    await host.close()
  }
})

test('T5 tools: idea/article/version/preflight/refresh/import tools share domain services and audit every call', async () => {
  const ctx = await createT5Host()
  const { host, api } = ctx
  try {
    const tools = toolMap(host.workbench.tools)

    // content_create_idea / content_list_ideas / content_update_idea
    const createdIdea = await tools.content_create_idea.execute({ title: '工具创建选题', angle: '角度', sourceRefs: '素材' })
    assert.equal(createdIdea.ok, true)
    assert.ok(createdIdea.id)
    assert.equal(createdIdea.title, '工具创建选题')
    assert.equal(host.services.ideas.get(createdIdea.id).title, '工具创建选题')
    let ev = lastToolEvent(host, 'content_create_idea')
    assert.deepEqual(ev.actor, { type: 'agent', id: 'content_create_idea' })
    assert.equal(ev.payload.tool, 'content_create_idea')
    assert.equal(ev.payload.ok, true)
    assert.equal(ev.payload.argsSummary.title, '工具创建选题')

    const updatedIdea = await tools.content_update_idea.execute({ id: createdIdea.id, angle: '新角度' })
    assert.equal(updatedIdea.ok, true)
    assert.equal(updatedIdea.angle, '新角度')
    const ideaList = await tools.content_list_ideas.execute({ status: 'idea' })
    assert.equal(ideaList.ok, true)
    assert.ok(Array.isArray(ideaList.items) && ideaList.items.some((idea) => idea.id === createdIdea.id))

    await assert.rejects(() => tools.content_update_idea.execute({ id: 'missing-idea', angle: 'x' }), (error) => error.code === 'not_found')
    ev = lastToolEvent(host, 'content_update_idea')
    assert.equal(ev.payload.ok, false)
    assert.equal(ev.payload.code, 'not_found')
    assert.deepEqual(ev.actor, { type: 'agent', id: 'content_update_idea' })

    // content_import_topic_pool tool
    const imported = await tools.content_import_topic_pool.execute({})
    assert.equal(imported.ok, true)
    assert.equal(imported.imported, 4)
    assert.deepEqual(imported.skipped, [])
    assert.equal(imported.createdArticleIds.length, 1)
    assert.ok(lastToolEvent(host, 'content_import_topic_pool'))

    // content_create_article from a writing idea, then tool refresh + preflight advance + get_article/get_version
    const writingIdea = host.services.ideas.list().find((idea) => idea.status === 'writing')
    const createdArticle = await tools.content_create_article.execute({ ideaId: writingIdea.id, title: '工具写文章', slug: 'tool-article' })
    assert.equal(createdArticle.ok, true)
    assert.equal(createdArticle.status, 'drafting')
    const refreshed = await tools.content_refresh_yuque.execute({ articleId: createdArticle.id })
    assert.equal(refreshed.ok, true)
    assert.equal(refreshed.changed, true)
    assert.equal(typeof refreshed.version.contentHash, 'string')
    assert.ok(refreshed.staleCount === 0)

    const preflight = await tools.content_preflight.execute({ articleId: createdArticle.id, advance: true, channelIds: ['site-vitepress'] })
    assert.equal(preflight.ok, true)
    assert.equal(preflight.results[0].channelId, 'site-vitepress')
    assert.equal(host.services.articles.get(createdArticle.id).status, 'ready', 'tool preflight advance uses the same rule as UI')

    const getArticle = await tools.content_get_article.execute({ id: createdArticle.id })
    assert.equal(getArticle.ok, true)
    assert.equal(getArticle.id, createdArticle.id)
    assert.equal(getArticle.currentVersion.canonicalJson, undefined, 'default summary excludes body')
    assert.ok(Array.isArray(getArticle.versions) && getArticle.versions.length === 1)
    assert.equal((await api('GET', `/articles/${createdArticle.id}`)).json.data.status, 'ready')

    const getVersion = await tools.content_get_version.execute({ articleId: createdArticle.id })
    assert.equal(getVersion.ok, true)
    assert.equal(getVersion.versionId, refreshed.version.id)
    assert.ok(getVersion.canonical && typeof getVersion.canonical.body === 'string')
    assert.ok(getVersion.canonical.body.includes('正文内容'))

    const articleList = await tools.content_list_articles.execute({ status: 'ready' })
    assert.equal(articleList.ok, true)
    assert.ok(articleList.items.some((item) => item.id === createdArticle.id))
    assert.equal(articleList.items[0].sourceUpdated, false)

    // Audit redaction/truncation: long text and secret patterns never stored verbatim in argsSummary.
    const longText = 'LONG_TEXT_' + '很长的评论内容'.repeat(80) + ' access_token=SENTINEL_TOOL_TOKEN'
    const comment = await tools.content_add_comment.execute({ entityType: 'article', entityId: createdArticle.id, text: longText })
    assert.equal(comment.ok, true)
    const commentEvent = lastToolEvent(host, 'content_add_comment')
    assert.equal(commentEvent.payload.ok, true)
    const argsDump = JSON.stringify(commentEvent.payload.argsSummary)
    assert.ok(argsDump.length < 600, 'argsSummary should be truncated')
    assert.equal(argsDump.includes('SENTINEL_TOOL_TOKEN'), false, 'secret pattern must be redacted in argsSummary')
    assert.equal(commentEvent.row_json?.includes?.('SENTINEL_TOOL_TOKEN') ?? false, false)
  } finally {
    await host.close()
  }
})

test('T5 tools: prepare/request_publish (no token), blocked negatives, wechat guide, tasks/channels/jobs/comments', async () => {
  const siteStub = makeStubSiteAdapter()
  const ctx = await createT5Host({ siteAdapter: siteStub })
  const { host, api } = ctx
  try {
    const tools = toolMap(host.workbench.tools)
    const { article } = await createArticleWithVersion(ctx, { title: '工具发布文章', slug: 'tool-publish' })
    // Make article ready via tool preflight advance: draft first via HTTP status update.
    await api('POST', `/articles/${article.id}/status`, { to: 'drafting' })
    const preflight = await tools.content_preflight.execute({ articleId: article.id, advance: true })
    assert.equal(preflight.ok, true)
    assert.equal(host.services.articles.get(article.id).status, 'ready')

    // wechat/manual guide path: no publication created and no token.
    const wechatGuide = await tools.content_request_publish.execute({ articleId: article.id, channelId: 'wechat' })
    assert.equal(wechatGuide.ok, true)
    assert.equal(wechatGuide.publicationId, null)
    assert.match(wechatGuide.nextStep, /人工回填|prepare/)
    assert.equal(Object.hasOwn(wechatGuide, 'token'), false)
    assert.equal(Object.hasOwn(wechatGuide, 'gateA'), false)
    assert.equal(host.services.db.get('SELECT COUNT(*) AS n FROM publications').n, 0)
    assert.equal(host.services.db.get('SELECT COUNT(*) AS n FROM confirm_tokens').n, 0)

    // Without preview -> preview_required (tool rejected + event ok:false code).
    await assert.rejects(() => tools.content_request_publish.execute({ articleId: article.id, channelId: 'site-vitepress' }), (error) => error.code === 'preview_required')
    let rejected = lastToolEvent(host, 'content_request_publish')
    assert.equal(rejected.payload.ok, false)
    assert.equal(rejected.payload.code, 'preview_required')

    // prepare_channel enqueues site preview job and does not touch external write; blocked gate rejects with event.
    const prepared = await tools.content_prepare_channel.execute({ articleId: article.id, channelId: 'site-vitepress' })
    assert.equal(prepared.ok, true)
    assert.ok(prepared.jobId)
    assert.equal(prepared.jobType, 'site.preview_build')
    await host.services.queue.waitForJob(prepared.jobId, { timeoutMs: 5000 })

    siteStub.state.checks = [{ id: 'site.block', severity: 'block', blocks: ['site'], message: '工具门禁阻断' }]
    await assert.rejects(() => tools.content_prepare_channel.execute({ articleId: article.id, channelId: 'site-vitepress' }), (error) => error.code === 'preflight_failed')
    rejected = lastToolEvent(host, 'content_prepare_channel')
    assert.equal(rejected.payload.ok, false)
    assert.equal(rejected.payload.code, 'preflight_failed')
    siteStub.state.checks = []

    // content_request_publish creates pending without confirm token or gateA material.
    const publishReq = await tools.content_request_publish.execute({ articleId: article.id, channelId: 'site-vitepress' })
    assert.equal(publishReq.ok, true)
    assert.ok(publishReq.publicationId)
    assert.equal(publishReq.preflight.channelId, 'site-vitepress')
    assert.equal(publishReq.nextStep, '请在工作台结果页确认 Gate A')
    assert.equal(Object.hasOwn(publishReq, 'token'), false)
    assert.equal(Object.hasOwn(publishReq, 'gateA'), false)
    assert.equal(Object.hasOwn(publishReq, 'confirmToken'), false)
    assert.equal(JSON.stringify(publishReq).includes('token'), false)
    const pendingRow = host.services.db.get('SELECT * FROM publications WHERE id = ?', publishReq.publicationId)
    assert.equal(pendingRow.status, 'pending')
    assert.equal(host.services.db.get('SELECT COUNT(*) AS n FROM confirm_tokens WHERE publication_id = ?', publishReq.publicationId).n, 0, 'tool must not create a usable confirm token')
    const reqEvent = lastToolEvent(host, 'content_request_publish')
    assert.equal(reqEvent.payload.ok, true)
    assert.deepEqual(reqEvent.actor, { type: 'agent', id: 'content_request_publish' })

    // Duplicate request -> conflict (event ok:false code conflict); blocked preflight after preview -> preflight_failed.
    await assert.rejects(() => tools.content_request_publish.execute({ articleId: article.id, channelId: 'site-vitepress' }), (error) => error.code === 'conflict')
    rejected = lastToolEvent(host, 'content_request_publish')
    assert.equal(rejected.payload.ok, false)
    assert.equal(rejected.payload.code, 'conflict')

    // Tasks + comments + comments tool; task cannot auto re-publish.
    const task = await tools.content_list_tasks.execute({})
    assert.equal(task.ok, true)
    assert.ok(Array.isArray(task.items))
    const taskCreated = host.services.tasks.create({ title: '工具任务', checklist: [{ id: '1', text: '检查', done: false }] })
    const taskUpdated = await tools.content_update_task.execute({ taskId: taskCreated.id, status: 'blocked', blockedReason: '等审校', comment: '任务评论', ifRevision: taskCreated.revision })
    assert.equal(taskUpdated.ok, true)
    assert.equal(taskUpdated.status, 'blocked')
    assert.equal(host.services.tasks.get(taskCreated.id).status, 'blocked')
    assert.equal(host.services.comments.list({ entityType: 'task', entityId: taskCreated.id }).length, 1)
    const taskList = await tools.content_list_tasks.execute({ type: 'content', status: 'blocked' })
    assert.ok(taskList.items.some((item) => item.id === taskCreated.id))

    // list_channels: tier/capabilities/credentials presence, no secret values, wechat only-export note.
    await api('POST', '/credentials', { key: 'yuque.token', value: 'SENTINEL_TOOL_CHANNEL_SECRET' })
    const channels = await tools.content_list_channels.execute({})
    assert.equal(channels.ok, true)
    assert.ok(channels.channels.length >= 4)
    const wechat = channels.channels.find((channel) => channel.id === 'wechat')
    assert.equal(wechat.tier, 'export')
    assert.equal(wechat.capabilities.draftPushImplemented, false)
    assert.match(wechat.note, /仅导出/)
    assert.equal(channels.credentials.yuque.configured, true)
    assert.equal(JSON.stringify(channels).includes('SENTINEL_TOOL_CHANNEL_SECRET'), false)
    assert.equal(channels.channels.some((channel) => Object.keys(channel.credentials ?? {}).length > 0), false)

    // Jobs log tools.
    const job = await tools.content_get_job.execute({ jobId: prepared.jobId })
    assert.equal(job.ok, true)
    assert.equal(job.id, prepared.jobId)
    assert.equal(job.status, 'succeeded')
    const log = await tools.content_get_job_log.execute({ jobId: prepared.jobId })
    assert.equal(log.ok, true)
    assert.equal(log.jobId, prepared.jobId)
    assert.equal(typeof log.text, 'string')
    await assert.rejects(() => tools.content_get_job.execute({ jobId: 'missing-job' }), (error) => error.code === 'not_found')
    const missingJobEvent = lastToolEvent(host, 'content_get_job')
    assert.equal(missingJobEvent.payload.ok, false)
    assert.equal(missingJobEvent.payload.code, 'not_found')

    // Every tool invocation above wrote an audit event with agent actor; no forbidden external write occurred.
    const toolEvents = host.services.db.query("SELECT entity_id, actor_json, payload_json FROM events WHERE action = 'tool.invoked'")
    assert.ok(toolEvents.length >= 10)
    for (const row of toolEvents) {
      const actor = JSON.parse(row.actor_json)
      const payload = JSON.parse(row.payload_json)
      assert.equal(actor.type, 'agent')
      assert.equal(actor.id, row.entity_id)
      assert.equal(payload.tool, row.entity_id)
      assert.equal(typeof payload.ok, 'boolean')
    }
    assert.equal(siteStub.calls.publish, 0, 'tools must never call adapter.publish')
    assert.equal(host.services.db.get('SELECT COUNT(*) AS n FROM confirm_tokens').n, 0)
  } finally {
    await host.close()
  }
})
