import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { createLoggingService } from '../../src/host/domain/logging.js'
import { createSecretsRegistry, redactValue } from '../../src/host/domain/redact.js'
import { makeTempEnv } from '../helpers/temp-env.mjs'
import { makeWorkbench } from '../helpers/make-workbench.mjs'

const SENTINEL = 'SENTINEL_JOB_LOG_005'

test('logging: per-job files, redacted append, tail read default 64KB and max 256KB clamp', () => {
  const env = makeTempEnv()
  try {
    const logsDir = path.join(env.root, 'logs')
    const registry = createSecretsRegistry()
    registry.register(SENTINEL)
    const logs = createLoggingService({ logsDir, secretsRegistry: registry, dataDir: env.dataDir })
    logs.append('job_a', 'hello\n')
    logs.append('job_b', `token=${SENTINEL} access_token=abc X-Auth-Token: ttt secret=shh\n`)
    assert.equal(fs.existsSync(path.join(logsDir, 'job_a.log')), true)
    assert.equal(fs.existsSync(path.join(logsDir, 'job_b.log')), true)
    const a = logs.readTail('job_a')
    assert.deepEqual(a, { offset: 0, nextOffset: 6, truncated: false, text: 'hello\n' })
    const b = logs.readTail('job_b')
    for (const secret of [SENTINEL, 'abc', 'ttt', 'shh']) assert.equal(b.text.includes(secret), false)
    assert.ok(b.text.includes('[REDACTED]'))

    // default tail 64KB
    const big = 'a'.repeat(70 * 1024)
    logs.append('job_big', big)
    const tail = logs.readTail('job_big')
    assert.equal(tail.text.length, 64 * 1024)
    assert.equal(tail.nextOffset, 70 * 1024)
    assert.equal(tail.offset, 70 * 1024 - 64 * 1024)
    assert.equal(tail.truncated, true)
    // max read 256KB even if limit requests more
    const huge = 'b'.repeat(300 * 1024)
    logs.append('job_huge', huge)
    const first = logs.readTail('job_huge', { offset: 0, limit: 300 * 1024 })
    assert.equal(first.text.length, 256 * 1024)
    assert.equal(first.nextOffset, 256 * 1024)
    assert.equal(first.truncated, false)
    const rest = logs.readTail('job_huge', { offset: first.nextOffset, limit: 300 * 1024 })
    assert.equal(rest.text.length, 300 * 1024 - 256 * 1024)
    assert.equal(rest.nextOffset, 300 * 1024)
    assert.equal(rest.truncated, false)
    assert.equal(first.text + rest.text, huge)
  } finally {
    env.cleanup()
  }
})

test('logging: UTF-8 boundary handling for tail and chunked offset reads without replacement chars or data loss', () => {
  const env = makeTempEnv()
  try {
    const logs = createLoggingService({ logsDir: path.join(env.root, 'logs') })
    const original = '你好世界😀abc中文'
    logs.append('job_utf8', original)
    const file = path.join(env.root, 'logs', 'job_utf8.log')
    const size = fs.statSync(file).size
    assert.ok(size > Buffer.byteLength(original) - 1)
    // tail read with tiny limit must keep valid UTF-8 only
    const tail = logs.readTail('job_utf8', { limit: 5 })
    assert.equal(tail.text.includes('\uFFFD'), false)
    assert.equal(tail.nextOffset, size)
    assert.equal(tail.truncated, true)
    const bytes = fs.readFileSync(file)
    assert.notEqual(bytes[tail.offset] & 0xC0, 0x80, 'tail offset must start on a UTF-8 boundary')
    assert.ok(original.endsWith(tail.text))

    // offset polling with small chunk sizes reassembles exactly
    let offset = 0
    let rebuilt = ''
    let rounds = 0
    while (offset < size && rounds < 100) {
      const chunk = logs.readTail('job_utf8', { offset, limit: 4 })
      assert.equal(chunk.text.includes('\uFFFD'), false)
      assert.ok(chunk.nextOffset > offset, `must make progress at ${offset}`)
      assert.notEqual(bytes[chunk.nextOffset] & 0xC0, 0x80, 'nextOffset must be UTF-8 boundary')
      rebuilt += chunk.text
      offset = chunk.nextOffset
      rounds += 1
    }
    assert.equal(offset, size)
    assert.equal(rebuilt, original)
    assert.equal(rounds < 100, true)
  } finally {
    env.cleanup()
  }
})

