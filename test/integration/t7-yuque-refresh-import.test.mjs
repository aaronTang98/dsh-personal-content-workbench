import test from 'node:test'
import assert from 'node:assert/strict'
import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { createT5Host } from '../helpers/t5-fixtures.mjs'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
const FIXTURES = path.join(ROOT, 'test', 'fixtures', 'yuque')
const DOC_V1 = JSON.parse(fs.readFileSync(path.join(FIXTURES, 'doc-v1.json'), 'utf8'))
const DOC_V2 = JSON.parse(fs.readFileSync(path.join(FIXTURES, 'doc-v2.json'), 'utf8'))
const DOC_EMPTY = JSON.parse(fs.readFileSync(path.join(FIXTURES, 'doc-empty-body.json'), 'utf8'))
const SENTINEL = 'SENTINEL_T7_REFRESH_TOKEN_002'
const REAL_BLOG = process.env.PCW_REAL_BLOG_REPO ?? '/Users/tanglei/github-blog-workspace/vitepress-blog'
const SMALL_PNG = fs.readFileSync(path.join(ROOT, 'test', 'fixtures', 'wechat', 'images', 'small.png'))

function sha(file) {
  return crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex')
}

function fakeResponse(status, body, headers = {}) {
  const text = typeof body === 'string' ? body : JSON.stringify(body)
  return new Response(text, { status, headers: { 'content-type': 'application/json', ...headers } })
}

