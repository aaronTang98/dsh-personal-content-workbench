import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { createT5Host, createArticleWithVersion, makeReadyArticle, makeStubSiteAdapter, makeStubWechatAdapter, prepareSitePreview } from '../helpers/t5-fixtures.mjs'

function assertNoSnakeKeys(value, pathText = '$') {
  if (Array.isArray(value)) { value.forEach((item, idx) => assertNoSnakeKeys(item, `${pathText}[${idx}]`)); return }
  if (value && typeof value === 'object') {
    for (const [key, child] of Object.entries(value)) {
      if (key === 'draft_push') continue
      assert.equal(/_/.test(key), false, `snake_case response key at ${pathText}.${key}`)
      assertNoSnakeKeys(child, `${pathText}.${key}`)
    }
  }
}

test('T5 routes: state ETag/304, revision bump on write, camelCase-only JSON and trust fence negatives', async () => {
  const ctx = await createT5Host()
  const { host, api } = ctx
  try {
    const first = await host.request('GET', '/content-api/state')
    assert.equal(first.status, 200)
    assert.equal(first.json.ok, true)
    assert.match(first.headers.etag, /^W\/"\d+"$/)
    assert.ok(first.json.data.channels.length >= 4)
    assert.deepEqual(Object.keys(first.json.data.credentials), ['yuque'])
    assert.ok(first.json.data.jobs.active !== undefined)
    assert.ok(Array.isArray(first.json.data.jobs.recent))
    assert.ok(Array.isArray(first.json.data.backups))
    assertNoSnakeKeys(first.json)
    assert.equal(first.text.includes('content_hash'), false)
    assert.equal(first.text.includes('source_updated'), false)

    const cached = await host.request('GET', '/content-api/state', undefined, { headers: { 'if-none-match': first.headers.etag } })
    assert.equal(cached.status, 304)
    assert.equal(cached.text, '')
    assert.equal(cached.headers.etag, first.headers.etag)

    const created = await api('POST', '/ideas', { title: 'ETag 测试选题', column: '技术' })
    assert.equal(created.status, 200)
    assert.equal(created.json.ok, true)
    assert.equal(created.json.data.title, 'ETag 测试选题')
    assert.ok(created.json.revision > first.json.revision)
    assert.match(created.headers.etag, /^W\/"\d+"$/)
    assertNoSnakeKeys(created.json)
    const after = await host.request('GET', '/content-api/state', undefined, { headers: { 'if-none-match': first.headers.etag } })
    assert.equal(after.status, 200)
    assert.notEqual(after.headers.etag, first.headers.etag)
    assert.equal(after.json.data.ideas.some((idea) => idea.title === 'ETag 测试选题'), true)

    // Trust fence negatives: no audit events from rejected requests.
    const beforeRejects = host.services.db.query("SELECT COUNT(*) AS n FROM events WHERE action = 'idea.created'")[0].n
    for (const [label, headers, expectedCode] of [
      ['missing origin', { 'x-pcw': '1' }, 'bad_origin'],
      ['cross site origin', { origin: 'http://evil.example', 'x-pcw': '1' }, 'bad_origin'],
      ['cross-site fetch metadata', { origin: host.url, 'x-pcw': '1', 'sec-fetch-site': 'cross-site' }, 'bad_origin'],
      ['missing x-pcw', { origin: host.url }, 'trust_fence'],
      ['wrong x-pcw', { origin: host.url, 'x-pcw': 'yes' }, 'trust_fence'],
      ['non-json content type', { origin: host.url, 'x-pcw': '1', 'content-type': 'text/plain' }, 'trust_fence'],
      ['bad host', { host: 'evil.example', origin: host.url, 'x-pcw': '1' }, 'bad_origin'],
    ]) {
      const res = await host.request('POST', '/content-api/ideas', { title: `rejected-${label}` }, { headers })
      assert.equal(res.status, 403, label)
      assert.equal(res.json.code, expectedCode, label)
      assert.equal(res.json.ok, false, label)
    }
    const afterRejects = host.services.db.query("SELECT COUNT(*) AS n FROM events WHERE action = 'idea.created'")[0].n
    assert.equal(afterRejects, beforeRejects, 'rejected requests must not write audit/business events')
    assert.equal(host.services.ideas.list().some((idea) => idea.title.startsWith('rejected-')), false)

    // Invalid JSON / non-object JSON / unknown route / wrong method / wrong content type on GET
    const badJson = await host.request('POST', '/content-api/ideas', '{bad json', { headers: { origin: host.url, 'x-pcw': '1', 'content-type': 'application/json' } })
    assert.equal(badJson.status, 400)
    assert.equal(badJson.json.code, 'bad_request')
    const arrayJson = await api('POST', '/ideas', [])
    assert.equal(arrayJson.status, 400)
    assert.equal(arrayJson.json.code, 'bad_request')
    const unknown = await api('GET', '/does-not-exist')
    assert.equal(unknown.status, 404)
    assert.equal(unknown.json.code, 'not_found')
    const methodNotAllowed = await host.request('POST', '/content-api/ping', {}, { headers: { origin: host.url, 'x-pcw': '1' } })
    assert.equal(methodNotAllowed.status, 405)
    assert.equal(methodNotAllowed.json.code, 'method_not_allowed')
    const ping = await host.request('GET', '/content-api/ping')
    assert.equal(ping.status, 200)
    assert.equal(ping.json.data.pong, true)
    assert.equal(ping.headers['cache-control'], 'no-store')
  } finally {
    await host.close()
  }
})

