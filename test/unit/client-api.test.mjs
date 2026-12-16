import test from 'node:test'
import assert from 'node:assert/strict'
import { createContentApi, createPoller, pollJob, executeGateConfirm, normalizeApiError, errorMessageZh } from '../../src/client/api.js'

function fakeHeaders(values = {}) {
  const map = new Map(Object.entries(values).map(([key, value]) => [key.toLowerCase(), value]))
  return { get: (name) => map.get(String(name).toLowerCase()) ?? null }
}

function fakeResponse(status, body, headers = {}) {
  return {
    status,
    ok: status >= 200 && status < 300,
    headers: fakeHeaders(headers),
    async json() { return body },
  }
}

test('T6 api client: GET uses If-None-Match and handles 304; writes use POST+JSON+X-PCW; errors normalized to clear Chinese', async () => {
  const calls = []
  const queue = [
    fakeResponse(304, null, { etag: 'W/"2"' }),
    fakeResponse(200, { ok: true, data: { revision: 2, ideas: [] }, revision: 2 }, { etag: 'W/"2"' }),
    fakeResponse(200, { ok: true, data: { id: 'idea_1', title: '标题' }, revision: 3 }, { etag: 'W/"3"' }),
    fakeResponse(409, { ok: false, code: 'conflict', message: 'conflict' }),
    fakeResponse(410, { ok: false, code: 'confirm_invalid', message: 'used' }),
    fakeResponse(422, { ok: false, code: 'preflight_failed', message: 'blocked', details: { checks: [{ id: 'site.meta.draft' }] } }),
    fakeResponse(409, { ok: false, code: 'confirm_digest_mismatch', message: 'digest' }),
    fakeResponse(403, { ok: false, code: 'bad_origin', message: 'origin' }),
  ]
  const fetchImpl = async (url, init) => { calls.push({ url, init }); return queue.shift() }
  const api = createContentApi({ baseUrl: '/content-api', fetchImpl })

  const notModified = await api.getState({ ifNoneMatch: 'W/"2"' })
  assert.equal(notModified.ok, true)
  assert.equal(notModified.status, 304)
  assert.equal(notModified.notModified, true)
  assert.equal(notModified.etag, 'W/"2"')
  assert.equal(calls[0].url, '/content-api/state')
  assert.equal(calls[0].init.headers['if-none-match'], 'W/"2"')
  assert.equal(calls[0].init.cache, 'no-store')
  assert.equal(calls[0].init.credentials, 'same-origin')

  const state = await api.getState()
  assert.equal(state.ok, true)
  assert.equal(state.status, 200)
  assert.equal(state.notModified, false)
  assert.equal(state.etag, 'W/"2"')
  assert.equal(state.data.revision, 2)

  const created = await api.createIdea({ title: '标题' })
  assert.equal(created.ok, true)
  assert.equal(calls[2].init.method, 'POST')
  assert.equal(calls[2].init.headers['content-type'], 'application/json')
  assert.equal(calls[2].init.headers['X-PCW'], '1')
  assert.equal(calls[2].init.body, JSON.stringify({ title: '标题' }))

  const conflict = await api.createIdea({ title: 'dup' })
  assert.equal(conflict.ok, false)
  assert.equal(conflict.status, 409)
  assert.equal(conflict.code, 'conflict')
  assert.match(conflict.message, /刷新/)
  const invalid = await api.confirmGate('pub1', 'A', 'bad')
  assert.equal(invalid.status, 410)
  assert.equal(invalid.code, 'confirm_invalid')
  assert.match(invalid.message, /过期|失效/)
  const blocked = await api.prepareArticle('art1', { channelId: 'site-vitepress' })
  assert.equal(blocked.status, 422)
  assert.equal(blocked.code, 'preflight_failed')
  assert.match(blocked.message, /预检未通过/)
  assert.deepEqual(blocked.details.checks, [{ id: 'site.meta.draft' }])
  const mismatch = await api.confirmGate('pub1', 'A', 'tok')
  assert.match(mismatch.message, /变化/)
  const origin = await api.getState()
  assert.match(origin.message, /来源校验/)
  assert.equal(normalizeApiError({ status: 401, json: null }).code, 'unauthorized')
  assert.ok(errorMessageZh({ code: 'capability_unavailable' }).length > 0)
})

