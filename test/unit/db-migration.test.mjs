import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { createWorkbench } from '../../src/host/app.js'
import { PHASE1_TABLES, DEFAULT_CHANNELS } from '../../src/host/domain/schema.js'
import { listTables, readSchemaVersion } from '../../src/host/domain/db.js'
import { listSnapshots } from '../../src/host/domain/snapshot.js'
import { makeTempEnv } from '../helpers/temp-env.mjs'
import { makeWorkbench } from '../helpers/make-workbench.mjs'

function columnsOf(db, table) {
  return db.prepare(`PRAGMA table_info("${table}")`).all().map((row) => row.name)
}

test('fresh workbench creates all Phase 1 tables, pragmas, meta row, channel seeds and pre-migrate snapshot', async () => {
  const { services, env, cleanup } = await makeWorkbench()
  try {
    const tables = listTables(services.db.connection)
    for (const table of PHASE1_TABLES) assert.ok(tables.includes(table), `missing table ${table}`)

    const mustHaveColumns = {
      ideas: ['id', 'title', 'column', 'angle', 'source_refs', 'visual_note', 'status', 'source_row', 'external_links_json', 'created_at', 'updated_at', 'deleted_at'],
      articles: ['id', 'idea_id', 'title', 'slug', 'yuque_doc_id', 'yuque_space', 'yuque_url', 'local_path', 'canonical_url', 'status', 'current_version_id', 'source_hash', 'last_synced_at', 'yuque_updated_at', 'channel_overrides', 'external_links_json', 'revision', 'created_at', 'updated_at', 'deleted_at'],
      article_versions: ['id', 'article_id', 'version_no', 'content_hash', 'source', 'yuque_updated_at', 'word_count', 'image_manifest_json', 'canonical_json', 'gate_meta_json', 'fetched_at', 'summary', 'created_reason'],
      channels: ['id', 'adapter_id', 'name', 'enabled', 'config_json', 'capabilities_json', 'capabilities_verified_at', 'created_at', 'updated_at'],
      publications: ['id', 'article_id', 'version_id', 'channel_id', 'status', 'idempotency_key', 'attempt_no', 'gate_a_confirm_by', 'gate_a_confirmed_at', 'gate_b_confirm_by', 'gate_b_confirmed_at', 'gate_a_result_json', 'gate_b_requested_at', 'target_url', 'external_id', 'deploy_sha', 'verify_http_status', 'verify_at', 'confirm_by', 'confirmed_at', 'manual_published_by', 'published_at', 'error', 'outcome_unknown', 'stale_at', 'stale_to_version_id', 'meta_json', 'created_at', 'updated_at'],
      confirm_tokens: ['id', 'publication_id', 'gate', 'token_hash', 'action_digest', 'expires_at', 'used_at', 'invalidated_at', 'created_at', 'actor'],
      tasks: ['id', 'type', 'article_id', 'idea_id', 'channel_ids_json', 'related_version_id', 'from_version_id', 'idempotency_key', 'title', 'status', 'owner', 'checklist_json', 'blocked_reason', 'external_links_json', 'due_at', 'revision', 'created_at', 'updated_at', 'closed_at'],
      comments: ['id', 'entity_type', 'entity_id', 'author_type', 'author_id', 'body', 'created_at'],
      events: ['id', 'entity_type', 'entity_id', 'action', 'actor_json', 'payload_json', 'created_at'],
      artifacts: ['id', 'article_id', 'version_id', 'channel_id', 'kind', 'title', 'path', 'url', 'content_hash', 'meta_json', 'created_at'],
      entity_links: ['id', 'entity_type', 'entity_id', 'kind', 'label', 'url', 'created_at'],
      settings: ['key', 'value_json', 'updated_at'],
      jobs: ['id', 'type', 'payload_json', 'status', 'progress', 'log_path', 'result_json', 'error', 'publication_id', 'article_id', 'idempotency_key', 'created_at', 'started_at', 'finished_at'],
      meta: ['schema_version', 'revision', 'last_snapshot_revision', 'install_id', 'updated_at'],
    }
    for (const [table, columns] of Object.entries(mustHaveColumns)) {
      const actual = columnsOf(services.db.connection, table)
      for (const column of columns) assert.ok(actual.includes(column), `${table} missing column ${column}`)
    }

    const journal = services.db.connection.prepare('PRAGMA journal_mode').get()
    assert.equal(String(journal.journal_mode).toLowerCase(), 'wal')
    assert.equal(Number(services.db.connection.prepare('PRAGMA busy_timeout').get().timeout), 5000)
    assert.equal(Number(services.db.connection.prepare('PRAGMA foreign_keys').get().foreign_keys), 1)

    const meta = services.db.getMeta()
    assert.deepEqual(
      { schemaVersion: meta.schemaVersion, revision: meta.revision, lastSnapshotRevision: meta.lastSnapshotRevision },
      { schemaVersion: 1, revision: 0, lastSnapshotRevision: 0 },
    )
    assert.equal(typeof meta.installId, 'string')
    assert.ok(meta.installId.length > 0)

    const channels = services.db.query('SELECT id, adapter_id, capabilities_json FROM channels ORDER BY id')
    assert.deepEqual(channels.map((row) => row.id).sort(), ['generic', 'jianshu', 'site-vitepress', 'wechat'])
    const wechat = channels.find((row) => row.id === 'wechat')
    const wechatCaps = JSON.parse(wechat.capabilities_json)
    assert.equal(wechat.adapter_id, 'wechat')
    assert.equal(wechatCaps.canDraft, false)
    assert.equal(wechatCaps.draftPushImplemented, false)
    assert.deepEqual(wechatCaps.secretKeys, [])
    assert.equal(wechatCaps.tier, 'export')
    assert.equal(wechatCaps.note, '仅导出（草稿推送后置）')
    assert.equal(services.channels.length, 4)
    const site = services.channels.find((channel) => channel.id === 'site-vitepress')
    assert.equal(site.adapterId, 'site-vitepress')
    assert.equal(site.capabilities.tier, 'auto')
    assert.equal(site.capabilities.canPublish, true)
    assert.equal(site.capabilities.canUpdate, true)
    assert.deepEqual(site.capabilities.irreversibleActions, ['deploy'])
    assert.equal(site.capabilities.draftPushImplemented, false)

    const snapshots = listSnapshots(services.dirs.snapshotsDir)
    assert.equal(snapshots.length, 1)
    assert.equal(snapshots[0].reason, 'pre-migrate')
    assert.match(snapshots[0].fileName, /^pre-migrate-v0-.+\.json$/)
  } finally {
    await cleanup()
    env.cleanup()
  }
})