test('T5 routes: topic-pool and legacy imports with dedupe, path limits and DB side effects', async () => {
  const ctx = await createT5Host()
  const { host, api, env, blogRepoDir } = ctx
  try {
    // Bad/empty/escaping paths do not write.
    fs.writeFileSync(path.join(env.root, 'outside.md'), '| # | 选题 | 状态 |\n|---|---|---|\n| 1 | 越界 | idea |\n')
    const escape = await api('POST', '/ideas/import', { path: '../outside.md' })
    assert.equal(escape.status, 400)
    assert.equal(host.services.ideas.list().length, 0)
    const absoluteEscape = await api('POST', '/ideas/import', { path: path.join(env.root, 'outside.md') })
    assert.equal(absoluteEscape.status, 400)
    assert.equal(host.services.ideas.list().length, 0)
    fs.writeFileSync(path.join(blogRepoDir, 'docs', 'empty.md'), '\n\n')
    const empty = await api('POST', '/ideas/import', { path: 'docs/empty.md' })
    assert.equal(empty.status, 400)
    assert.equal(host.services.ideas.list().length, 0)

    const imported = await api('POST', '/ideas/import', {})
    assert.equal(imported.status, 200)
    assert.equal(imported.json.data.imported, 4)
    assert.deepEqual(imported.json.data.skipped, [])
    assert.equal(imported.json.data.createdArticleIds.length, 1)
    const ideas = host.services.ideas.list()
    assert.equal(ideas.length, 4)
    const publishedIdea = ideas.find((idea) => idea.title === '测试选题二：已发布文章')
    assert.equal(publishedIdea.column, '工具与产品')
    assert.equal(publishedIdea.status, 'published')
    assert.ok(publishedIdea.sourceRefs.includes('doc_id 294405402'))
    const publishedArticle = host.services.articles.get(imported.json.data.createdArticleIds[0])
    assert.equal(publishedArticle.status, 'published')
    assert.equal(publishedArticle.yuqueDocId, '294405402')
    assert.equal(publishedArticle.canonicalUrl, 'https://example.test/ai/2026-12-06-agent.html')
    assert.ok(publishedArticle.externalLinks.length >= 1)
    assert.equal(host.services.versions.list(publishedArticle.id).length, 0, 'topic-pool published row imports metadata only')

    // Duplicate import must not overwrite edits.
    const edited = ideas.find((idea) => idea.title === '测试选题一：Agent 契约')
    const update = await api('POST', `/ideas/${edited.id}`, { title: edited.title, angle: '用户编辑后的角度' })
    assert.equal(update.status, 200)
    const duplicate = await api('POST', '/ideas/import', {})
    assert.equal(duplicate.status, 200)
    assert.equal(duplicate.json.data.imported, 0)
    assert.equal(duplicate.json.data.skipped.length, 4)
    assert.equal(duplicate.json.data.skipped.every((item) => item.reason === 'already_exists'), true)
    assert.equal(host.services.ideas.get(edited.id).angle, '用户编辑后的角度')
    assert.ok(host.services.events.list({ entityType: 'idea', entityId: edited.id }).some((event) => event.action === 'idea.updated'))

    // Legacy import: metadata only, no versions, idempotent by yuque_id/title.
    const legacy = await api('POST', '/articles/import-legacy', {})
    assert.equal(legacy.status, 200)
    assert.equal(legacy.json.data.imported, 2)
    assert.equal(legacy.json.data.articleIds.length, 2)
    for (const id of legacy.json.data.articleIds) {
      const article = host.services.articles.get(id)
      assert.equal(article.status, 'published')
      assert.equal(article.currentVersionId, null)
      assert.ok(article.yuqueDocId)
      assert.ok(article.canonicalUrl.includes('/ai/2026-12-'))
      assert.equal(host.services.versions.list(id).length, 0)
    }
    const legacyAgain = await api('POST', '/articles/import-legacy', {})
    assert.equal(legacyAgain.status, 200)
    assert.equal(legacyAgain.json.data.imported, 0)
    assert.equal(legacyAgain.json.data.skipped.length, 2)
    assert.equal(legacyAgain.json.data.skipped.every((item) => item.reason === 'already_exists'), true)
  } finally {
    await host.close()
  }
})

