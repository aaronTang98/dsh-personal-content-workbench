import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { createWorkbench } from '../../src/host/app.js'
import { makeTempEnv } from '../helpers/temp-env.mjs'
import { observeRealProd } from '../helpers/real-prod-guard.mjs'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
const EXPORT = path.join(ROOT, 'scripts/snapshot-export.mjs')
const RESTORE = path.join(ROOT, 'scripts/snapshot-restore.mjs')

function runCli(script, args, env) {
  return spawnSync(process.execPath, [script, ...args], {
    cwd: ROOT,
    encoding: 'utf8',
    env: { ...process.env, HOME: env.homeDir },
  })
}

test('snapshot-export and snapshot-restore CLI roundtrip on a temp dataDir', async () => {
  const env = makeTempEnv()
  try {
    const first = createWorkbenchDirect(env)
    await first.workbench.ready
    first.workbench.services.db.transaction(() => {
      first.workbench.services.db.run('INSERT INTO settings (key, value_json, updated_at) VALUES (?, ?, ?)', 'cli.test', JSON.stringify('original'), 1)
    })
    const snapshotRevision = first.workbench.services.db.getRevision()
    first.workbench.dispose()

    const out = path.join(env.root, 'cli-backup.json')
    const exported = runCli(EXPORT, ['--data-dir', env.dataDir, '--out', out], env)
    assert.equal(exported.status, 0, exported.stderr)
    const exportJson = JSON.parse(exported.stdout)
    assert.equal(exportJson.ok, true)
    assert.equal(exportJson.revision, snapshotRevision)
    const snap = JSON.parse(fs.readFileSync(out, 'utf8'))
    assert.equal(snap.format, 'pcw-snapshot/v1')
    assert.equal(snap.schema_version, 1)
    assert.equal(snap.tables.settings.some((row) => row.key === 'cli.test' && JSON.parse(row.value_json) === 'original'), true)

    // mutate the DB after export
    const second = createWorkbenchDirect(env)
    await second.workbench.ready
    second.workbench.services.db.transaction(() => {
      second.workbench.services.db.run('DELETE FROM settings WHERE key = ?', 'cli.test')
      second.workbench.services.db.run('INSERT INTO settings (key, value_json, updated_at) VALUES (?, ?, ?)', 'cli.extra', JSON.stringify('extra'), 2)
    })
    second.workbench.dispose()

    const denied = runCli(RESTORE, ['--data-dir', env.dataDir, '--in', out], env)
    assert.notEqual(denied.status, 0)
    assert.match(denied.stderr, /--yes/)

    const restored = runCli(RESTORE, ['--data-dir', env.dataDir, '--in', out, '--yes'], env)
    assert.equal(restored.status, 0, restored.stderr)
    const restoreJson = JSON.parse(restored.stdout)
    assert.equal(restoreJson.ok, true)
    assert.equal(restoreJson.revision, snapshotRevision + 1)

    const third = createWorkbenchDirect(env)
    await third.workbench.ready
    try {
      const settings = third.workbench.services.db.query('SELECT key, value_json FROM settings ORDER BY key')
      assert.deepEqual(settings.map((row) => row.key), ['cli.test'])
      assert.equal(third.workbench.services.db.get('SELECT COUNT(*) AS n FROM settings WHERE key = ?', 'cli.extra').n, 0)
      assert.equal(third.workbench.services.db.getMeta().revision, snapshotRevision + 1)
      const restoredEvent = third.workbench.services.db.get('SELECT * FROM events WHERE action = ?', 'snapshot.restored')
      assert.ok(restoredEvent)
      const snapshots = fs.readdirSync(path.join(env.dataDir, 'snapshots')).filter((name) => name.endsWith('.json'))
      assert.ok(snapshots.some((name) => name.startsWith('pre-restore-')))
    } finally {
      third.workbench.dispose()
    }
  } finally {
    env.cleanup()
  }
})

test('snapshot CLI refuses fake production dataDir (HOME=fake home) without --allow-prod and leaves real prod path untouched', () => {
  const env = makeTempEnv()
  const prodDir = env.prodDataDir
  const realProdBefore = observeRealProd()
  try {
    assert.equal(prodDir, path.join(env.homeDir, '.dsh', 'personal-content-workbench'))
    assert.ok(env.homeDir.startsWith('/tmp/'))
    assert.equal(fs.existsSync(prodDir), false)
    // Real environment may already have a production data dir (created outside tests); tests must never change it (asserted below).
    const out = path.join(env.root, 'prod-export.json')
    const exported = runCli(EXPORT, ['--data-dir', prodDir, '--out', out], env)
    assert.notEqual(exported.status, 0)
    assert.match(exported.stderr, /allow-prod/)
    assert.equal(fs.existsSync(out), false)
    assert.equal(fs.existsSync(prodDir), false)

    const fakeBackup = path.join(env.root, 'fake-snapshot.json')
    fs.writeFileSync(fakeBackup, JSON.stringify({ format: 'pcw-snapshot/v1', schema_version: 1, app_version: '0.1.0', revision: 0, created_at: new Date().toISOString(), reason: 'manual', tables: { ideas: [], articles: [], article_versions: [], channels: [], publications: [], confirm_tokens: [], tasks: [], comments: [], events: [], artifacts: [], entity_links: [], settings: [], meta: [] } }))
    const restored = runCli(RESTORE, ['--data-dir', prodDir, '--in', fakeBackup, '--yes'], env)
    assert.notEqual(restored.status, 0)
    assert.match(restored.stderr, /allow-prod/)
    assert.equal(fs.existsSync(prodDir), false)
    assert.deepEqual(observeRealProd(), realProdBefore, 'real production data path metadata must be unchanged')
  } finally {
    env.cleanup()
  }
})

function createWorkbenchDirect(env) {
  return {
    workbench: createWorkbench({
      config: { dataDir: env.dataDir, yuque: { legacyTokenFile: env.legacyTokenFile } },
      deps: { env: { NODE_ENV: 'test', PCW_DATA_DIR: env.dataDir, HOME: env.homeDir }, homeDir: env.homeDir },
    }),
  }
}
