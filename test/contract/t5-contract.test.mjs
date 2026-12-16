import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { createContentTools } from '../../src/host/tools.js'
import { createTestHost } from '../helpers/create-test-host.mjs'
import { createT5Host, createArticleWithVersion, makeReadyArticle, prepareSitePreview } from '../helpers/t5-fixtures.mjs'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')

function writeApi(host) {
  return (method, requestPath, body, extraHeaders = {}) => host.request(method, `/content-api${requestPath}`, body, {
    headers: { origin: host.url, 'x-pcw': '1', ...extraHeaders },
  })
}

test('T5 contract: createContentTools exposes the 18 contract tools with raw JSON schemas and no forbidden tools', () => {
  const tools = createContentTools({})
  const names = tools.map((tool) => tool.name).sort()
  assert.deepEqual(names, [
    'content_add_comment', 'content_create_article', 'content_create_idea', 'content_get_article',
    'content_get_job', 'content_get_job_log', 'content_get_version', 'content_import_topic_pool',
    'content_list_articles', 'content_list_channels', 'content_list_ideas', 'content_list_tasks',
    'content_preflight', 'content_prepare_channel', 'content_refresh_yuque', 'content_request_publish',
    'content_update_idea', 'content_update_task',
  ].sort())
  for (const tool of tools) {
    assert.match(tool.name, /^content_/)
    assert.equal(tool.parameters.type, 'object')
    assert.equal(typeof tool.output.render, 'function')
    assert.equal(typeof tool.execute, 'function')
  }
  for (const forbidden of ['content_confirm_gate', 'content_confirm_a', 'content_deploy', 'content_mark_published', 'content_set_credential', 'content_restore_backup', 'content_delete_article', 'content_wechat_draft']) {
    assert.equal(names.includes(forbidden), false)
  }
})

test('T5 contract: /state requires camelCase-only response, ETag and no snake_case keys', async () => {
  const host = await createTestHost()
  try {
    const api = writeApi(host)
    const state = await host.request('GET', '/content-api/state')
    assert.equal(state.status, 200)
    assert.equal(state.json.ok, true)
    assert.match(String(state.headers.etag), /^W\/"\d+"$/)
    assert.ok(state.json.data.channels.length >= 4)
    assert.ok(state.json.data.credentials.yuque)
    assert.ok(state.json.data.jobs)
    assert.ok(Array.isArray(state.json.data.backups))
    const bodyText = state.text
    assert.equal(bodyText.includes('adapter_id'), false)
    assert.equal(bodyText.includes('content_hash'), false)
    assert.equal(bodyText.includes('source_updated'), false)
    const notModified = await host.request('GET', '/content-api/state', undefined, { headers: { 'if-none-match': state.headers.etag } })
    assert.equal(notModified.status, 304)
    assert.equal(notModified.text, '')
    assert.equal(notModified.headers.etag, state.headers.etag)

    const create = await api('POST', '/ideas', { title: 'T5 契约选题', column: '技术' })
    assert.equal(create.status, 200)
    assert.equal(create.json.data.title, 'T5 契约选题')
    assert.match(String(create.headers.etag), /^W\/"\d+"$|^$/)
    assert.ok(create.json.revision >= 1)
    const after = await host.request('GET', '/state')
    assert.notEqual(after.headers.etag, state.headers.etag)

    const blocked = await host.request('POST', '/content-api/ideas', { title: 'no headers' })
    assert.equal(blocked.status, 403)
    assert.equal(blocked.json.ok, false)
    assert.ok(['bad_origin', 'trust_fence'].includes(blocked.json.code))
  } finally {
    await host.close()
  }
})

test('T5 contract: wechat credential route/entry is absent and credentials whitelist only accepts yuque.token', async () => {
  const host = await createTestHost()
  try {
    const api = writeApi(host)
    for (const [method, route] of [
      ['GET', '/channels/wechat/credentials'],
      ['POST', '/channels/wechat/credentials'],
      ['GET', '/wechat/token'],
      ['POST', '/wechat/draft'],
      ['GET', '/wechat/assets'],
      ['POST', '/wechat/publish'],
      ['GET', '/schedules'],
    ]) {
      const res = await api(method, route, method === 'POST' ? {} : undefined)
      assert.equal(res.status, 404, `${method} ${route}`)
      assert.equal(res.json.code, 'not_found')
    }
    const rejected = await api('POST', '/credentials', { key: 'wechat.appSecret', value: 'SENTINEL_WECHAT_CRED' })
    assert.equal(rejected.status, 400)
    assert.equal(rejected.json.code, 'unknown_credential_key')
    assert.equal(rejected.text.includes('SENTINEL_WECHAT_CRED'), false)
    assert.equal((await host.request('GET', '/content-api/channels')).status, 404)
    assert.ok([404, 405].includes((await host.request('GET', '/content-api/credentials')).status))
  } finally {
    await host.close()
  }
})

