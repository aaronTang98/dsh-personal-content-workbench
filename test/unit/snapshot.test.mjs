import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { SNAPSHOT_TABLES, SNAPSHOT_FORMAT } from '../../src/host/domain/schema.js'
import { buildSnapshot, validateSnapshot, listSnapshots, readSnapshotFile, storeSnapshot } from '../../src/host/domain/snapshot.js'
import { makeTempEnv } from '../helpers/temp-env.mjs'
import { makeWorkbench } from '../helpers/make-workbench.mjs'

function seedSampleRows(services) {
  const now = 1797445600000
  services.db.transaction(() => {
    const run = (...args) => services.db.run(...args)
    run('INSERT INTO ideas (id, title, "column", angle, source_refs, visual_note, status, source_row, external_links_json, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?)',
      'idea_1', '选题一', '技术', '角度', '素材', '视觉', 'idea', 'row-1', JSON.stringify([{ id: 'l1', kind: 'external', label: 'Orca', url: 'https://example.com' }]), now, now)
    run('INSERT INTO articles (id, idea_id, title, slug, yuque_doc_id, yuque_url, status, current_version_id, source_hash, channel_overrides, external_links_json, revision, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)',
      'art_1', 'idea_1', '文章一', 'article-1', 'doc-1', 'https://yuque.example/doc-1', 'ready', 'ver_1', 'hash_1', JSON.stringify({ wechat: { title: '短标题' } }), '[]', 3, now, now)
    run('INSERT INTO article_versions (id, article_id, version_no, content_hash, source, word_count, image_manifest_json, canonical_json, gate_meta_json, fetched_at, summary, created_reason) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)',
      'ver_1', 'art_1', 1, 'hash_1', 'yuque', 123, '[]', JSON.stringify({ title: '文章一', body: '正文', meta: {} }), JSON.stringify({ blog: true }), now, '摘要', 'refresh')
    run('INSERT INTO publications (id, article_id, version_id, channel_id, status, idempotency_key, attempt_no, meta_json, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?,?,?)',
      'pub_1', 'art_1', 'ver_1', 'site-vitepress', 'pending', 'art_1:hash_1:site-vitepress', 1, '{}', now, now)
    run('INSERT INTO confirm_tokens (id, publication_id, gate, token_hash, action_digest, expires_at, created_at, actor) VALUES (?,?,?,?,?,?,?,?)',
      'tok_1', 'pub_1', 'gate-a', 'hash-tok-1', 'digest-1', now + 600000, now, 'ui:local')
    run('INSERT INTO tasks (id, type, article_id, channel_ids_json, related_version_id, idempotency_key, title, status, checklist_json, external_links_json, revision, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)',
      'task_1', 'revise', 'art_1', JSON.stringify(['site-vitepress']), 'ver_1', 'revise:art_1:ver_1', '修订任务', 'open', '[]', '[]', 1, now, now)
    run('INSERT INTO comments (id, entity_type, entity_id, author_type, author_id, body, created_at) VALUES (?,?,?,?,?,?,?)',
      'cmt_1', 'article', 'art_1', 'ui', 'local-owner', '评论内容', now)
    run('INSERT INTO events (id, entity_type, entity_id, action, actor_json, payload_json, created_at) VALUES (?,?,?,?,?,?,?)',
      'evt_1', 'article', 'art_1', 'article.created', JSON.stringify({ type: 'ui', id: 'ui:local' }), JSON.stringify({ title: '文章一' }), now)
    run('INSERT INTO artifacts (id, article_id, version_id, channel_id, kind, title, path, url, content_hash, meta_json, created_at) VALUES (?,?,?,?,?,?,?,?,?,?,?)',
      'artf_1', 'art_1', 'ver_1', 'wechat', 'export', '导出', 'exports/wechat/2026-12-17-article-1/index.html', null, 'hash_1', '{}', now)
    run('INSERT INTO entity_links (id, entity_type, entity_id, kind, label, url, created_at) VALUES (?,?,?,?,?,?,?)',
      'link_1', 'article', 'art_1', 'external', 'Orca', 'https://example.com/card', now)
    run('INSERT INTO settings (key, value_json, updated_at) VALUES (?,?,?)',
      'ui.theme', JSON.stringify('light'), now)
    run('INSERT INTO jobs (id, type, payload_json, status, created_at) VALUES (?,?,?,?,?)',
      'job_1', 'prepare', '{}', 'running', now)
  })
  return now
}

function rowsSorted(rows) {
  return rows.map((row) => JSON.stringify(Object.fromEntries(Object.entries(row).sort()))).sort()
}