test('T5 routes: article CRUD, channelOverrides validation alias, status, versions, review/preflight version binding and advance', async () => {
  const ctx = await createT5Host()
  const { host, api } = ctx
  try {
    const ideaRes = await api('POST', '/ideas', { title: '来源选题', status: 'writing' })
    assert.equal(ideaRes.status, 200)
    const created = await api('POST', '/articles', { ideaId: ideaRes.json.data.id, title: '由选题创建', slug: 'from-idea' })
    assert.equal(created.status, 200)
    assert.equal(created.json.data.status, 'drafting')
    assert.deepEqual(created.json.data.publications, [])
    assert.equal(created.json.data.currentVersion, null)
    assertNoSnakeKeys(created.json)

    const direct = await api('POST', '/articles', { title: '直接创建', slug: 'direct' })
    assert.equal(direct.status, 200)
    assert.equal(direct.json.data.status, 'outline')

    const invalidOverride = await api('POST', `/articles/${direct.json.data.id}`, { channelTitleOverrides: { wechat: { title: '   ' } } })
    assert.equal(invalidOverride.status, 400)
    assert.equal(invalidOverride.json.code, 'bad_request')
    assert.equal(invalidOverride.json.details.field, 'channelOverrides.wechat.title')
    const longTitle = '字'.repeat(33)
    const tooLong = await api('POST', `/articles/${direct.json.data.id}`, { channelOverrides: { wechat: { title: longTitle } } })
    assert.equal(tooLong.status, 400)
    assert.equal(tooLong.json.details.field, 'channelOverrides.wechat.title')
    const validOverride = await api('POST', `/articles/${direct.json.data.id}`, { channelTitleOverrides: { wechat: { title: '短文标题' } } })
    assert.equal(validOverride.status, 200)
    assert.equal(validOverride.json.data.channelOverrides.wechat.title, '短文标题')

    const staleUpdate = await api('POST', `/articles/${direct.json.data.id}`, { title: '冲突更新', ifRevision: 0 })
    assert.equal(staleUpdate.status, 409)
    assert.equal(staleUpdate.json.code, 'conflict')
    assert.ok(staleUpdate.json.details.current)

    // Version v1 + review/preflight event binding.
    const refresh1 = await api('POST', `/articles/${direct.json.data.id}/yuque/refresh`, {})
    assert.equal(refresh1.status, 200)
    const v1 = refresh1.json.data.version
    assert.ok(v1 && v1.contentHash)
    assertNoSnakeKeys(refresh1.json)
    const detail = await api('GET', `/articles/${direct.json.data.id}`)
    assert.equal(detail.status, 200)
    assert.equal(detail.json.data.versions.length, 1)
    assert.equal(detail.json.data.versions[0].contentHash, v1.contentHash)
    assert.equal(detail.json.data.currentVersion.canonicalJson !== undefined, true)
    const versionRes = await api('GET', `/articles/${direct.json.data.id}/versions/${v1.id}`)
    assert.equal(versionRes.status, 200)
    assert.equal(versionRes.json.data.id, v1.id)
    assert.ok(versionRes.json.data.canonical && Array.isArray(versionRes.json.data.canonical.meta) === false)

    const review = await api('POST', `/articles/${direct.json.data.id}/review`, { conclusion: 'pass', note: 'LGTM', checklist: [{ id: 'c1', result: 'pass' }] })
    assert.equal(review.status, 200)
    assert.equal(review.json.data.review.conclusion, 'pass')
    assert.equal(review.json.data.review.versionId, v1.id)
    const reviewEvent = host.services.db.get("SELECT payload_json, actor_json FROM events WHERE action = 'review.completed' ORDER BY created_at DESC, rowid DESC LIMIT 1")
    const reviewPayload = JSON.parse(reviewEvent.payload_json)
    assert.equal(reviewPayload.versionId, v1.id)
    assert.equal(reviewPayload.contentHash, v1.contentHash)
    const preflight = await api('POST', `/articles/${direct.json.data.id}/preflight`, { advance: false })
    assert.equal(preflight.status, 200)
    assert.equal(preflight.json.data.versionId, v1.id)
    assert.equal(preflight.json.data.contentHash, v1.contentHash)
    assert.ok(Array.isArray(preflight.json.data.results) && preflight.json.data.results.length >= 4)
    const preflightEvent = host.services.db.get("SELECT payload_json FROM events WHERE action = 'preflight.completed' ORDER BY created_at DESC, rowid DESC LIMIT 1")
    const preflightPayload = JSON.parse(preflightEvent.payload_json)
    assert.equal(preflightPayload.versionId, v1.id)
    assert.equal(preflightPayload.contentHash, v1.contentHash)
    assertNoSnakeKeys(preflight.json)

    // Version v2 via refresh with changed content; old v1 review/preflight must not approve ready.
    const statusDrafting = await api('POST', `/articles/${direct.json.data.id}/status`, { to: 'drafting' })
    assert.equal(statusDrafting.status, 200)
    const statusInReview = await api('POST', `/articles/${direct.json.data.id}/status`, { to: 'in_review' })
    assert.equal(statusInReview.status, 200)
    ctx.setNow(ctx.getNow() + 1000)
    const refresh2 = await api('POST', `/articles/${direct.json.data.id}/yuque/refresh`, {})
    assert.equal(refresh2.status, 200)
    assert.equal(refresh2.json.data.changed, true)
    const v2 = refresh2.json.data.version
    assert.notEqual(v2.contentHash, v1.contentHash)
    const blockedReady = await api('POST', `/articles/${direct.json.data.id}/status`, { to: 'ready' })
    assert.equal(blockedReady.status, 409)
    assert.equal(blockedReady.json.code, 'review_blocked')
    assert.ok(blockedReady.json.details.findings.some((finding) => finding.id === 'review.stale_version'))

    const advanceBlocked = await api('POST', `/articles/${direct.json.data.id}/preflight`, { advance: true })
    assert.equal(advanceBlocked.status, 200)
    // advance wrote a fresh preflight.completed for v2 so now ready is allowed
    const afterAdvance = await api('GET', `/articles/${direct.json.data.id}`)
    assert.equal(afterAdvance.json.data.status, 'ready')

    // Preflight advance from drafting now works; from outline remains outline.
    const raw = await createArticleWithVersion(ctx, { title: '草稿推进', slug: 'advance-demo' })
    await api('POST', `/articles/${raw.article.id}/status`, { to: 'drafting' })
    const advanced = await api('POST', `/articles/${raw.article.id}/preflight`, { advance: true })
    assert.equal(advanced.status, 200)
    assert.equal(host.services.articles.get(raw.article.id).status, 'ready')
    const advanceStatusEvents = host.services.db.query("SELECT payload_json FROM events WHERE action = 'article.status_changed' AND entity_id = ? ORDER BY rowid ASC", raw.article.id).map((row) => JSON.parse(row.payload_json))
    const lastAdvanceStatus = advanceStatusEvents[advanceStatusEvents.length - 1]
    assert.equal(lastAdvanceStatus.from, 'drafting')
    assert.equal(lastAdvanceStatus.to, 'ready')
    assert.equal(lastAdvanceStatus.reason, 'preflight.advance')

    // Article not found / status invalid / bad conclusion
    assert.equal((await api('GET', '/articles/missing-id')).status, 404)
    const badTransition = await api('POST', `/articles/${direct.json.data.id}/status`, { to: 'idea' })
    assert.equal(badTransition.status, 409)
    assert.equal(badTransition.json.code, 'invalid_state_transition')
    const badReview = await api('POST', `/articles/${direct.json.data.id}/review`, { conclusion: 'maybe' })
    assert.equal(badReview.status, 400)
  } finally {
    await host.close()
  }
})