test('T7 refresh integration (mock fetch): changed/unchanged/stale+revise/rollback/error matrix through route+tool; GET only; sentinel redacted', async () => {
  let mode = 'doc'
  let currentDoc = DOC_V1
  const fetchCalls = []
  const fetchImpl = async (url, init) => {
    fetchCalls.push({ url, method: init?.method, headers: init?.headers })
    if (String(url).includes('cdn.nlark.com')) return new Response(SMALL_PNG, { status: 200, headers: { 'content-type': 'image/png' } })
    if (mode === '401') return fakeResponse(401, { code: 401 })
    if (mode === '403') return fakeResponse(403, { code: 403 })
    if (mode === '404') return fakeResponse(404, { code: 404 })
    if (mode === '429') return fakeResponse(429, { code: 429 }, { 'retry-after': '3' })
    if (mode === '503') return fakeResponse(503, { code: 503 })
    if (mode === 'non-json') return fakeResponse(200, 'not-json-body')
    if (mode === 'empty') return fakeResponse(200, '')
    if (mode === 'empty-body') return fakeResponse(200, DOC_EMPTY)
    if (mode === 'timeout') return new Promise(() => {})
    return fakeResponse(200, currentDoc)
  }
  const ctx = await createT5Host({ fetch: fetchImpl, useRealYuqueSource: true, config: { yuque: { baseUrl: 'https://yuque.mock', repo: 'baitangcoffee/blog', timeoutMs: 30 } } })
  const { host, api } = ctx
  try {
    const cred = await api('POST', '/credentials', { key: 'yuque.token', value: SENTINEL })
    assert.equal(cred.status, 200)
    assert.equal(cred.text.includes(SENTINEL), false)
    const created = await api('POST', '/articles', { title: 'T7 Mock 刷新文章', slug: 't7-mock', yuqueDocId: '295429587', yuqueUrl: 'https://www.yuque.com/baitangcoffee/blog/orca-vs-multica' })
    assert.equal(created.status, 200)
    const articleId = created.json.data.id

    // v1 changed
    const r1 = await api('POST', `/articles/${articleId}/yuque/refresh`, {})
    assert.equal(r1.status, 200)
    assert.equal(r1.json.data.changed, true)
    assert.equal(r1.json.data.rollback, false)
    assert.equal(r1.json.data.version.versionNo, 1)
    assert.equal(r1.json.data.version.source, 'yuque')
    assert.equal(r1.json.data.article.currentVersionId, r1.json.data.version.id)
    const v1 = r1.json.data.version
    const eventVersion1 = JSON.parse(host.services.db.get("SELECT payload_json FROM events WHERE action = 'version.created' AND entity_id = ? ORDER BY rowid DESC LIMIT 1", v1.id).payload_json)
    assert.equal(eventVersion1.versionId, v1.id)
    assert.equal(eventVersion1.contentHash, v1.contentHash)
    const eventRefreshed1 = JSON.parse(host.services.db.get("SELECT payload_json FROM events WHERE action = 'article.yuque_refreshed' AND entity_id = ? ORDER BY rowid DESC LIMIT 1", articleId).payload_json)
    assert.equal(eventRefreshed1.versionId, v1.id)
    assert.equal(eventRefreshed1.contentHash, v1.contentHash)
    assert.equal(eventRefreshed1.changed, true)

    // unchanged (same canonical hash; updated_at differs) -> no new version
    ctx.setNow(ctx.getNow() + 1000)
    currentDoc = { ...DOC_V1, data: { ...DOC_V1.data, updated_at: '2026-12-16T10:00:00.000Z' } }
    const rSame = await api('POST', `/articles/${articleId}/yuque/refresh`, {})
    assert.equal(rSame.status, 200)
    assert.equal(rSame.json.data.changed, false)
    assert.equal(rSame.json.data.version, null)
    assert.equal(rSame.json.data.rollback, false)
    assert.equal(host.services.versions.list(articleId).length, 1)
    const eventSame = JSON.parse(host.services.db.get("SELECT payload_json FROM events WHERE action = 'article.yuque_refreshed' AND entity_id = ? ORDER BY rowid DESC LIMIT 1", articleId).payload_json)
    assert.equal(eventSame.changed, false)
    assert.equal(eventSame.versionId, v1.id)
    assert.equal(eventSame.contentHash, v1.contentHash)

    // manual_done publication then v2 refresh -> stale + revise + needs_revision
    const marked = await api('POST', '/publications/mark-published', { articleId, channelId: 'wechat', url: 'https://mp.weixin.qq.com/s/t7-mock' })
    assert.equal(marked.status, 200)
    assert.equal(marked.json.data.publication.status, 'manual_done')
    assert.equal(host.services.articles.get(articleId).status, 'published')
    currentDoc = DOC_V2
    const r2 = await api('POST', `/articles/${articleId}/yuque/refresh`, {})
    assert.equal(r2.status, 200)
    assert.equal(r2.json.data.changed, true)
    assert.equal(r2.json.data.version.versionNo, 2)
    assert.equal(r2.json.data.staleCount, 1)
    assert.equal(r2.json.data.stalePublicationIds.length, 1)
    assert.ok(r2.json.data.reviseTaskId)
    assert.equal(r2.json.data.articleStatus, 'needs_revision')
    assert.equal(host.services.articles.get(articleId).status, 'needs_revision')
    const v2 = r2.json.data.version
    assert.equal(JSON.parse(host.services.db.get("SELECT payload_json FROM events WHERE action = 'version.created' AND entity_id = ? ORDER BY rowid DESC LIMIT 1", v2.id).payload_json).versionId, v2.id)
    assert.equal(host.services.db.query("SELECT * FROM events WHERE action = 'publication.stale'").length >= 1, true)
    assert.equal(host.services.db.query("SELECT * FROM events WHERE action = 'revise.created'").length >= 1, true)

    // rollback to historical v1 body -> rollback detected, no new version, current remains v2
    ctx.setNow(ctx.getNow() + 1000)
    currentDoc = DOC_V1
    const rRollback = await api('POST', `/articles/${articleId}/yuque/refresh`, {})
    assert.equal(rRollback.status, 200)
    assert.equal(rRollback.json.data.changed, false)
    assert.equal(rRollback.json.data.rollback, true)
    assert.equal(rRollback.json.data.version, null)
    assert.equal(rRollback.json.data.staleCount, 0)
    assert.equal(host.services.articles.get(articleId).currentVersionId, v2.id)
    assert.equal(host.services.versions.list(articleId).length, 2)
    const rollbackEvent = JSON.parse(host.services.db.get("SELECT payload_json FROM events WHERE action = 'version.rollback_detected' ORDER BY rowid DESC LIMIT 1").payload_json)
    assert.equal(rollbackEvent.matched_version_id, v1.id)

    // error matrix: existing version/current preserved; events failed; no token leakage
    for (const [nextMode, expectedStatus, expectedCode] of [
      ['401', 502, 'external_auth'], ['403', 502, 'external_auth'], ['404', 404, 'not_found'],
      ['429', 429, 'busy'], ['503', 502, 'external_http'], ['non-json', 502, 'external_http'],
      ['empty', 502, 'external_http'], ['empty-body', 422, 'unsupported_document'],
    ]) {
      mode = nextMode
      const failed = await api('POST', `/articles/${articleId}/yuque/refresh`, {})
      assert.equal(failed.status, expectedStatus, nextMode)
      assert.equal(failed.json.code, expectedCode, nextMode)
      assert.equal(failed.text.includes(SENTINEL), false, nextMode)
      assert.equal(host.services.articles.get(articleId).currentVersionId, v2.id, nextMode)
      assert.equal(host.services.versions.list(articleId).length, 2, nextMode)
      const failedEvent = JSON.parse(host.services.db.get("SELECT payload_json FROM events WHERE action = 'article.yuque_refresh_failed' AND entity_id = ? ORDER BY rowid DESC LIMIT 1", articleId).payload_json)
      assert.equal(failedEvent.code, expectedCode, nextMode)
      assert.equal(JSON.stringify(failedEvent).includes(SENTINEL), false, nextMode)
    }
    mode = 'timeout'
    const timedOut = await api('POST', `/articles/${articleId}/yuque/refresh`, {})
    assert.equal(timedOut.status, 504)
    assert.equal(timedOut.json.code, 'external_timeout')
    assert.equal(timedOut.text.includes(SENTINEL), false)
    assert.equal(host.services.articles.get(articleId).currentVersionId, v2.id)

    // no POST/PUT to Yuque anywhere; only GET
    const yuqueCalls = fetchCalls.filter((call) => call.url.startsWith('https://yuque.mock/'))
    const imageCalls = fetchCalls.filter((call) => call.url.includes('cdn.nlark.com'))
    assert.ok(yuqueCalls.length > 0)
    assert.ok(imageCalls.length >= 1, 'mark-published manual gate resolves image asset through fetch')
    assert.equal(fetchCalls.every((call) => call.method === 'GET'), true)
    assert.equal(yuqueCalls.every((call) => call.url.startsWith('https://yuque.mock/api/v2/repos/baitangcoffee/blog/docs/295429587')), true)
    assert.equal(yuqueCalls.every((call) => call.headers['X-Auth-Token'] === SENTINEL), true)
    assert.equal(imageCalls.every((call) => call.headers['X-Auth-Token'] === undefined), true, 'yuque token must not leak to image fetch')

    // sentinel never in state/events/DB file
    mode = 'doc'
    currentDoc = { ...DOC_V2, data: { ...DOC_V2.data, body: DOC_V2.data.body.replace('第二版正文', '第三版正文（工具刷新）') } }
    const tool = host.workbench.tools.find((item) => item.name === 'content_refresh_yuque')
    const toolResult = await tool.execute({ articleId })
    assert.equal(toolResult.ok, true)
    assert.equal(toolResult.changed, true)
    assert.equal(toolResult.version.versionNo, 3)
    assert.equal(host.services.db.query("SELECT * FROM events WHERE action = 'tool.invoked' AND entity_id = 'content_refresh_yuque'").length >= 1, true)
    const state = await host.request('GET', '/content-api/state')
    assert.equal(state.text.includes(SENTINEL), false)
    const eventsDump = JSON.stringify(host.services.db.query('SELECT * FROM events'))
    assert.equal(eventsDump.includes(SENTINEL), false)
    for (const suffix of ['', '-wal', '-shm']) {
      const file = `${host.services.dbPath}${suffix}`
      if (fs.existsSync(file)) assert.equal(fs.readFileSync(file).includes(SENTINEL), false, `sentinel in ${file}`)
    }
  } finally {
    await host.close()
  }
})

