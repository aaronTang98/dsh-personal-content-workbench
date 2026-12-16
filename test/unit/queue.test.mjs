import test from 'node:test'
import assert from 'node:assert/strict'
import { createWorkbench } from '../../src/host/app.js'
import { makeTempEnv } from '../helpers/temp-env.mjs'
import { makeWorkbench } from '../helpers/make-workbench.mjs'
import { JOB_TYPES } from '../../src/host/shared/statuses.js'

function deferred() {
  let resolve, reject
  const promise = new Promise((res, rej) => { resolve = res; reject = rej })
  return { promise, resolve, reject }
}
const flush = async () => {
  await Promise.resolve()
  await new Promise((resolve) => setImmediate(resolve))
  await new Promise((resolve) => setImmediate(resolve))
}

test('queue default concurrency is 2 and runs queued jobs FIFO', async () => {
  const { services, cleanup } = await makeWorkbench()
  try {
    assert.ok(JOB_TYPES.includes('site.preview_build'))
    const gates = Array.from({ length: 4 }, () => deferred())
    const starts = []
    const ids = []
    for (let i = 0; i < 4; i += 1) {
      const job = services.queue.enqueue({
        type: 'site.preview_build',
        payload: { index: i },
        articleId: `art_${i}`,
        channelId: 'site-vitepress',
        handler: async ({ payload }) => {
          starts.push(payload.index)
          await gates[payload.index].promise
          return { index: payload.index }
        },
      })
      ids.push(job.id)
      assert.equal(job.status, 'queued')
    }
    await flush()
    assert.equal(services.queue.maxConcurrent, 2)
    assert.equal(services.queue.runningCount, 2)
    assert.deepEqual([...starts].sort(), [0, 1])
    gates[0].resolve(); gates[1].resolve()
    await flush()
    assert.deepEqual([...starts].sort(), [0, 1, 2, 3])
    gates[2].resolve(); gates[3].resolve()
    await services.queue.waitForIdle()
    for (const id of ids) {
      const job = services.jobs.get(id)
      assert.equal(job.status, 'succeeded')
      assert.deepEqual(job.result, { index: jobsIndex(id, services) })
      assert.equal(job.progress, 100)
      assert.ok(job.startedAt > 0 && job.finishedAt >= job.startedAt)
    }
    const actions = services.db.query("SELECT action FROM events WHERE entity_type = 'job'").map((row) => row.action)
    assert.ok(actions.includes('job.queued'))
    assert.ok(actions.includes('job.started'))
    assert.ok(actions.includes('job.succeeded'))
  } finally {
    await cleanup()
  }
})

function jobsIndex(id, services) {
  const job = services.jobs.get(id)
  return job.payload.index
}

test('same (articleId, channelId) jobs serialize while other keys run concurrently', async () => {
  const { services, cleanup } = await makeWorkbench()
  try {
    const starts = []
    const gates = new Map()
    const gateFor = (name) => { const d = deferred(); gates.set(name, d); return d }
    const enqueue = (name, articleId, channelId) => services.queue.enqueue({
      type: 'wechat.prepare', articleId, channelId, payload: { name },
      handler: async ({ payload }) => { starts.push(payload.name); await gateFor(payload.name).promise; return { name: payload.name } },
    })
    // Two jobs for the same (articleId, channelId): with capacity 2 the second must still wait for the first.
    const a = enqueue('a', 'art_1', 'wechat')
    const b = enqueue('b', 'art_1', 'wechat')
    await flush()
    assert.deepEqual([...starts], ['a'])
    assert.equal(services.queue.runningCount, 1)
    // A job with a different key can use the free slot while a is running.
    const c = enqueue('c', 'art_2', 'wechat')
    await flush()
    assert.deepEqual([...starts].sort(), ['a', 'c'])
    assert.equal(services.queue.runningCount, 2)
    // Another different-key job waits for capacity; once a finishes, b (same key as a) starts before d (FIFO).
    const d = enqueue('d', 'art_1', 'jianshu')
    await flush()
    gates.get('a').resolve()
    await flush()
    assert.deepEqual([...starts].sort(), ['a', 'b', 'c'])
    gates.get('c').resolve()
    await flush()
    assert.deepEqual([...starts].sort(), ['a', 'b', 'c', 'd'])
    gates.get('b').resolve(); gates.get('d').resolve()
    await services.queue.waitForIdle()
    for (const job of [a, b, c, d]) assert.equal(services.jobs.get(job.id).status, 'succeeded')
  } finally {
    await cleanup()
  }
})