test('T5 contract: no wechat API client files under src', () => {
  const files = []
  const walk = (dir) => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name)
      if (entry.isDirectory()) walk(full)
      else files.push(full)
    }
  }
  walk(path.join(ROOT, 'src'))
  for (const file of files) {
    const text = fs.readFileSync(file, 'utf8')
    assert.equal(/api\.weixin\.qq\.com\/cgi-bin|cgi-bin\/token|cgi-bin\/draft|cgi-bin\/freepublish|draft\/add/i.test(text), false, `wechat API client code in ${file}`)
  }
  assert.equal(files.some((file) => /wechat[\\/].*api/i.test(file)), false)
})

test('T5 contract: content_request_publish never exposes token and only creates a pending publication', async () => {
  const ctx = await createT5Host()
  const { host, api } = ctx
  try {
    const { article } = await createArticleWithVersion(ctx, { title: '工具发布契约文章', slug: 'tool-publish-contract' })
    await prepareSitePreview(ctx, article.id)
    const tool = host.workbench.tools.find((item) => item.name === 'content_request_publish')
    const result = await tool.execute({ articleId: article.id, channelId: 'site-vitepress' })
    assert.equal(result.ok, true)
    assert.ok(result.publicationId)
    assert.equal(result.nextStep, '请在工作台结果页确认 Gate A')
    for (const forbiddenKey of ['token', 'gateA', 'confirmToken', 'gateAToken']) {
      assert.equal(Object.hasOwn(result, forbiddenKey), false, `result must not expose ${forbiddenKey}`)
    }
    assert.equal(/token/i.test(JSON.stringify(result)), false, 'result JSON must not contain token material')
    const publication = host.services.db.get('SELECT * FROM publications WHERE id = ?', result.publicationId)
    assert.equal(publication.status, 'pending')
    assert.equal(host.services.db.get('SELECT COUNT(*) AS n FROM confirm_tokens WHERE publication_id = ?', result.publicationId).n, 0)
    const ev = host.services.db.get("SELECT actor_json, payload_json FROM events WHERE action = 'tool.invoked' AND entity_id = 'content_request_publish' ORDER BY rowid DESC LIMIT 1")
    assert.deepEqual(JSON.parse(ev.actor_json), { type: 'agent', id: 'content_request_publish' })
    assert.equal(JSON.parse(ev.payload_json).ok, true)
  } finally {
    await host.close()
  }
})

function assertNoSnakeKeysContract(value, pathText = '$') {
  if (Array.isArray(value)) { value.forEach((item, idx) => assertNoSnakeKeysContract(item, `${pathText}[${idx}]`)); return }
  if (value && typeof value === 'object') {
    for (const [key, child] of Object.entries(value)) {
      if (key === 'draft_push') continue
      assert.equal(/_/.test(key), false, `snake_case response key at ${pathText}.${key}`)
      assertNoSnakeKeysContract(child, `${pathText}.${key}`)
    }
  }
}

test('T5 contract: non-empty /state and article/publication detail responses are camelCase-only (OBS-05)', async () => {
  const ctx = await createT5Host()
  const { host, api } = ctx
  try {
    const { article } = await makeReadyArticle(ctx, { title: 'camelCase 契约文章', slug: 'camelcase-contract' })
    await prepareSitePreview(ctx, article.id)
    const requested = await api('POST', '/publications/request', { articleId: article.id, channelId: 'site-vitepress' })
    assert.equal(requested.status, 200)
    const state = await host.request('GET', '/content-api/state')
    assert.equal(state.status, 200)
    assert.ok(state.json.data.articles.length >= 1)
    assert.ok(state.json.data.articles[0].currentVersion && state.json.data.articles[0].currentVersion.contentHash)
    assert.ok(state.json.data.articles[0].publications.length >= 1)
    assert.ok(state.json.data.jobs.recent.length >= 1)
    assertNoSnakeKeysContract(state.json)
    assertNoSnakeKeysContract(requested.json)
    for (const snakeKey of ['content_hash', 'source_updated', 'adapter_id', 'channel_title_overrides', 'gate_a_confirm_by', 'current_version_id', 'published_at']) {
      assert.equal(state.text.includes(snakeKey), false, `non-empty /state leaked ${snakeKey}`)
    }
    const detail = await api('GET', `/articles/${article.id}`)
    assert.equal(detail.status, 200)
    assertNoSnakeKeysContract(detail.json)
    assert.equal(detail.text.includes('content_hash'), false)
    const publication = await api('GET', `/publications/${requested.json.data.publication.id}`)
    assert.equal(publication.status, 200)
    assertNoSnakeKeysContract(publication.json)
  } finally {
    await host.close()
  }
})