test('migration is idempotent on reopen: data preserved, no duplicate seeds, no new pre-migrate snapshot', async () => {
  const env = makeTempEnv()
  try {
    const first = createWorkbench({ config: { dataDir: env.dataDir, yuque: { legacyTokenFile: env.legacyTokenFile } }, deps: { env: { NODE_ENV: 'test', PCW_DATA_DIR: env.dataDir, HOME: env.homeDir }, homeDir: env.homeDir } })
    await first.ready
    first.services.db.transaction(() => {
      first.services.db.run('INSERT INTO settings (key, value_json, updated_at) VALUES (?, ?, ?)', 'ui.lastView', JSON.stringify('overview'), 100)
    })
    const before = listSnapshots(first.services.dirs.snapshotsDir).map((item) => item.fileName)
    first.dispose()

    const second = createWorkbench({ config: { dataDir: env.dataDir, yuque: { legacyTokenFile: env.legacyTokenFile } }, deps: { env: { NODE_ENV: 'test', PCW_DATA_DIR: env.dataDir, HOME: env.homeDir }, homeDir: env.homeDir } })
    await second.ready
    try {
      const row = second.services.db.get('SELECT value_json FROM settings WHERE key = ?', 'ui.lastView')
      assert.equal(row.value_json, JSON.stringify('overview'))
      assert.equal(second.services.db.get('SELECT COUNT(*) AS n FROM channels').n, 4)
      assert.equal(second.services.db.getMeta().schemaVersion, 1)
      assert.equal(second.services.db.getMeta().revision, 1)
      const after = listSnapshots(second.services.dirs.snapshotsDir).map((item) => item.fileName)
      const preMigrate = after.filter((name) => name.startsWith('pre-migrate-'))
      assert.equal(preMigrate.length, 1)
      assert.deepEqual(preMigrate, before.filter((name) => name.startsWith('pre-migrate-')))
    } finally {
      second.dispose()
    }
  } finally {
    env.cleanup()
  }
})

test('write transaction bumps meta.revision with clock; rollback leaves revision and rows unchanged', async () => {
  const fixedNow = 1797445600000
  const clock = { now: () => fixedNow, nowIso: () => new Date(fixedNow).toISOString() }
  const { services, cleanup } = await makeWorkbench({ deps: { clock } })
  try {
    assert.equal(services.db.getMeta().revision, 0)
    services.db.transaction(() => {
      services.db.run('INSERT INTO settings (key, value_json, updated_at) VALUES (?, ?, ?)', 'a', JSON.stringify(1), fixedNow)
    })
    let meta = services.db.getMeta()
    assert.equal(meta.revision, 1)
    assert.equal(meta.updatedAt, fixedNow)

    assert.throws(() => {
      services.db.transaction(() => {
        services.db.run('INSERT INTO settings (key, value_json, updated_at) VALUES (?, ?, ?)', 'b', JSON.stringify(2), fixedNow)
        throw new Error('boom')
      })
    }, /boom/)
    meta = services.db.getMeta()
    assert.equal(meta.revision, 1)
    assert.equal(services.db.get('SELECT COUNT(*) AS n FROM settings').n, 1)
    assert.equal(services.db.get('SELECT COUNT(*) AS n FROM settings WHERE key = ?', 'b').n, 0)
  } finally {
    await cleanup()
  }
})

