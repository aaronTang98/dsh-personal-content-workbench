import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { createTestHost } from '../helpers/create-test-host.mjs'

test('integration: real HTTP host ping + trust fence, snapshot export/restore across restart', async () => {
  const host = await createTestHost({ keepEnv: true })
  let second = null
  try {
    const ping = await host.request('GET', '/content-api/ping')
    assert.equal(ping.status, 200)
    assert.equal(ping.json.data.pong, true)
    assert.equal(ping.json.revision, 0)

    const blocked = await host.request('GET', '/content-api/ping', undefined, { headers: { host: 'evil.example' } })
    assert.equal(blocked.status, 403)
    assert.equal(blocked.json.code, 'bad_origin')

    host.services.db.transaction(() => {
      host.services.db.run('INSERT INTO settings (key, value_json, updated_at) VALUES (?, ?, ?)', 'integration.flag', JSON.stringify('v1'), 1)
    })
    const pingAfterWrite = await host.request('GET', '/content-api/ping')
    assert.equal(pingAfterWrite.json.revision, 1)
    const stored = host.services.snapshot.writeStored({ reason: 'manual' })
    host.services.db.transaction(() => {
      host.services.db.run('UPDATE settings SET value_json = ? WHERE key = ?', JSON.stringify('v2'), 'integration.flag')
    })
    const restored = host.services.snapshot.restore({ snapshotId: stored.id, confirm: true })
    assert.equal(restored.revision, stored.revision + 1)
    assert.equal(host.services.db.get('SELECT value_json FROM settings WHERE key = ?', 'integration.flag').value_json, JSON.stringify('v1'))

    const env = host.env
    const port = host.port
    await host.close()

    second = await createTestHost({
      env,
      keepEnv: true,
      config: { dataDir: env.dataDir },
      envVars: { NODE_ENV: 'test', PCW_DATA_DIR: env.dataDir },
    })
    assert.equal(second.services.db.get('SELECT value_json FROM settings WHERE key = ?', 'integration.flag').value_json, JSON.stringify('v1'))
    assert.equal(second.services.db.getMeta().revision, stored.revision + 1)
    assert.ok(fs.readdirSync(path.join(env.dataDir, 'snapshots')).some((name) => name.startsWith('pre-restore-')))
    assert.equal(second.port === port || second.port > 0, true)
    await second.close()
    second = null
  } finally {
    if (second !== null) await second.close().catch(() => {})
    await host.close().catch(() => {})
    host.env.cleanup()
  }
})