test('T6 api client: network failures map to Chinese error; createPoller handles 304/200/errors and stops', async () => {
  const api = createContentApi({ fetchImpl: async () => { throw new Error('ECONNREFUSED') } })
  const failed = await api.getState()
  assert.equal(failed.ok, false)
  assert.equal(failed.code, 'network_error')
  assert.match(failed.message, /网络请求失败/)

  const results = []
  const errors = []
  const scheduled = []
  let nextId = 1
  let pollCount = 0
  const poller = createPoller({
    intervalMs: 2500,
    immediate: false,
    schedule: (fn, ms) => { const item = { id: nextId++, fn, ms, cancelled: false }; scheduled.push(item); return item.id },
    cancel: (id) => { const item = scheduled.find((entry) => entry.id === id); if (item) item.cancelled = true },
    poll: async () => {
      pollCount += 1
      if (pollCount === 1) return { ok: true, status: 304, notModified: true, etag: 'W/"1"' }
      if (pollCount === 2) return { ok: true, status: 200, notModified: false, etag: 'W/"2"', data: { revision: 2 } }
      throw new Error('boom')
    },
    onResult: (result) => results.push(result),
    onError: (error) => errors.push(String(error?.message ?? error)),
  })
  poller.start()
  assert.equal(scheduled.length, 1)
  assert.equal(scheduled[0].ms, 2500)
  await poller.tick()
  await poller.tick()
  await poller.tick()
  assert.equal(results.length, 2)
  assert.equal(results[0].notModified, true)
  assert.equal(results[1].data.revision, 2)
  assert.deepEqual(errors, ['boom'])
  const beforeStopCount = pollCount
  poller.stop()
  assert.equal(scheduled[scheduled.length - 1].cancelled, true)
  await poller.tick()
  assert.equal(pollCount, beforeStopCount, 'stopped poller must not poll again')
  assert.equal(poller.isStopped(), true)
})

test('T6 api client: pollJob resolves terminal states with injectable sleep; executeGateConfirm runs challenge→confirm→poll for Gate A/B', async () => {
  const sleepCalls = []
  const jobStates = [{ id: 'j1', status: 'running', progress: 20 }, { id: 'j1', status: 'succeeded', progress: 100 }]
  const api = { getJob: async () => ({ ok: true, data: jobStates.shift() }) }
  const updates = []
  const polled = await pollJob('j1', { api, intervalMs: 7, sleep: async (ms) => sleepCalls.push(ms), onUpdate: (job) => updates.push(job.status) })
  assert.equal(polled.status, 'succeeded')
  assert.equal(polled.job.status, 'succeeded')
  assert.deepEqual(sleepCalls, [7])
  assert.deepEqual(updates, ['running', 'succeeded'])

  const timeout = await pollJob('j1', { api: { getJob: async () => ({ ok: true, data: { id: 'j1', status: 'running' } }) }, intervalMs: 1, maxAttempts: 2, sleep: async () => {} })
  assert.equal(timeout.status, 'timeout')
  assert.equal(timeout.error.code, 'external_timeout')

  const trace = []
  let jobCalls = 0
  const fakeApi = {
    challengeGateA: async (id) => { trace.push(`challengeA:${id}`); return { ok: true, data: { gate: 'A', token: 'tok-a', actionSummary: 'Gate A 摘要', target: { repo: 'repo' } } } },
    challengeGateB: async (id) => { trace.push(`challengeB:${id}`); return { ok: true, data: { gate: 'B', token: 'tok-b', actionSummary: 'Gate B 摘要', impact: { changedFiles: [] } } } },
    confirmGate: async (id, gate, token) => { trace.push(`confirm:${gate}:${token}`); return { ok: true, data: { job: { id: `${gate}-job`, type: gate === 'A' ? 'site.sync_build' : 'site.deploy' }, publication: { id, status: 'pending' } } } },
    getJob: async (jobId) => { jobCalls += 1; trace.push(`job:${jobId}:${jobCalls}`); return { ok: true, data: { id: jobId, status: jobCalls >= 2 ? 'succeeded' : 'running' } } },
    getPublication: async (id) => ({ ok: true, data: { id, status: 'published' } }),
  }
  const events = []
  const flowA = await executeGateConfirm({
    api: fakeApi, publicationId: 'pub1', gate: 'A', intervalMs: 3, sleep: async () => {},
    onChallenge: () => events.push('challenge'), onConfirmed: () => events.push('confirmed'), onJobUpdate: () => events.push('job'),
  })
  assert.equal(flowA.ok, true)
  assert.equal(flowA.stage, 'poll')
  assert.equal(flowA.job.status, 'succeeded')
  assert.deepEqual(events, ['challenge', 'confirmed', 'job', 'job'])
  assert.deepEqual(trace.slice(0, 5), ['challengeA:pub1', 'confirm:A:tok-a', 'job:A-job:1', 'job:A-job:2'])
  jobCalls = 1
  const flowB = await executeGateConfirm({ api: fakeApi, publicationId: 'pub2', gate: 'B', sleep: async () => {} })
  assert.equal(flowB.ok, true)
  assert.ok(trace.includes('challengeB:pub2'))
  assert.ok(trace.includes('confirm:B:tok-b'))

  const failed = await executeGateConfirm({ api: { challengeGateB: async () => ({ ok: false, status: 409, code: 'invalid_state_transition', message: '当前状态不允许该操作。' }) }, publicationId: 'p', gate: 'B' })
  assert.equal(failed.ok, false)
  assert.equal(failed.stage, 'challenge')
  assert.match(failed.error.message, /状态/)
})
