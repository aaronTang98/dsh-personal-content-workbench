import test from 'node:test'
import assert from 'node:assert/strict'
import http from 'node:http'
import { checkTrustFence, hostAllowed, admissionFacts } from '../../src/host/trust.js'
import { createContentApiHandler } from '../../src/host/http.js'
import { createTestHost } from '../helpers/create-test-host.mjs'
import { makeTempEnv } from '../helpers/temp-env.mjs'

function makeReq(method, headers = {}) {
  return { method, headers, socket: {}, url: '/content-api/ping' }
}

test('degraded (no connection) four-check fence: positive and negatives', () => {
  const host = '127.0.0.1:3080'
  const validPost = {
    method: 'POST',
    headers: { host, origin: 'http://127.0.0.1:3080', 'content-type': 'application/json; charset=utf-8', 'x-pcw': '1' },
    socket: {},
    url: '/content-api/ping',
  }
  assert.equal(checkTrustFence(makeReq('GET', { host }), {}), null)
  assert.equal(checkTrustFence({ ...validPost }, {}), null)
  assert.equal(checkTrustFence(makeReq('POST', { host, origin: 'http://127.0.0.1:3080', 'content-type': 'application/json', 'x-pcw': '1' }), {}), null)
  assert.equal(checkTrustFence(makeReq('GET', { host, referer: 'http://127.0.0.1:3080/page' }), {}), null)

  assert.deepEqual(
    checkTrustFence(makeReq('GET', { host: 'evil.example' }), {}),
    { status: 403, code: 'bad_origin', message: 'Host 不在允许的本机来源内' },
  )
  assert.equal(checkTrustFence(makeReq('GET', { host, origin: 'http://evil.example' }), {}).code, 'bad_origin')
  assert.equal(checkTrustFence(makeReq('GET', { host, 'sec-fetch-site': 'cross-site' }), {}).code, 'bad_origin')
  assert.equal(checkTrustFence(makeReq('POST', { host, origin: 'http://evil.example', 'content-type': 'application/json', 'x-pcw': '1' }), {}).code, 'bad_origin')
  assert.equal(checkTrustFence(makeReq('POST', { host, 'content-type': 'application/json', 'x-pcw': '1' }), {}).code, 'bad_origin')
  assert.equal(checkTrustFence(makeReq('POST', { host, origin: 'http://127.0.0.1:3080', 'x-pcw': '1' }), {}).code, 'trust_fence')
  assert.equal(checkTrustFence(makeReq('POST', { host, origin: 'http://127.0.0.1:3080', 'content-type': 'text/plain', 'x-pcw': '1' }), {}).code, 'trust_fence')
  assert.equal(checkTrustFence(makeReq('POST', { host, origin: 'http://127.0.0.1:3080', 'content-type': 'application/json' }), {}).code, 'trust_fence')
  assert.equal(checkTrustFence(makeReq('POST', { host, origin: 'http://127.0.0.1:3080', 'content-type': 'application/json', 'x-pcw': 'true' }), {}).code, 'trust_fence')

  // Referer fallback admits origin check, then missing X-PCW still fails
  assert.equal(checkTrustFence(makeReq('POST', { host, referer: 'http://127.0.0.1:3080/page', 'content-type': 'application/json' }), {}).code, 'trust_fence')
  // allowedHosts / allowedOrigins configuration
  assert.equal(hostAllowed('pcw.local', ['pcw.local']), true)
  assert.equal(checkTrustFence(makeReq('GET', { host: 'pcw.local' }), { allowedHosts: ['pcw.local'] }), null)
  assert.equal(checkTrustFence(makeReq('POST', { host, origin: 'http://gui.example', 'content-type': 'application/json', 'x-pcw': '1' }), { allowedOrigins: ['http://gui.example'] }), null)
})

test('connection mode uses connection.admit(facts) for 401/403/owner pass; never calls requestRejection', () => {
  const host = '127.0.0.1:3080'
  const { promise: never } = (() => { let r; const promise = new Promise((resolve) => { r = resolve }); return { promise, resolve: r } })()
  const factsSeen = []
  const conn = {
    requestRejection() { throw new Error('requestRejection must not be called') },
    admit(facts) {
      factsSeen.push(facts)
      const cookie = facts.headers.cookie ?? ''
      if (cookie === 'good') return { peer: { principal: { kind: 'owner' }, interactions: 'answer' } }
      if (cookie === 'not-owner') return { peer: { principal: { kind: 'agent' } } }
      if (cookie === 'bad') return { rejection: 401 }
      if (cookie === 'origin') return { rejection: 403 }
      if (cookie === 'throw') throw new Error('boom')
      return { rejection: 401 }
    },
    isTrustedRequest(facts) {
      return facts.headers['sec-fetch-site'] !== 'cross-site'
    },
  }
  const reqWithCookie = (cookie) => makeReq('GET', { host, cookie })
  assert.equal(checkTrustFence(reqWithCookie('good'), { connection: conn }), null)
  assert.deepEqual(checkTrustFence(reqWithCookie('none'), { connection: conn }), { status: 401, code: 'unauthorized', message: '需要已登录的 DSH 浏览器会话' })
  assert.equal(checkTrustFence(reqWithCookie('bad'), { connection: conn }).code, 'unauthorized')
  assert.equal(checkTrustFence(reqWithCookie('origin'), { connection: conn }).status, 403)
  assert.equal(checkTrustFence(reqWithCookie('origin'), { connection: conn }).code, 'bad_origin')
  assert.equal(checkTrustFence(reqWithCookie('not-owner'), { connection: conn }).code, 'trust_fence')
  assert.equal(checkTrustFence(reqWithCookie('throw'), { connection: conn }).code, 'trust_fence')
  const facts = factsSeen[0]
  assert.equal(facts.method, 'GET')
  assert.equal(facts.url, 'http://127.0.0.1:3080/content-api/ping')
  assert.deepEqual(facts.socket, {}) // req.socket is passed through as-is
  assert.equal(facts.headers.host, host)
  assert.equal(admissionFacts({ method: 'GET', headers: { host: '127.0.0.1:3080' }, socket: {}, url: '/content-api/ping' }).url, 'http://127.0.0.1:3080/content-api/ping')
  // connection with only requestRejection (no admit) degrades to four checks without calling requestRejection
  const legacyOnly = { requestRejection() { throw new Error('must not be called') } }
  assert.equal(checkTrustFence(reqWithCookie('whatever'), { connection: legacyOnly }), null)
  assert.ok(never !== undefined)
})