test('job states: success, failure with redacted error, timeout kill, queued/running cancel', async () => {
  const { services, cleanup } = await makeWorkbench()
  try {
    // success
    const ok = services.queue.enqueue({ type: 'manual-export.prepare', payload: { ok: true }, handler: async () => ({ artifact: 'x' }) })
    const okDone = await services.queue.waitForJob(ok.id)
    assert.equal(okDone.status, 'succeeded')
    assert.deepEqual(okDone.result, { artifact: 'x' })

    // failure: error message redacted
    const SENTINEL = 'SENTINEL_JOB_ERROR_004'
    services.secretsRegistry.register(SENTINEL)
    const bad = services.queue.enqueue({
      type: 'wechat.prepare',
      payload: { note: SENTINEL },
      handler: async ({ log }) => {
        log.line(`processing ${SENTINEL} access_token=abc123`)
        throw Object.assign(new Error(`boom ${SENTINEL} secret=shh`), { code: 'external_http' })
      },
    })
    const badDone = await services.queue.waitForJob(bad.id)
    assert.equal(badDone.status, 'failed')
    assert.equal(badDone.error.includes(SENTINEL), false)
    assert.equal(badDone.error.includes('abc123'), false)
    const badRow = services.db.get('SELECT * FROM jobs WHERE id = ?', bad.id)
    assert.equal(badRow.payload_json.includes(SENTINEL), false)
    const failedEvent = services.db.get("SELECT * FROM events WHERE action = 'job.failed' AND entity_id = ?", bad.id)
    assert.ok(failedEvent)
    assert.equal(failedEvent.payload_json.includes(SENTINEL), false)
    assert.equal(failedEvent.payload_json.includes('abc123'), false)
    const logText = services.logs.readTail(bad.id).text
    assert.equal(logText.includes(SENTINEL), false)
    assert.equal(logText.includes('abc123'), false)
    assert.ok(logText.includes('[REDACTED]'))

    // timeout: handler ignores signal and never resolves; queue aborts and marks failed
    let observedSignal = null
    const slow = services.queue.enqueue({
      type: 'site.deploy',
      payload: { slow: true },
      timeoutMs: 40,
      handler: async ({ signal }) => {
        observedSignal = signal
        return new Promise(() => {})
      },
    })
    const slowDone = await services.queue.waitForJob(slow.id)
    assert.equal(slowDone.status, 'failed')
    assert.match(String(slowDone.error), /超时|timeout/i)
    assert.equal(observedSignal.aborted, true)
    assert.equal(slowDone.result?.timedOut, true)
    const timeoutEvent = services.db.get("SELECT * FROM events WHERE action = 'job.failed' AND entity_id = ?", slow.id)
    assert.equal(JSON.parse(timeoutEvent.payload_json).timedOut, true)

    // cancel queued + cancel running
    const started = []
    const blocker1 = services.queue.enqueue({ type: 'site.deploy', articleId: 'art_x', channelId: 'site-vitepress', payload: { block: 1 }, timeoutMs: 5000, handler: async ({ signal }) => { started.push(1); return new Promise((resolve, reject) => { signal.addEventListener('abort', () => reject(new Error('aborted')), { once: true }) }) } })
    const blocker2 = services.queue.enqueue({ type: 'site.deploy', articleId: 'art_y', channelId: 'site-vitepress', payload: { block: 2 }, timeoutMs: 5000, handler: async ({ signal }) => { started.push(2); return new Promise((resolve, reject) => { signal.addEventListener('abort', () => reject(new Error('aborted')), { once: true }) }) } })
    const queued = services.queue.enqueue({ type: 'site.deploy', payload: { block: 3 }, handler: async () => { started.push(3); return {} } })
    await flush()
    assert.equal(services.queue.runningCount, 2)
    const cancelledQueued = await services.queue.cancel(queued.id, 'user cancelled')
    assert.equal(cancelledQueued.status, 'cancelled')
    assert.equal(started.includes(3), false)
    assert.equal(services.queue.runningCount, 2)
    const cancelledRunning = await services.queue.cancel(blocker1.id, 'user cancelled')
    assert.equal(cancelledRunning.status, 'cancelled')
    assert.equal(services.queue.runningCount, 1)
    // release blocker2 by cancelling it too
    assert.equal((await services.queue.cancel(blocker2.id)).status, 'cancelled')
    await services.queue.waitForIdle()
    assert.equal(services.jobs.get(blocker1.id).status, 'cancelled')
    assert.equal(services.jobs.get(blocker2.id).status, 'cancelled')
  } finally {
    await cleanup()
  }
})