test('logging: single file cap trims with truncation marker, retention prunes oldest, unsafe jobId rejected', () => {
  const env = makeTempEnv()
  try {
    const logsDir = path.join(env.root, 'logs')
    const logs = createLoggingService({ logsDir, maxFileBytes: 80, maxJobLogs: 3 })
    logs.append('job_cap', 'x'.repeat(200))
    const file = path.join(logsDir, 'job_cap.log')
    const content = fs.readFileSync(file, 'utf8')
    assert.ok(content.startsWith('[truncated]'))
    assert.ok(fs.statSync(file).size <= 80, 'file must stay within maxFileBytes')
    assert.equal(content.includes('x'.repeat(100)), false)
    const tail = logs.readTail('job_cap')
    assert.ok(tail.text.startsWith('[truncated]'))
    assert.equal(tail.text.includes('\uFFFD'), false)
    // appending more keeps cap and marker
    logs.append('job_cap', 'y'.repeat(200))
    assert.ok(fs.statSync(file).size <= 80)
    assert.ok(fs.readFileSync(file, 'utf8').startsWith('[truncated]'))

    // retention: create 5 log files with controlled mtimes and prune to 3 in an isolated logs dir
    const retDir = path.join(env.root, 'logs-ret')
    const retLogs = createLoggingService({ logsDir: retDir, maxJobLogs: 3 })
    for (let i = 0; i < 5; i += 1) {
      const id = `ret_${i}`
      retLogs.append(id, `log-${i}\n`)
      const t = new Date(1797445600000 + i * 1000)
      fs.utimesSync(path.join(retDir, `${id}.log`), t, t)
    }
    const deleted = retLogs.prune()
    const remaining = fs.readdirSync(retDir).filter((name) => name.startsWith('ret_')).sort()
    assert.deepEqual(remaining, ['ret_2.log', 'ret_3.log', 'ret_4.log'])
    assert.equal(deleted, 2)

    assert.throws(() => logs.append('../escape', 'bad'), (error) => ['bad_request', 'path_forbidden'].includes(error?.code))
    assert.throws(() => logs.readTail('../escape'), (error) => ['bad_request', 'path_forbidden'].includes(error?.code))
    assert.equal(fs.existsSync(path.join(env.root, 'escape.log')), false)
    assert.throws(() => logs.readTail('missing-job'), (error) => error?.code === 'not_found')
  } finally {
    env.cleanup()
  }
})

test('redactValue recursively replaces registered secrets and sensitive keys in nested meta/error payloads', () => {
  const registry = createSecretsRegistry()
  registry.register(SENTINEL)
  const value = {
    title: `x ${SENTINEL}`,
    token: 'plain-token',
    nested: { apiKey: 'k', list: [SENTINEL, { secret: 's', ok: 1 }] },
    note: 'access_token=abc&x=1 X-Auth-Token: ttt',
  }
  const redacted = redactValue(value, registry)
  const serialized = JSON.stringify(redacted)
  for (const secret of [SENTINEL, 'plain-token', 'abc', 'ttt']) assert.equal(serialized.includes(secret), false)
  assert.equal(redacted.token, '[REDACTED]')
  assert.equal(redacted.nested.apiKey, '[REDACTED]')
  assert.equal(redacted.nested.list[1].secret, '[REDACTED]')
  assert.equal(redacted.nested.list[1].ok, 1)
  assert.ok(redacted.title.includes('[REDACTED]'))
})

test('queue job logs/meta/errors are isolated per job and fully redacted through injected secretsRegistry', async () => {
  const registry = createSecretsRegistry()
  registry.register(SENTINEL)
  const { services, cleanup } = await makeWorkbench({ deps: { secretsRegistry: registry } })
  try {
    const j1 = services.queue.enqueue({
      type: 'wechat.prepare',
      payload: { note: SENTINEL },
      handler: async ({ log }) => {
        log.line(`start ${SENTINEL}`)
        log.line('access_token=abc X-Auth-Token: ttt secret=shh')
        log.line('done')
        return { ok: true }
      },
    })
    await services.queue.waitForJob(j1.id)
    const job = services.jobs.get(j1.id)
    assert.equal(job.status, 'succeeded')
    assert.ok(job.logPath)
    const absLog = path.isAbsolute(job.logPath) ? job.logPath : path.join(services.dataDir, job.logPath)
    assert.equal(fs.existsSync(absLog), true)
    const rawLog = fs.readFileSync(absLog, 'utf8')
    for (const secret of [SENTINEL, 'abc', 'ttt', 'shh']) assert.equal(rawLog.includes(secret), false)
    assert.ok(rawLog.includes('[REDACTED]'))
    const tail = services.logs.readTail(j1.id, { offset: 0, limit: 4096 })
    assert.equal(tail.text, rawLog)
    const row = services.db.get('SELECT * FROM jobs WHERE id = ?', j1.id)
    assert.equal(row.payload_json.includes(SENTINEL), false)
    const events = services.db.query('SELECT * FROM events WHERE entity_type = ? AND entity_id = ?', 'job', j1.id)
    assert.ok(events.length >= 3)
    for (const event of events) assert.equal(event.payload_json.includes(SENTINEL), false)
    assert.equal(events.some((event) => event.action === 'job.queued'), true)
    assert.equal(events.some((event) => event.action === 'job.started'), true)
    assert.equal(events.some((event) => event.action === 'job.succeeded'), true)
  } finally {
    await cleanup()
  }
})
