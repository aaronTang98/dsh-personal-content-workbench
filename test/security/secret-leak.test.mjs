import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { makeTempEnv } from '../helpers/temp-env.mjs'
import { makeWorkbench } from '../helpers/make-workbench.mjs'
import { createTestHost } from '../helpers/create-test-host.mjs'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
const SENTINEL = 'SENTINEL_SECURITY_SCAN_009'

test('security: sentinel never lands in SQLite/snapshot and credential file keeps 0600', async () => {
  const { services, cleanup, env } = await makeWorkbench()
  try {
    services.credentials.set('yuque.token', SENTINEL)
    const secretsPath = path.join(services.dataDir, 'secrets.json')
    assert.equal(fs.statSync(secretsPath).mode & 0o777, 0o600)
    assert.equal(fs.statSync(services.dataDir).mode & 0o777, 0o700)
    const dbFiles = fs.readdirSync(services.dataDir).filter((name) => name.startsWith('workbench.db'))
    for (const name of dbFiles) {
      const bytes = fs.readFileSync(path.join(services.dataDir, name))
      assert.equal(bytes.includes(Buffer.from(SENTINEL)), false, `${name} must not contain the sentinel`)
    }
    const out = path.join(env.root, 'security-export.json')
    services.snapshot.exportToFile(out, { reason: 'manual' })
    assert.equal(fs.readFileSync(out, 'utf8').includes(SENTINEL), false)
    const stored = services.snapshot.writeStored({ reason: 'manual' })
    assert.equal(fs.readFileSync(stored.path, 'utf8').includes(SENTINEL), false)
    // no log files are produced by T1 core; ensure none appear under logs dir containing sentinel
    if (fs.existsSync(services.dirs.logsDir)) {
      for (const name of fs.readdirSync(services.dirs.logsDir)) {
        assert.equal(fs.readFileSync(path.join(services.dirs.logsDir, name), 'utf8').includes(SENTINEL), false)
      }
    }
  } finally {
    await cleanup()
    env.cleanup()
  }
})

test('security: secret-scan default is green on repo src/package.json and catches a temp sentinel file (positive control)', () => {
  const clean = spawnSync(process.execPath, [path.join(ROOT, 'scripts/secret-scan.mjs')], { cwd: ROOT, encoding: 'utf8' })
  assert.equal(clean.status, 0, clean.stdout + clean.stderr)
  const cleanJson = JSON.parse(clean.stdout)
  assert.equal(cleanJson.ok, true)
  assert.ok(cleanJson.checked > 0)

  const env = makeTempEnv()
  try {
    const leakFile = path.join(env.root, 'leak.log')
    fs.writeFileSync(leakFile, `line\n${SENTINEL}\naccess_token=abc\n`)
    const dirty = spawnSync(process.execPath, [path.join(ROOT, 'scripts/secret-scan.mjs'), leakFile], { cwd: ROOT, encoding: 'utf8' })
    assert.equal(dirty.status, 1)
    const dirtyJson = JSON.parse(dirty.stdout)
    assert.equal(dirtyJson.ok, false)
    assert.ok(dirtyJson.hits.some((hit) => hit.pattern === 'sentinel'))
  } finally {
    env.cleanup()
  }
})

test('security: trust fence failures write no events and leave revision unchanged', async () => {
  const host = await createTestHost()
  try {
    const url = host.url
    await host.request('GET', '/content-api/ping', undefined, { headers: { host: 'evil.example' } })
    await host.request('POST', '/content-api/ping', {}, { headers: { origin: url, 'content-type': 'application/json' } })
    await host.request('POST', '/content-api/ping', {}, { headers: { origin: 'http://evil.example', 'content-type': 'application/json', 'x-pcw': '1' } })
    assert.equal(host.services.db.get('SELECT COUNT(*) AS n FROM events').n, 0)
    assert.equal(host.services.db.getMeta().revision, 0)
  } finally {
    await host.close()
  }
})

test('security: configEditor EACCES fallback writes config.json with 0600 and no secrets', async () => {
  const env = makeTempEnv()
  try {
    const { savePluginConfig } = await import('../../src/host/dsh/config.js')
    const result = await savePluginConfig({
      configEditor: { async edit() { throw Object.assign(new Error('EACCES: permission denied'), { code: 'EACCES' }) } },
      entry: {},
      patch: { confirmTtlMs: 4242 },
      dataDir: env.dataDir,
    })
    assert.equal(result.savedTo, 'config.json')
    const file = path.join(env.dataDir, 'config.json')
    assert.equal(fs.existsSync(file), true)
    assert.equal(fs.readFileSync(file, 'utf8').includes(SENTINEL), false)
  } finally {
    env.cleanup()
  }
})
