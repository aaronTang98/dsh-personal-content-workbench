import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { createYuqueSource, resolveYuqueDocTarget, extractYuqueSlugFromUrl, YUQUE_USER_AGENT } from '../../src/host/sources/yuque.js'
import { createSecretsRegistry } from '../../src/host/domain/redact.js'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
const FIXTURES = path.join(ROOT, 'test', 'fixtures', 'yuque')
const DOC_V1 = JSON.parse(fs.readFileSync(path.join(FIXTURES, 'doc-v1.json'), 'utf8'))
const DOC_TOP = JSON.parse(fs.readFileSync(path.join(FIXTURES, 'doc-default-top-level.json'), 'utf8'))
const DOC_EMPTY = JSON.parse(fs.readFileSync(path.join(FIXTURES, 'doc-empty-body.json'), 'utf8'))
const SENTINEL = 'SENTINEL_T7_YUQUE_TOKEN_001'

function response(status, text, headers = {}) {
  return new Response(text, { status, headers: { 'content-type': 'application/json', ...headers } })
}

test('T7 source: GET-only request shape/headers, 200 field+gate meta parse, doc target resolution, top-level JSON fallback', async () => {
  const registry = createSecretsRegistry()
  const calls = []
  const credentials = { get(key) { calls.push({ key }); return SENTINEL } }
  const fetchCalls = []
  const source = createYuqueSource({
    config: { yuque: { baseUrl: 'https://www.yuque.com', repo: 'baitangcoffee/blog', timeoutMs: 1000 } },
    credentials,
    secretsRegistry: registry,
    fetchImpl: async (url, init) => {
      fetchCalls.push({ url, init })
      return response(200, JSON.stringify(DOC_V1))
    },
  })
  const doc = await source.fetchDocument({ article: { id: 'a1', yuqueDocId: '295429587', yuqueUrl: 'https://www.yuque.com/baitangcoffee/blog/orca-vs-multica' } })
  assert.equal(calls[0].key, 'yuque.token')
  assert.equal(fetchCalls.length, 1)
  assert.equal(fetchCalls[0].url, 'https://www.yuque.com/api/v2/repos/baitangcoffee/blog/docs/295429587')
  assert.equal(fetchCalls[0].init.method, 'GET')
  assert.equal(fetchCalls[0].init.headers['X-Auth-Token'], SENTINEL)
  assert.equal(fetchCalls[0].init.headers.Accept, 'application/json')
  assert.equal(fetchCalls[0].init.headers['User-Agent'], YUQUE_USER_AGENT)
  assert.equal(doc.id, 295429587)
  assert.equal(doc.slug, 'orca-vs-multica')
  assert.equal(doc.title, 'T7 语雀 Mock 文档')
  assert.equal(doc.updated_at, '2026-12-16T08:00:00.000Z')
  assert.equal(doc.word_count, 42)
  assert.equal(doc.url, 'https://www.yuque.com/baitangcoffee/blog/orca-vs-multica')
  assert.equal(doc.namespace, 'baitangcoffee/blog')
  assert.equal(doc.meta.blog, true)
  assert.equal(doc.meta.status, 'ready')
  assert.equal(doc.meta.topic, 'Agent 工程')
  assert.equal(doc.meta.slug, 'orca-vs-multica')
  assert.equal(registry.list().includes(SENTINEL), true, 'token registered for redaction')

  // fallback target from yuqueUrl slug; top-level JSON without data wrapper; only GET
  const topCalls = []
  const source2 = createYuqueSource({
    config: { yuque: { baseUrl: 'https://yuque.mock/', repo: '/baitangcoffee/blog/', timeoutMs: 100 } },
    credentials: { get: async () => SENTINEL },
    secretsRegistry: registry,
    fetchImpl: async (url, init) => { topCalls.push({ url, init }); return response(200, JSON.stringify(DOC_TOP)) },
  })
  const doc2 = await source2.fetchDocument({ article: { id: 'a2', yuqueUrl: 'https://www.yuque.com/baitangcoffee/blog/top-level' } })
  assert.equal(topCalls[0].url, 'https://yuque.mock/api/v2/repos/baitangcoffee/blog/docs/top-level')
  assert.equal(topCalls[0].init.method, 'GET')
  assert.equal(doc2.slug, 'top-level')
  assert.equal(doc2.meta.blog, true)
  assert.equal(doc2.meta.status, 'draft')
  assert.equal(resolveYuqueDocTarget({ yuqueDocId: '123', yuqueUrl: 'https://x/y' }), '123')
  assert.equal(extractYuqueSlugFromUrl('https://www.yuque.com/baitangcoffee/blog/orca-vs-multica'), 'orca-vs-multica')
  assert.equal(resolveYuqueDocTarget({ slug: 'local-slug' }), 'local-slug')
  assert.equal(fetchCalls.every((call) => call.init.method === 'GET'), true)
})

