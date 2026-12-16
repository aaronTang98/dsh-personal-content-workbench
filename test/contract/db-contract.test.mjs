import test from 'node:test'
import assert from 'node:assert/strict'
import { makeWorkbench } from '../helpers/make-workbench.mjs'
import { SNAPSHOT_TABLES, SNAPSHOT_FORMAT } from '../../src/host/domain/schema.js'

test('contract: schema constraints (unique keys, partial publications index) and snapshot field contract', async () => {
  const { services, env, cleanup } = await makeWorkbench()
  try {
    const now = 1
    // article_versions UNIQUE(article_id, version_no)
    services.db.transaction(() => {
      services.db.run('INSERT INTO article_versions (id, article_id, version_no, content_hash, source, canonical_json, fetched_at, created_reason) VALUES (?,?,?,?,?,?,?,?)', 'v1', 'a1', 1, 'h1', 'local', '{}', now, 'manual')
    })
    assert.throws(() => {
      services.db.transaction(() => {
        services.db.run('INSERT INTO article_versions (id, article_id, version_no, content_hash, source, canonical_json, fetched_at, created_reason) VALUES (?,?,?,?,?,?,?,?)', 'v2', 'a1', 1, 'h2', 'local', '{}', now, 'manual')
      })
    })
    // confirm_tokens token_hash UNIQUE
    services.db.transaction(() => {
      services.db.run('INSERT INTO confirm_tokens (id, publication_id, gate, token_hash, action_digest, expires_at, created_at) VALUES (?,?,?,?,?,?,?)', 't1', 'p1', 'gate-a', 'hash-1', 'digest', now, now)
    })
    assert.throws(() => {
      services.db.transaction(() => {
        services.db.run('INSERT INTO confirm_tokens (id, publication_id, gate, token_hash, action_digest, expires_at, created_at) VALUES (?,?,?,?,?,?,?)', 't2', 'p2', 'gate-a', 'hash-1', 'digest', now, now)
      })
    })
    // tasks idempotency_key UNIQUE
    services.db.transaction(() => {
      services.db.run('INSERT INTO tasks (id, type, status, idempotency_key, created_at, updated_at) VALUES (?,?,?,?,?,?)', 'task1', 'content', 'open', 'idem-1', now, now)
    })
    assert.throws(() => {
      services.db.transaction(() => {
        services.db.run('INSERT INTO tasks (id, type, status, idempotency_key, created_at, updated_at) VALUES (?,?,?,?,?,?)', 'task2', 'content', 'open', 'idem-1', now, now)
      })
    })
    // publications partial unique index: active duplicate rejected, failed duplicate allowed
    services.db.transaction(() => {
      services.db.run('INSERT INTO publications (id, article_id, version_id, channel_id, status, idempotency_key, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?)', 'p1', 'a1', 'v1', 'site-vitepress', 'pending', 'a1:h1:site-vitepress', now, now)
    })
    assert.throws(() => {
      services.db.transaction(() => {
        services.db.run('INSERT INTO publications (id, article_id, version_id, channel_id, status, idempotency_key, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?)', 'p2', 'a1', 'v1', 'site-vitepress', 'pending', 'a1:h1:site-vitepress', now, now)
      })
    })
    services.db.transaction(() => {
      services.db.run('INSERT INTO publications (id, article_id, version_id, channel_id, status, idempotency_key, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?)', 'p3', 'a1', 'v1', 'site-vitepress', 'failed', 'a1:h1:site-vitepress', now, now)
      services.db.run('INSERT INTO publications (id, article_id, version_id, channel_id, status, idempotency_key, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?)', 'p4', 'a1', 'v1', 'site-vitepress', 'failed', 'a1:h1:site-vitepress', now, now)
    })
    assert.equal(services.db.get('SELECT COUNT(*) AS n FROM publications WHERE status = ?', 'failed').n, 2)
    // entity_links UNIQUE(entity_type, entity_id, url)
    services.db.transaction(() => {
      services.db.run('INSERT INTO entity_links (id, entity_type, entity_id, kind, label, url, created_at) VALUES (?,?,?,?,?,?,?)', 'l1', 'article', 'a1', 'external', 'Orca', 'https://example.com', now)
    })
    assert.throws(() => {
      services.db.transaction(() => {
        services.db.run('INSERT INTO entity_links (id, entity_type, entity_id, kind, label, url, created_at) VALUES (?,?,?,?,?,?,?)', 'l2', 'article', 'a1', 'external', 'Orca2', 'https://example.com', now)
      })
    })
    const channels = services.channels
    const site = channels.find((channel) => channel.id === 'site-vitepress')
    const wechat = channels.find((channel) => channel.id === 'wechat')
    assert.equal(site.capabilities.canUpdate, true)
    assert.deepEqual(site.capabilities.irreversibleActions, ['deploy'])
    assert.equal(wechat.capabilities.note, '仅导出（草稿推送后置）')
    assert.equal(wechat.capabilities.canDraft, false)
    assert.deepEqual(wechat.capabilities.secretKeys, [])

    const snap = services.snapshot.build({ reason: 'manual' })
    assert.equal(snap.format, SNAPSHOT_FORMAT)
    assert.deepEqual(Object.keys(snap.tables).sort(), [...SNAPSHOT_TABLES].sort())
    assert.ok(snap.tables.publications.some((row) => row.id === 'p4'))
    assert.equal(snap.tables.jobs, undefined)
  } finally {
    await cleanup()
    env.cleanup()
  }
})