test('startup snapshot is written only when meta.revision != last_snapshot_revision and is idempotent', async () => {
  const env = makeTempEnv()
  const steps = [1000, 2000, 3000, 4000]
  let index = 0
  const clock = { now: () => steps[Math.min(index, steps.length - 1)], nowIso: () => new Date(steps[Math.min(index, steps.length - 1)]).toISOString() }
  const open = () => {
    const wb = createWorkbench({
      config: { dataDir: env.dataDir, yuque: { legacyTokenFile: env.legacyTokenFile } },
      deps: { env: { NODE_ENV: 'test', PCW_DATA_DIR: env.dataDir, HOME: env.homeDir }, homeDir: env.homeDir, clock },
    })
    return wb
  }
  try {
    const wb1 = open()
    await wb1.ready
    assert.equal(listSnapshots(wb1.services.dirs.snapshotsDir).filter((s) => s.reason === 'startup').length, 0)
    wb1.services.db.transaction(() => {
      wb1.services.db.run('INSERT INTO settings (key, value_json, updated_at) VALUES (?, ?, ?)', 'startup-probe', JSON.stringify(true), 1)
    })
    wb1.dispose()

    index = 1
    const wb2 = open()
    await wb2.ready
    const afterSecond = listSnapshots(wb2.services.dirs.snapshotsDir)
    assert.equal(afterSecond.filter((s) => s.reason === 'startup').length, 1)
    assert.equal(wb2.services.db.getMeta().revision, 1)
    assert.equal(wb2.services.db.getMeta().lastSnapshotRevision, 1)
    assert.equal(wb2.services.startupSnapshot?.reason, 'startup')
    wb2.dispose()

    index = 2
    const wb3 = open()
    await wb3.ready
    const startupCount = listSnapshots(wb3.services.dirs.snapshotsDir).filter((s) => s.reason === 'startup').length
    assert.equal(startupCount, 1)
    assert.equal(wb3.services.startupSnapshot, null)
    wb3.dispose()
  } finally {
    env.cleanup()
  }
})

test('migration guard: corrupt migration script fails startup and leaves original DB unchanged (negative control)', async () => {
  const env = makeTempEnv()
  try {
    const first = createWorkbench({ config: { dataDir: env.dataDir, yuque: { legacyTokenFile: env.legacyTokenFile } }, deps: { env: { NODE_ENV: 'test', PCW_DATA_DIR: env.dataDir, HOME: env.homeDir }, homeDir: env.homeDir } })
    await first.ready
    first.services.db.transaction(() => {
      first.services.db.run('INSERT INTO settings (key, value_json, updated_at) VALUES (?, ?, ?)', 'keep-me', JSON.stringify('original'), 123)
    })
    const metaBefore = first.services.db.getMeta()
    first.dispose()

    const brokenDir = path.join(env.root, 'broken-migrations')
    fs.mkdirSync(brokenDir, { recursive: true })
    const realMigrations = path.join(process.cwd(), 'src/host/domain/migrations')
    for (const name of fs.readdirSync(realMigrations)) {
      if (name.endsWith('.sql')) fs.copyFileSync(path.join(realMigrations, name), path.join(brokenDir, name))
    }
    fs.writeFileSync(path.join(brokenDir, '002_broken.sql'), 'CREATE TABLE broken_table (\n  id TEXT PRIMARY KEY\n')
    const broken = createWorkbench({
      config: { dataDir: env.dataDir, yuque: { legacyTokenFile: env.legacyTokenFile } },
      deps: { env: { NODE_ENV: 'test', PCW_DATA_DIR: env.dataDir, HOME: env.homeDir }, homeDir: env.homeDir, migrationsDir: brokenDir },
    })
    await assert.rejects(broken.ready, (error) => error?.code === 'migration_failed')
    assert.ok(broken.services.initError)
    broken.dispose()

    const conn = new DatabaseSync(path.join(env.dataDir, 'workbench.db'))
    try {
      assert.equal(readSchemaVersion(conn), 1)
      const tables = listTables(conn)
      assert.ok(!tables.includes('broken_table'))
      const row = conn.prepare('SELECT value_json FROM settings WHERE key = ?').get('keep-me')
      assert.equal(row.value_json, JSON.stringify('original'))
      const meta = conn.prepare('SELECT revision, schema_version FROM meta').get()
      assert.equal(Number(meta.revision), metaBefore.revision)
      assert.equal(Number(meta.schema_version), metaBefore.schemaVersion)
    } finally {
      conn.close()
    }
  } finally {
    env.cleanup()
  }
})

test('channels seed can be overridden through deps.channels and leftover defaults are not written', async () => {
  const custom = [{ id: 'stub-channel', adapter_id: 'stub-adapter', name: 'Stub', capabilities: { tier: 'export', secretKeys: [], canDraft: false } }]
  const { services, cleanup } = await makeWorkbench({ deps: { channels: custom } })
  try {
    assert.equal(services.channels.length, 1)
    assert.equal(services.channels[0].id, 'stub-channel')
    assert.equal(services.channels[0].adapterId, 'stub-adapter')
    assert.equal(DEFAULT_CHANNELS.length, 4)
  } finally {
    await cleanup()
  }
})