test('retry-prepare only allows read-only/local prepare/preview job types; irreversible jobs are 409 not_retryable', async () => {
  const { services, cleanup } = await makeWorkbench()
  try {
    const deploy = services.queue.enqueue({ type: 'site.deploy', payload: { x: 1 }, handler: async () => { throw new Error('deploy failed') } })
    await services.queue.waitForJob(deploy.id)
    await assert.rejects(
      () => services.queue.retryPrepare(deploy.id, { handler: async () => ({}) }),
      (error) => error?.code === 'not_retryable' && error?.status === 409,
    )
    assert.equal(services.db.get('SELECT COUNT(*) AS n FROM jobs').n, 1)

    const sync = services.queue.enqueue({ type: 'site.sync_build', payload: { x: 1 }, handler: async () => { throw new Error('gate a failed') } })
    await services.queue.waitForJob(sync.id)
    await assert.rejects(() => services.queue.retryPrepare(sync.id), (error) => error?.code === 'not_retryable')

    for (const type of ['site.preview_build', 'wechat.prepare', 'manual-export.prepare']) {
      const job = services.queue.enqueue({ type, payload: { retry: type }, handler: async () => { throw new Error('first failed') } })
      await services.queue.waitForJob(job.id)
      const retried = await services.queue.retryPrepare(job.id, { handler: async ({ payload }) => ({ retried: payload.retry }) })
      assert.notEqual(retried.id, job.id)
      const done = await services.queue.waitForJob(retried.id)
      assert.equal(done.status, 'succeeded')
      assert.deepEqual(done.result, { retried: type })
      assert.equal(services.jobs.get(job.id).status, 'failed')
    }
  } finally {
    await cleanup()
  }
})

test('restart recovery marks leftover running/queued jobs interrupted, writes events, and never auto-runs them', async () => {
  const env = makeTempEnv()
  try {
    const first = createWorkbench({ config: { dataDir: env.dataDir, yuque: { legacyTokenFile: env.legacyTokenFile } }, deps: { env: { NODE_ENV: 'test', PCW_DATA_DIR: env.dataDir, HOME: env.homeDir }, homeDir: env.homeDir } })
    await first.ready
    const now = first.services.clock.now()
    first.services.db.transaction(() => {
      first.services.db.run("INSERT INTO jobs (id, type, payload_json, status, progress, created_at) VALUES ('job_running', 'site.deploy', '{}', 'running', 50, ?)", now)
      first.services.db.run("INSERT INTO jobs (id, type, payload_json, status, progress, created_at) VALUES ('job_queued', 'wechat.prepare', '{}', 'queued', 0, ?)", now)
    })
    first.dispose()

    const second = createWorkbench({ config: { dataDir: env.dataDir, yuque: { legacyTokenFile: env.legacyTokenFile } }, deps: { env: { NODE_ENV: 'test', PCW_DATA_DIR: env.dataDir, HOME: env.homeDir }, homeDir: env.homeDir } })
    await second.ready
    try {
      for (const id of ['job_running', 'job_queued']) {
        const job = second.services.jobs.get(id)
        assert.equal(job.status, 'interrupted')
        assert.ok(job.finishedAt > 0)
        assert.ok(String(job.error).length > 0)
      }
      const interruptedEvents = second.services.db.query("SELECT * FROM events WHERE action = 'job.interrupted' ORDER BY rowid ASC")
      assert.equal(interruptedEvents.length, 2)
      assert.deepEqual(interruptedEvents.map((row) => JSON.parse(row.payload_json).jobId).sort(), ['job_queued', 'job_running'])
      assert.equal(second.services.db.get('SELECT COUNT(*) AS n FROM jobs').n, 2)
      assert.equal(second.services.queue.runningCount, 0)
      // irreversible interrupted job still cannot retry-prepare
      await assert.rejects(() => second.services.queue.retryPrepare('job_running'), (error) => error?.code === 'not_retryable')
      // prepare-type interrupted job can be retried
      const retried = await second.services.queue.retryPrepare('job_queued', { handler: async () => ({ ok: true }) })
      const done = await second.services.queue.waitForJob(retried.id)
      assert.equal(done.status, 'succeeded')
    } finally {
      second.dispose()
    }
  } finally {
    env.cleanup()
  }
})