test('snapshot format pcw-snapshot/v1 is complete, excludes jobs and preserves all table rows', async () => {
  const fixedNow = 1797445600000
  const clock = { now: () => fixedNow, nowIso: () => '2026-12-17T00:00:00.000Z' }
  const { services, env, cleanup } = await makeWorkbench({ deps: { clock } })
  try {
    seedSampleRows(services)
    const snapshot = services.snapshot.build({ reason: 'manual' })
    assert.equal(snapshot.format, SNAPSHOT_FORMAT)
    assert.equal(snapshot.schema_version, 1)
    assert.equal(snapshot.app_version, '0.1.0')
    assert.equal(snapshot.revision, 1)
    assert.equal(snapshot.created_at, '2026-12-17T00:00:00.000Z')
    assert.equal(snapshot.reason, 'manual')
    assert.deepEqual(Object.keys(snapshot.tables).sort(), [...SNAPSHOT_TABLES].sort())
    assert.equal(Object.hasOwn(snapshot.tables, 'jobs'), false)
    assert.equal(snapshot.tables.ideas.length, 1)
    assert.equal(snapshot.tables.ideas[0].column, '技术')
    assert.equal(snapshot.tables.articles[0].channel_overrides, JSON.stringify({ wechat: { title: '短标题' } }))
    assert.equal(snapshot.tables.tasks[0].type, 'revise')
    assert.equal(snapshot.tables.confirm_tokens[0].action_digest, 'digest-1')
    assert.equal(snapshot.tables.meta.length, 1)
    assert.equal(snapshot.tables.meta[0].revision, 1)

    const stored = services.snapshot.writeStored({ reason: 'manual' })
    assert.equal(stored.reason, 'manual')
    assert.equal(fs.existsSync(stored.path), true)
    assert.ok(stored.bytes > 0)
    assert.equal(stored.revision, 1)
    const listed = services.snapshot.list()
    assert.ok(listed.some((item) => item.id === stored.id && item.reason === 'manual' && item.createdAt === '2026-12-17T00:00:00.000Z'))
    const loaded = services.snapshot.read(stored.id)
    assert.equal(loaded.snapshot.revision, 1)
    assert.throws(() => services.snapshot.read('../escape'), (error) => error?.code === 'snapshot_invalid')
  } finally {
    await cleanup()
    env.cleanup()
  }
})

test('export -> restore roundtrip: tables equal snapshot, pre-restore written, jobs/confirm_tokens cleared, revision+1, snapshot.restored event', async () => {
  let now = 1797445600000
  const clock = { now: () => now, nowIso: () => new Date(now).toISOString() }
  const { services, env, cleanup } = await makeWorkbench({ deps: { clock } })
  try {
    seedSampleRows(services)
    const snapshot = services.snapshot.build({ reason: 'manual' })
    const exported = services.snapshot.exportToFile(path.join(env.root, 'backup.json'), { reason: 'manual' })
    assert.equal(exported.bytes > 0, true)
    const manualStoredInitial = services.snapshot.writeStored({ reason: 'manual' })
    assert.equal(manualStoredInitial.revision, snapshot.revision)
    // mutate data after the snapshot
    now += 5000
    services.db.transaction(() => {
      services.db.run('UPDATE ideas SET title = ?, updated_at = ? WHERE id = ?', '被改掉的标题', now, 'idea_1')
      services.db.run('DELETE FROM comments WHERE id = ?', 'cmt_1')
      services.db.run('INSERT INTO settings (key, value_json, updated_at) VALUES (?, ?, ?)', 'extra.after', JSON.stringify('x'), now)
      services.db.run('INSERT INTO jobs (id, type, payload_json, status, created_at) VALUES (?, ?, ?, ?, ?)', 'job_2', 'prepare', '{}', 'running', now)
      services.db.run('INSERT INTO confirm_tokens (id, publication_id, gate, token_hash, action_digest, expires_at, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)', 'tok_2', 'pub_1', 'gate-b', 'hash-tok-2', 'digest-2', now + 1000, now)
    })
    const preRestoreBefore = listSnapshots(services.dirs.snapshotsDir).filter((s) => s.reason === 'pre-restore').length
    const beforeRestoreRevision = services.db.getRevision()
    const beforeRestoreSettings = services.db.query('SELECT * FROM settings ORDER BY key')
    const beforeRestoreMeta = services.db.getMeta()

    // confirm missing rejects without touching DB
    assert.throws(
      () => services.snapshot.restore({ snapshotId: manualStoredInitial.id }),
      (error) => error?.code === 'confirm_required',
    )
    assert.equal(services.db.get('SELECT title FROM ideas WHERE id = ?', 'idea_1').title, '被改掉的标题')

    const restored = services.snapshot.restore({ snapshotId: manualStoredInitial.id, confirm: true })
    assert.equal(restored.revision, snapshot.revision + 1)
    assert.equal(restored.preRestoreSnapshotId !== null, true)
    assert.equal(services.db.getRevision(), snapshot.revision + 1)
    assert.equal(services.db.get('SELECT title FROM ideas WHERE id = ?', 'idea_1').title, '选题一')
    assert.equal(services.db.get('SELECT COUNT(*) AS n FROM comments WHERE id = ?', 'cmt_1').n, 1)
    assert.equal(services.db.get('SELECT COUNT(*) AS n FROM settings WHERE key = ?', 'extra.after').n, 0)
    assert.equal(services.db.get('SELECT COUNT(*) AS n FROM jobs').n, 0)
    assert.equal(services.db.get('SELECT COUNT(*) AS n FROM confirm_tokens').n, 0)

    for (const table of ['ideas', 'articles', 'article_versions', 'channels', 'publications', 'tasks', 'comments', 'artifacts', 'entity_links', 'settings']) {
      const current = services.db.query(`SELECT * FROM "${table}"`)
      assert.deepEqual(rowsSorted(current), rowsSorted(snapshot.tables[table]), `table ${table} must round-trip`)
    }
    const eventsAfter = services.db.query('SELECT id, entity_type, entity_id, action, payload_json FROM events ORDER BY created_at, id')
    const expectedEvents = [...snapshot.tables.events].map((e) => ({ id: e.id, entity_type: e.entity_type, entity_id: e.entity_id, action: e.action, payload_json: e.payload_json }))
    for (const event of expectedEvents) {
      assert.ok(eventsAfter.some((row) => JSON.stringify(row) === JSON.stringify(event)), `snapshot event ${event.id} preserved`)
    }
    const restoredEvent = eventsAfter.find((row) => row.action === 'snapshot.restored')
    assert.ok(restoredEvent, 'snapshot.restored event written')
    assert.equal(JSON.parse(restoredEvent.payload_json).revision, snapshot.revision + 1)

    const preRestoreAfter = listSnapshots(services.dirs.snapshotsDir).filter((s) => s.reason === 'pre-restore').length
    assert.equal(preRestoreAfter, preRestoreBefore + 1)
    const preRestoreFile = listSnapshots(services.dirs.snapshotsDir).find((s) => s.id === restored.preRestoreSnapshotId)
    const preRestoreSnap = readSnapshotFile(preRestoreFile.path)
    assert.equal(preRestoreSnap.reason, 'pre-restore')
    assert.equal(preRestoreSnap.tables.ideas[0].title, '被改掉的标题')
    assert.equal(beforeRestoreRevision, preRestoreSnap.revision)
    assert.deepEqual(rowsSorted(beforeRestoreSettings), rowsSorted(preRestoreSnap.tables.settings))
    assert.equal(beforeRestoreMeta.revision, preRestoreSnap.revision)
  } finally {
    await cleanup()
    env.cleanup()
  }
})