test('T5 routes: comments, links, tasks (no ops), channels config/health, credentials whitelist and backups/artifacts/jobs', async () => {
  const ctx = await createT5Host({ fetch: async () => ({ status: 200 }) })
  const { host, api } = ctx
  try {
    const { article } = await createArticleWithVersion(ctx, { title: '互动文章', slug: 'interact' })
    const comment = await api('POST', `/articles/${article.id}/comments`, { body: '第一条评论' })
    assert.equal(comment.status, 200)
    assert.equal(comment.json.data.body, '第一条评论')
    assert.equal(comment.json.data.entityType, 'article')
    const detail = await api('GET', `/articles/${article.id}`)
    assert.equal(detail.json.data.comments.length, 1)
    assert.ok(detail.json.data.comments[0].createdAt)

    const link = await api('POST', `/articles/${article.id}/links`, { kind: 'external', label: '外部链接', url: 'https://example.test/ref' })
    assert.equal(link.status, 200)
    assert.equal(link.json.data.url, 'https://example.test/ref')
    const badLink = await api('POST', `/articles/${article.id}/links`, { kind: 'external', label: 'bad', url: 'javascript:alert(1)' })
    assert.equal(badLink.status, 400)
    const deleted = await api('POST', `/links/${link.json.data.id}/delete`, {})
    assert.equal(deleted.status, 200)
    assert.equal(deleted.json.data.deleted, true)
    assert.equal(host.services.links.list('article', article.id).length, 0)

    const task = await api('POST', '/tasks', { title: '内容清单任务', checklist: [{ id: 'c1', text: '核对事实', done: false }] })
    assert.equal(task.status, 200)
    assert.equal(task.json.data.type, 'content')
    assert.equal(task.json.data.status, 'todo')
    const opsTask = await api('POST', '/tasks', { type: 'ops', title: '运维任务' })
    assert.equal(opsTask.status, 400)
    const updatedTask = await api('POST', `/tasks/${task.json.data.id}`, { status: 'blocked', blockedReason: '等素材', ifRevision: task.json.data.revision })
    assert.equal(updatedTask.status, 200)
    assert.equal(updatedTask.json.data.status, 'blocked')
    assert.equal(updatedTask.json.data.blockedReason, '等素材')
    const conflictTask = await api('POST', `/tasks/${task.json.data.id}`, { status: 'done', ifRevision: task.json.data.revision })
    assert.equal(conflictTask.status, 409)
    assert.equal(conflictTask.json.code, 'conflict')
    const taskComment = await api('POST', `/tasks/${task.json.data.id}/comments`, { text: '任务评论' })
    assert.equal(taskComment.status, 200)
    assert.equal(taskComment.json.data.entityType, 'task')

    // Channels: no GET /channels; state lists channels; config validates non-secret fields; health local/remote.
    assert.equal((await host.request('GET', '/content-api/channels')).status, 404)
    const state1 = await host.request('GET', '/content-api/state')
    const siteChannel = state1.json.data.channels.find((channel) => channel.id === 'site-vitepress')
    assert.ok(siteChannel && siteChannel.adapterId === 'site-vitepress')
    assert.equal(state1.json.data.channels.find((channel) => channel.id === 'wechat').capabilities.draftPushImplemented, false)
    const badConfigKey = await api('POST', '/channels/site-vitepress/config', { unknownKey: 'x' })
    assert.equal(badConfigKey.status, 400)
    const secretConfigKey = await api('POST', '/channels/wechat/config', { appSecret: 'SENTINEL_SECRET' })
    assert.equal(secretConfigKey.status, 400)
    assert.equal(secretConfigKey.text.includes('SENTINEL_SECRET'), false)
    const goodConfig = await api('POST', '/channels/site-vitepress/config', { branch: 'main' })
    assert.equal(goodConfig.status, 200)
    assert.equal(goodConfig.json.data.channel.config.branch, 'main')
    const health = await api('GET', '/channels/site-vitepress/health?remote=1')
    assert.equal(health.status, 200)
    assert.equal(health.json.data.channelId, 'site-vitepress')
    assert.equal(health.json.data.remote, true)
    assert.equal(health.json.data.healthy, true)
    assert.equal((await api('GET', '/channels/unknown/health')).status, 404)

    // Credentials: only yuque.token; no value reflection/storage leak; wechat rejected.
    assert.ok([404, 405].includes((await host.request('GET', '/content-api/credentials')).status))
    const wechatCred = await api('POST', '/credentials', { key: 'wechat.appSecret', value: 'SENTINEL_WECHAT' })
    assert.equal(wechatCred.status, 400)
    assert.equal(wechatCred.json.code, 'unknown_credential_key')
    assert.equal(wechatCred.text.includes('SENTINEL_WECHAT'), false)
    const cred = await api('POST', '/credentials', { key: 'yuque.token', value: 'SENTINEL_YUQUE_TOKEN_T5' })
    assert.equal(cred.status, 200)
    assert.equal(cred.json.data.configured, true)
    assert.equal(cred.text.includes('SENTINEL_YUQUE_TOKEN_T5'), false)
    const state2 = await host.request('GET', '/content-api/state')
    assert.equal(state2.json.data.credentials.yuque.configured, true)
    assert.equal(state2.json.data.credentials.yuque.source, 'file')
    assert.equal(state2.text.includes('SENTINEL_YUQUE_TOKEN_T5'), false)
    assert.equal(host.services.db.get('SELECT COUNT(*) AS n FROM events WHERE payload_json LIKE ?', '%SENTINEL_YUQUE_TOKEN_T5%').n, 0)

    // Backups: export -> list -> restore requires confirm:true; restore writes pre-restore + snapshot.restored; ETag changes.
    const exported = await api('POST', '/backup/export', {})
    assert.equal(exported.status, 200)
    assert.ok(exported.json.data.snapshotId)
    assert.ok(exported.json.data.bytes > 0)
    assert.ok(fs.existsSync(exported.json.data.path))
    const backups = await api('GET', '/backups')
    assert.equal(backups.status, 200)
    assert.ok(backups.json.data.backups.some((item) => item.id === exported.json.data.snapshotId))
    const noConfirm = await api('POST', '/backup/restore', { snapshotId: exported.json.data.snapshotId })
    assert.equal(noConfirm.status, 400)
    assert.equal(noConfirm.json.code, 'confirm_required')
    const restored = await api('POST', '/backup/restore', { snapshotId: exported.json.data.snapshotId, confirm: true })
    assert.equal(restored.status, 200)
    assert.ok(restored.json.revision >= exported.json.revision)
    assert.equal(restored.json.data.revision, restored.json.revision)
    assert.ok(host.services.snapshot.list().some((item) => item.reason === 'pre-restore'))
    assert.ok(host.services.db.query("SELECT action FROM events WHERE action = 'snapshot.restored'").length >= 1)

    // Artifacts file route: raw whitelisted file + 404 for missing.
    const artifactFile = path.join(host.services.dirs.artifactsDir, 't5-preview.html')
    fs.mkdirSync(path.dirname(artifactFile), { recursive: true })
    fs.writeFileSync(artifactFile, '<!doctype html><h1>T5 artifact</h1>')
    const artifact = host.services.artifacts.register({ articleId: article.id, channelId: 'site-vitepress', kind: 'site_preview', title: 'preview', path: 'artifacts/t5-preview.html', contentHash: 'hash1', meta: {} })
    const file = await host.request('GET', `/content-api/artifacts/${artifact.id}/file`)
    assert.equal(file.status, 200)
    assert.equal(file.text, '<!doctype html><h1>T5 artifact</h1>')
    assert.match(file.headers['content-type'], /text\/html/)
    assert.equal(file.headers['cache-control'], 'no-store')
    const missingArtifact = await api('GET', '/artifacts/does-not-exist/file')
    assert.equal(missingArtifact.status, 404)

    // Jobs: empty log for a fresh finished job, 404 for missing job, retry-prepare whitelist.
    const prepareJob = await prepareSitePreview(ctx, article.id).catch((error) => { throw error })
    assert.equal(prepareJob.job.status, 'succeeded')
    const log = await api('GET', `/jobs/${prepareJob.jobId}/log`)
    assert.equal(log.status, 200)
    assert.equal(typeof log.json.data.text, 'string')
    assert.ok(Object.hasOwn(log.json.data, 'nextOffset'))
    assert.equal((await api('GET', '/jobs/missing-job')).status, 404)
    const deployJob = host.services.jobs.createRecord({ type: 'site.deploy', articleId: article.id, payload: { demo: true } })
    host.services.jobs.markFailed(deployJob.id, Object.assign(new Error('boom'), { code: 'external_http', status: 502 }))
    const retryDeploy = await api('POST', `/jobs/${deployJob.id}/retry-prepare`, {})
    assert.equal(retryDeploy.status, 409)
    assert.equal(retryDeploy.json.code, 'not_retryable')
  } finally {
    await host.close()
  }
})