test('T7 importer real vitepress-blog read-only: topic-pool 11/0 + repeat 0/11 (edits kept), legacy 8/8 metadata no versions, bad paths 4xx no write, no blog file changes', async () => {
  if (!fs.existsSync(path.join(REAL_BLOG, 'docs', 'topic-pool.md'))) {
    throw new Error(`real vitepress-blog fixture missing: ${REAL_BLOG}`)
  }
  const topicPath = path.join(REAL_BLOG, 'docs', 'topic-pool.md')
  const aiDir = path.join(REAL_BLOG, 'ai')
  const aiFiles = fs.readdirSync(aiDir).filter((name) => name.endsWith('.md')).sort().map((name) => path.join(aiDir, name))
  const before = { topic: { hash: sha(topicPath), mtime: fs.statSync(topicPath).mtimeMs }, ai: Object.fromEntries(aiFiles.map((file) => [file, { hash: sha(file), mtime: fs.statSync(file).mtimeMs }])) }

  // Host A: topic-pool import (real file), edit + repeat, legacy after.
  const ctxA = await createT5Host({ config: { blogRepoDir: REAL_BLOG, siteBaseUrl: 'https://aaronTang98.github.io' } })
  try {
    const { host, api } = ctxA
    const first = await api('POST', '/ideas/import', {})
    assert.equal(first.status, 200)
    assert.equal(first.json.data.imported, 11)
    assert.deepEqual(first.json.data.skipped, [])
    assert.equal(first.json.data.createdArticleIds.length, 3)
    const ideas = host.services.ideas.list()
    assert.equal(ideas.length, 11)
    const idea1 = ideas.find((idea) => idea.title.startsWith('Harness 的第六层'))
    assert.equal(idea1.column, 'Agent 工程')
    assert.equal(idea1.status, 'idea')
    assert.ok(idea1.sourceRefs)
    assert.ok(idea1.visualNote)
    assert.ok(idea1.angle)
    const idea9 = ideas.find((idea) => idea.title.startsWith('一个人指挥一群 Agent'))
    assert.equal(idea9.status, 'published')
    const article9 = host.services.articles.list().find((article) => article.yuqueDocId === '295429587')
    assert.ok(article9)
    assert.equal(article9.status, 'published')
    assert.equal(article9.canonicalUrl, 'https://aaronTang98.github.io/ai/2026-12-16-orca-vs-multica.html')
    assert.ok(article9.externalLinks.length >= 1)
    assert.equal(host.services.versions.list(article9.id).length, 0)

    // edit idea1 then duplicate import -> no overwrite, all skipped already_exists
    const edited = await api('POST', `/ideas/${idea1.id}`, { angle: '用户编辑后的角度' })
    assert.equal(edited.status, 200)
    const second = await api('POST', '/ideas/import', {})
    assert.equal(second.status, 200)
    assert.equal(second.json.data.imported, 0)
    assert.equal(second.json.data.skipped.length, 11)
    assert.equal(second.json.data.skipped.every((item) => item.reason === 'already_exists'), true)
    assert.equal(host.services.ideas.get(idea1.id).angle, '用户编辑后的角度')

    // legacy after topic-pool: imports remaining ai metadata; no versions; no duplicate doc ids
    const legacyAfter = await api('POST', '/articles/import-legacy', {})
    assert.equal(legacyAfter.status, 200)
    assert.equal(legacyAfter.json.data.imported + legacyAfter.json.data.skipped.length, 8)
    assert.equal(legacyAfter.json.data.articleIds.length, legacyAfter.json.data.imported)
    assert.equal(legacyAfter.json.data.skipped.every((item) => item.reason === 'already_exists'), true)
    for (const docId of ['294405402', '295170330', '295429587']) {
      assert.equal(host.services.db.get('SELECT COUNT(*) AS n FROM articles WHERE yuque_doc_id = ?', docId).n, 1, `duplicate article for doc ${docId}`)
    }
    const legacyAgain = await api('POST', '/articles/import-legacy', {})
    assert.equal(legacyAgain.status, 200)
    assert.equal(legacyAgain.json.data.imported, 0)
    assert.equal(legacyAgain.json.data.skipped.length, 8)
    for (const article of host.services.articles.list()) {
      assert.equal(host.services.versions.list(article.id).length, 0, 'legacy/topic import must not create versions')
    }

    // tool content_import_topic_pool is wired and idempotent (already imported -> skipped 11, no overwrite)
    const tool = host.workbench.tools.find((item) => item.name === 'content_import_topic_pool')
    const toolRes = await tool.execute({})
    assert.equal(toolRes.ok, true)
    assert.equal(toolRes.imported, 0)
    assert.equal(toolRes.skipped.length, 11)
    assert.equal(host.services.ideas.get(idea1.id).angle, '用户编辑后的角度')
  } finally {
    await ctxA.host.close()
  }

  // Host B: legacy standalone first -> 8/8 metadata, slug/doc/canonical/date, no versions.
  const ctxB = await createT5Host({ config: { blogRepoDir: REAL_BLOG, siteBaseUrl: 'https://aaronTang98.github.io' } })
  try {
    const { host, api } = ctxB
    const legacy = await api('POST', '/articles/import-legacy', {})
    assert.equal(legacy.status, 200)
    assert.equal(legacy.json.data.imported, 8)
    assert.deepEqual(legacy.json.data.skipped, [])
    assert.equal(legacy.json.data.articleIds.length, 8)
    const articles = host.services.articles.list()
    assert.equal(articles.length, 8)
    const required = [
      ['294405402', 'agent-tool-contract', '2026-12-06-agent-tool-contract.html'],
      ['295170330', 'memory-checkpoint', '2026-12-13-memory-checkpoint.html'],
      ['295429587', 'orca-vs-multica', '2026-12-16-orca-vs-multica.html'],
    ]
    for (const [docId, slug, suffix] of required) {
      const article = articles.find((item) => item.yuqueDocId === docId)
      assert.ok(article, `missing legacy doc ${docId}`)
      assert.equal(article.slug, slug)
      assert.equal(article.status, 'published')
      assert.equal(article.canonicalUrl, `https://aaronTang98.github.io/ai/${suffix}`)
      assert.equal(host.services.versions.list(article.id).length, 0)
    }
    assert.equal(host.services.db.get('SELECT COUNT(*) AS n FROM article_versions').n, 0)
    const again = await api('POST', '/articles/import-legacy', {})
    assert.equal(again.status, 200)
    assert.equal(again.json.data.imported, 0)
    assert.equal(again.json.data.skipped.length, 8)
    assert.equal(again.json.data.skipped.every((item) => item.reason === 'already_exists'), true)
  } finally {
    await ctxB.host.close()
  }

  // Host C: bad path/empty/escape 4xx no writes (temp fixture blog).
  const ctxC = await createT5Host()
  try {
    const { host, api, env, blogRepoDir } = ctxC
    fs.writeFileSync(path.join(env.root, 'outside.md'), '| # | 选题 | 状态 |\n|---|---|---|\n| 1 | 越界 | idea |\n')
    fs.writeFileSync(path.join(blogRepoDir, 'docs', 'empty.md'), '\n\n')
    for (const [route, body, allowed] of [
      ['/ideas/import', { path: '../outside.md' }, [400]],
      ['/ideas/import', { path: path.join(env.root, 'outside.md') }, [400]],
      ['/ideas/import', { path: 'docs/empty.md' }, [400]],
      ['/ideas/import', { path: 'docs/missing.md' }, [404]],
      ['/articles/import-legacy', { path: '../outside.md' }, [400]],
      ['/articles/import-legacy', { path: '/etc/passwd' }, [400]],
      ['/articles/import-legacy', { path: 'ai/missing-dir' }, [404]],
    ]) {
      const res = await api('POST', route, body)
      assert.ok(allowed.includes(res.status), `${route} ${JSON.stringify(body)} -> ${res.status} ${res.text}`)
    }
    assert.equal(host.services.ideas.list().length, 0)
    assert.equal(host.services.articles.list().length, 0)
  } finally {
    await ctxC.host.close()
  }

  // read-only assertion: real blog files byte/mtime identical
  assert.equal(sha(topicPath), before.topic.hash)
  assert.equal(fs.statSync(topicPath).mtimeMs, before.topic.mtime)
  for (const file of aiFiles) {
    assert.equal(sha(file), before.ai[file].hash)
    assert.equal(fs.statSync(file).mtimeMs, before.ai[file].mtime)
  }
})