test('T7 source: 401/403/404/429/5xx/non-JSON/empty/empty-body/timeout error mapping; no token in errors; only GET', async () => {
  const registry = createSecretsRegistry()
  const source = createYuqueSource({
    config: { yuque: { baseUrl: 'https://yuque.mock', repo: 'baitangcoffee/blog', timeoutMs: 25 } },
    credentials: { get: async () => SENTINEL },
    secretsRegistry: registry,
    fetchImpl: async () => response(200, JSON.stringify(DOC_V1)),
  })
  const make = (fetchImpl) => createYuqueSource({ config: { yuque: { baseUrl: 'https://yuque.mock', repo: 'baitangcoffee/blog', timeoutMs: 25 } }, credentials: { get: async () => SENTINEL }, secretsRegistry: registry, fetchImpl })
  const expectError = async (impl, code, status) => {
    await assert.rejects(
      () => impl.fetchDocument({ article: { id: 'a', yuqueDocId: '1' } }),
      (error) => {
        assert.equal(error.code, code)
        assert.equal(error.status, status)
        assert.equal(String(error.message).includes(SENTINEL), false)
        return true
      },
    )
  }
  await expectError(make(async () => response(401, JSON.stringify({ code: 401 }))), 'external_auth', 502)
  await expectError(make(async () => response(403, '{}')), 'external_auth', 502)
  await expectError(make(async () => response(404, '{}')), 'not_found', 404)
  await expectError(make(async () => response(429, '{}', { 'retry-after': '7' })), 'busy', 429)
  await expectError(make(async () => response(500, '{}')), 'external_http', 502)
  await expectError(make(async () => response(503, '{}')), 'external_http', 502)
  await expectError(make(async () => response(200, 'not-json')), 'external_http', 502)
  await expectError(make(async () => response(200, '   ')), 'external_http', 502)
  await expectError(make(async () => response(200, JSON.stringify(DOC_EMPTY))), 'unsupported_document', 422)
  await expectError(make(async () => { throw new Error(`network boom ${SENTINEL}`) }), 'external_http', 502)
  let timeoutCode = null
  await assert.rejects(() => make(async () => new Promise(() => {})).fetchDocument({ article: { id: 'a', yuqueDocId: '1' } }), (error) => { timeoutCode = error.code; return error.code === 'external_timeout' && error.status === 504 })
  assert.equal(timeoutCode, 'external_timeout')
  assert.equal(source.timeoutMs, 25)
  // only GET across all tried implementations
  let methods = []
  const spySource = make(async (url, init) => { methods.push(init.method); return response(200, JSON.stringify(DOC_V1)) })
  await spySource.fetchDocument({ article: { id: 'a', yuqueDocId: '1' } })
  assert.deepEqual(methods, ['GET'])
})

test('T7 source token resolution order: credential store -> legacy file -> credential_missing; legacy untouched; sentinel registered', async () => {
  const dir = fs.mkdtempSync(path.join('/tmp', 'pcw-t7-source-'))
  const legacyFile = path.join(dir, 'yuque-token')
  const legacyToken = 'SENTINEL_T7_LEGACY_TOKEN'
  try {
    fs.writeFileSync(legacyFile, `${legacyToken}\n`, { mode: 0o600 })
    const registry = createSecretsRegistry()
    const calls = []
    const seenHeaders = []
    const fetchImpl = async (url, init) => { seenHeaders.push(init.headers['X-Auth-Token']); return response(200, JSON.stringify(DOC_V1)) }
    // store missing -> legacy file fallback
    const sourceLegacy = createYuqueSource({
      config: { yuque: { baseUrl: 'https://yuque.mock', repo: 'baitangcoffee/blog', legacyTokenFile: legacyFile, timeoutMs: 100 } },
      credentials: { get: async (key) => { calls.push(key); return undefined } },
      secretsRegistry: registry,
      fetchImpl,
    })
    await sourceLegacy.fetchDocument({ article: { id: 'a', yuqueDocId: '1' } })
    assert.deepEqual(calls, ['yuque.token'])
    assert.equal(seenHeaders[0], legacyToken)
    assert.equal(registry.list().includes(legacyToken), true)
    assert.equal(fs.readFileSync(legacyFile, 'utf8'), `${legacyToken}\n`, 'legacy token file must stay read-only/unchanged')
    // store configured wins over legacy file
    const storeToken = 'SENTINEL_T7_STORE_TOKEN'
    const sourceStore = createYuqueSource({
      config: { yuque: { baseUrl: 'https://yuque.mock', repo: 'baitangcoffee/blog', legacyTokenFile: legacyFile, timeoutMs: 100 } },
      credentials: { get: async (key) => (calls.push(key), storeToken) },
      secretsRegistry: registry,
      fetchImpl,
    })
    await sourceStore.fetchDocument({ article: { id: 'a', yuqueDocId: '1' } })
    assert.equal(seenHeaders[1], storeToken)
    assert.equal(registry.list().includes(storeToken), true)
    // both missing -> credential_missing, no network call
    let fetchCount = 0
    const sourceMissing = createYuqueSource({
      config: { yuque: { baseUrl: 'https://yuque.mock', repo: 'baitangcoffee/blog', legacyTokenFile: path.join(dir, 'missing-token'), timeoutMs: 100 } },
      credentials: { get: async () => undefined },
      secretsRegistry: registry,
      fetchImpl: async () => { fetchCount += 1; return response(200, JSON.stringify(DOC_V1)) },
    })
    await assert.rejects(() => sourceMissing.fetchDocument({ article: { id: 'a', yuqueDocId: '1' } }), (error) => error.code === 'credential_missing' && error.status === 409)
    assert.equal(fetchCount, 0)
    assert.equal(JSON.stringify(registry.list()).includes('SENTINEL_T7_YUQUE_TOKEN_001'), false)
  } finally {
    fs.rmSync(dir, { recursive: true, force: true })
  }
})