test('T5 routes: prepare gate 422 (site blocked, wechat baseline vs draft_push) and no artifacts/jobs on blocked prepare', async () => {
  const siteStub = makeStubSiteAdapter({ checks: [{ id: 'site.stub.block', severity: 'block', blocks: ['site'], message: '站点阻断' }] })
  const ctx = await createT5Host({ siteAdapter: siteStub })
  const { host, api } = ctx
  try {
    const { article, version } = await createArticleWithVersion(ctx, { title: '长标题测试：' + '字'.repeat(40), slug: 'long-title' })
    await api('POST', `/articles/${article.id}/status`, { to: 'drafting' })
    // Default wechat adapter (not stubbed here): 53-ish title blocks draft_push only, baseline export gate passes.
    const titleLen = Array.from('长标题测试：' + '字'.repeat(40)).length
    assert.ok(titleLen > 32)
    const preflight = await api('POST', `/articles/${article.id}/preflight`, { channelIds: ['wechat'] })
    assert.equal(preflight.status, 200)
    const wechatResult = preflight.json.data.results[0]
    assert.equal(wechatResult.channelId, 'wechat')
    assert.equal(wechatResult.gateStatus.export, true)
    assert.equal(wechatResult.gateStatus.manual, true)
    assert.equal(wechatResult.gateStatus.draft_push, false)
    const titleCheck = wechatResult.checks.find((check) => check.id === 'wechat.title.length')
    assert.ok(titleCheck && titleCheck.severity === 'block' && titleCheck.blocks.includes('draft_push'))
    assert.equal(titleCheck.detail.suggestedShortTitle.length, 32)

    const wechatPrepared = await api('POST', `/articles/${article.id}/prepare`, { channelId: 'wechat' })
    assert.equal(wechatPrepared.status, 200)
    const wechatJob = await host.services.queue.waitForJob(wechatPrepared.json.data.jobId, { timeoutMs: 5000 })
    assert.equal(wechatJob.status, 'succeeded')

    // Site stub blocks -> prepare 422 preflight_failed with checks and no artifact registration.
    const artifactsBefore = host.services.db.get('SELECT COUNT(*) AS n FROM artifacts').n
    const blocked = await api('POST', `/articles/${article.id}/prepare`, { channelId: 'site-vitepress' })
    assert.equal(blocked.status, 422)
    assert.equal(blocked.json.code, 'preflight_failed')
    assert.ok(Array.isArray(blocked.json.details.checks) && blocked.json.details.checks.some((check) => check.id === 'site.stub.block'))
    assert.equal(blocked.json.details.gate, 'site')
    assert.equal(siteStub.calls.prepare, 0, 'adapters.prepare must not be called on blocked gate')
    assert.equal(host.services.db.get('SELECT COUNT(*) AS n FROM artifacts').n, artifactsBefore)
    assert.equal(host.services.db.get("SELECT COUNT(*) AS n FROM jobs WHERE type = 'site.preview_build'").n, 0)

    // No version -> preflight 200 with meta.version.missing + prepare 422.
    const noVersion = await api('POST', '/articles', { title: '无版本', slug: 'no-version' })
    const preflightNoVersion = await api('POST', `/articles/${noVersion.json.data.id}/preflight`, { channelIds: ['site-vitepress'] })
    assert.equal(preflightNoVersion.status, 200)
    assert.equal(preflightNoVersion.json.data.versionId, null)
    const missingCheck = preflightNoVersion.json.data.results[0].checks.find((check) => check.id === 'meta.version.missing')
    assert.ok(missingCheck && missingCheck.severity === 'block')
    assert.equal(preflightNoVersion.json.data.results[0].gateStatus.site, false)
    const prepareNoVersion = await api('POST', `/articles/${noVersion.json.data.id}/prepare`, { channelId: 'site-vitepress' })
    assert.equal(prepareNoVersion.status, 422)
    assert.equal(prepareNoVersion.json.code, 'preflight_failed')

    // Blocked preflight event must also block ready transitions (checks flattened into event payload; review not bypassed).
    const blockedCtx = await createArticleWithVersion(ctx, { title: '预检阻断不放行', slug: 'preflight-blocked' })
    await api('POST', `/articles/${blockedCtx.article.id}/status`, { to: 'drafting' })
    siteStub.state.checks = [{ id: 'site.stub.block', severity: 'block', blocks: ['site'], message: '站点阻断' }]
    const blockedPreflight = await api('POST', `/articles/${blockedCtx.article.id}/preflight`, { advance: true })
    assert.equal(blockedPreflight.status, 200)
    assert.equal(host.services.articles.get(blockedCtx.article.id).status, 'drafting', 'blocked preflight must not advance')
    await api('POST', `/articles/${blockedCtx.article.id}/status`, { to: 'in_review' })
    const readyBlocked = await api('POST', `/articles/${blockedCtx.article.id}/status`, { to: 'ready' })
    assert.equal(readyBlocked.status, 409)
    assert.equal(readyBlocked.json.code, 'review_blocked')
    assert.ok(readyBlocked.json.details.findings.some((finding) => finding.id === 'site.stub.block'))
    const blockedPreflightEvent = JSON.parse(host.services.db.get("SELECT payload_json FROM events WHERE action = 'preflight.completed' AND entity_id = ? ORDER BY created_at DESC, rowid DESC LIMIT 1", blockedCtx.article.id).payload_json)
    assert.ok(blockedPreflightEvent.checks.some((check) => check.id === 'site.stub.block'))
    siteStub.state.checks = []
  } finally {
    await host.close()
  }
})