test('retention keeps the newest 10 snapshots across reasons', async () => {
  const env = makeTempEnv()
  let tick = 0
  const base = 1797445600000
  const clock = { now: () => { tick += 1; return base + tick * 1000 }, nowIso: () => new Date(base + tick * 1000).toISOString() }
  const { services, cleanup } = await makeWorkbench({ env, deps: { clock } })
  try {
    const initial = listSnapshots(services.dirs.snapshotsDir)
    assert.equal(initial.length, 1)
    for (let i = 0; i < 12; i += 1) {
      services.snapshot.writeStored({ reason: i % 3 === 0 ? 'startup' : i % 3 === 1 ? 'manual' : 'pre-restore' })
    }
    const listed = listSnapshots(services.dirs.snapshotsDir)
    assert.equal(listed.length, 10)
    assert.equal(listed.some((item) => item.id.startsWith('pre-migrate-')), false, 'oldest pre-migrate snapshot pruned')
    const files = fs.readdirSync(services.dirs.snapshotsDir).filter((name) => name.endsWith('.json'))
    assert.equal(files.length, 10)
  } finally {
    await cleanup()
    env.cleanup()
  }
})

test('snapshot validation rejects wrong format/schema, excluded table and malformed tables', () => {
  const good = {
    format: SNAPSHOT_FORMAT,
    schema_version: 1,
    app_version: '0.1.0',
    revision: 0,
    created_at: '2026-12-17T00:00:00.000Z',
    reason: 'manual',
    tables: Object.fromEntries(SNAPSHOT_TABLES.map((table) => [table, []])),
  }
  assert.equal(validateSnapshot(good), true)
  assert.throws(() => validateSnapshot({ ...good, format: 'other/v1' }), (error) => error?.code === 'snapshot_invalid')
  assert.throws(() => validateSnapshot({ ...good, schema_version: 2 }), (error) => error?.code === 'snapshot_invalid')
  assert.throws(() => validateSnapshot({ ...good, tables: { ...good.tables, jobs: [] } }), (error) => error?.code === 'snapshot_invalid')
  const { meta, ...withoutMeta } = good.tables
  assert.throws(() => validateSnapshot({ ...good, tables: withoutMeta }), (error) => error?.code === 'snapshot_invalid')
  assert.throws(() => validateSnapshot({ ...good, revision: -1 }), (error) => error?.code === 'snapshot_invalid')
  assert.throws(() => buildSnapshot({ conn: null, reason: 'bogus', clock: { nowIso: () => 'x' } }), (error) => error?.code === 'snapshot_invalid')
})