test('HTTP handler skeleton: ping 200, JSON envelopes, 403 fence negatives, 404/405, no audit side effects', async () => {
  const host = await createTestHost()
  try {
    const { url, request, services } = host
    const ping = await request('GET', '/content-api/ping')
    assert.equal(ping.status, 200)
    assert.equal(ping.headers['content-type'], 'application/json; charset=utf-8')
    assert.equal(ping.json.ok, true)
    assert.equal(ping.json.data.pong, true)
    assert.equal(ping.json.revision, 0)
    assert.equal(ping.headers['cache-control'], 'no-store')

    const unknown = await request('GET', '/content-api/nope')
    assert.equal(unknown.status, 404)
    assert.equal(unknown.json.code, 'not_found')
    assert.equal((await request('POST', '/content-api/ping', {}, {
      headers: { origin: url, 'content-type': 'application/json', 'x-pcw': '1' },
    })).status, 405)
    assert.equal((await request('GET', '/other')).status, 404)

    const before = services.db.query('SELECT COUNT(*) AS n FROM events')[0].n
    const cases = [
      ['bad host', 'GET', '/content-api/ping', undefined, { host: 'evil.example' }, 403, 'bad_origin'],
      ['bad origin GET', 'GET', '/content-api/ping', undefined, { origin: 'http://evil.example' }, 403, 'bad_origin'],
      ['cross-site header', 'GET', '/content-api/ping', undefined, { 'sec-fetch-site': 'cross-site' }, 403, 'bad_origin'],
      ['cross-site POST', 'POST', '/content-api/ping', {}, { origin: 'http://evil.example', 'content-type': 'application/json', 'x-pcw': '1' }, 403, 'bad_origin'],
      ['POST missing X-PCW', 'POST', '/content-api/ping', {}, { origin: url, 'content-type': 'application/json' }, 403, 'trust_fence'],
      ['POST wrong X-PCW', 'POST', '/content-api/ping', {}, { origin: url, 'content-type': 'application/json', 'x-pcw': 'nope' }, 403, 'trust_fence'],
      ['POST non-json', 'POST', '/content-api/ping', 'hello', { origin: url, 'content-type': 'text/plain', 'x-pcw': '1' }, 403, 'trust_fence'],
      ['POST missing origin+referer', 'POST', '/content-api/ping', {}, { 'content-type': 'application/json', 'x-pcw': '1' }, 403, 'bad_origin'],
    ]
    for (const [name, method, path, body, headers, expectedStatus, expectedCode] of cases) {
      const res = await request(method, path, body, { headers })
      assert.equal(res.status, expectedStatus, name)
      assert.equal(res.json.code, expectedCode, name)
    }
    const after = services.db.query('SELECT COUNT(*) AS n FROM events')[0].n
    assert.equal(after, before, 'trust fence failures must not write audit/events')
    assert.equal(services.db.getMeta().revision, 0, 'GET/ping fences must not write')
  } finally {
    await host.close()
  }
})

test('HTTP handler with connection: cookie sessions map to 200/401/403 and route ping works with valid cookie', async () => {
  const connection = {
    admit(facts) {
      const cookie = facts.headers.cookie ?? ''
      if (cookie === 'session=valid') return { peer: { principal: { kind: 'owner' }, interactions: 'answer' } }
      return { rejection: 401 }
    },
  }
  const host = await createTestHost({ deps: { connection } })
  try {
    const { url, request } = host
    assert.equal((await request('GET', '/content-api/ping')).status, 401)
    assert.equal((await request('GET', '/content-api/ping')).json.code, 'unauthorized')
    const authed = await request('GET', '/content-api/ping', undefined, { headers: { cookie: 'session=valid' } })
    assert.equal(authed.status, 200)
    assert.equal(authed.json.data.pong, true)
    const badOrigin = await request('GET', '/content-api/ping', undefined, { headers: { cookie: 'session=valid', origin: 'http://evil.example' } })
    assert.equal(badOrigin.status, 403)
    assert.equal(badOrigin.json.code, 'bad_origin')
  } finally {
    await host.close()
  }
})

test('migration failure handler returns 503 migration_failed envelope', async () => {
  const env = makeTempEnv()
  try {
    const services = {
      initError: Object.assign(new Error('migration failed'), { code: 'migration_failed' }),
      config: { trust: { allowedHosts: [], allowedOrigins: [] }, appVersion: '0.1.0' },
      getConnection: () => undefined,
      db: null,
    }
    const handler = createContentApiHandler({ services, config: services.config })
    const server = http.createServer(handler)
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
    const port = server.address().port
    try {
      const res = await fetch(`http://127.0.0.1:${port}/content-api/ping`)
      const json = await res.json()
      assert.equal(res.status, 503)
      assert.equal(json.ok, false)
      assert.equal(json.code, 'migration_failed')
    } finally {
      await new Promise((resolve) => server.close(resolve))
    }
  } finally {
    env.cleanup()
  }
})
