import test from 'node:test'
import assert from 'node:assert/strict'
import { createExec } from '../../src/host/domain/exec.js'

test('default exec runner captures stdout/stderr, exit code, logs, and timeout', async () => {
  const exec = createExec()
  const logs = []
  const childEnv = {
    PATH: process.env.PATH,
    HOME: process.env.HOME,
    ...(process.env.ELECTRON_RUN_AS_NODE ? { ELECTRON_RUN_AS_NODE: process.env.ELECTRON_RUN_AS_NODE } : {}),
  }
  const ok = await exec.run(process.execPath, ['-e', 'process.stdout.write("hi"); process.stderr.write("err")'], {
    cwd: process.cwd(),
    env: childEnv,
    timeoutMs: 5000,
    onLog: (text, stream) => logs.push([stream, text]),
  })
  assert.equal(ok.exitCode, 0)
  assert.equal(ok.stdout, 'hi')
  assert.equal(ok.stderr, 'err')
  assert.equal(ok.timedOut, false)
  assert.equal(ok.signal, null)
  assert.deepEqual(logs.map(([stream]) => stream).sort(), ['stderr', 'stdout'])

  const failed = await exec.run(process.execPath, ['-e', 'process.exit(3)'], { cwd: process.cwd(), env: childEnv, timeoutMs: 5000 })
  assert.equal(failed.exitCode, 3)
  assert.equal(failed.timedOut, false)

  const timedOut = await exec.run(process.execPath, ['-e', 'setTimeout(() => {}, 5000)'], { cwd: process.cwd(), env: childEnv, timeoutMs: 80 })
  assert.equal(timedOut.timedOut, true)
  assert.equal(timedOut.exitCode, 124)

  const missing = await exec.run('/definitely/not/a/binary', [], { timeoutMs: 1000 })
  assert.notEqual(missing.exitCode, 0)
  assert.equal(missing.timedOut, false)
})
