import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import {
  EVENT_ACTIONS,
  isAllowedEventAction,
  createEventsService,
} from '../../src/host/domain/events.js'
import { createSecretsRegistry } from '../../src/host/domain/redact.js'
import { buildEvidenceHash, computeActionDigest } from '../../src/host/domain/confirm.js'
import { createError } from '../../src/host/shared/errors.js'
import { makeTempEnv } from '../helpers/temp-env.mjs'
import { makeWorkbench } from '../helpers/make-workbench.mjs'

const SENTINEL = 'SENTINEL_EVENT_AUDIT_003'

test('event action whitelist covers §2.7 and rejects unknown actions without DB write', async () => {
  const { services, cleanup } = await makeWorkbench()
  try {
    assert.ok(Array.isArray(EVENT_ACTIONS))
    for (const action of [
      'idea.created', 'idea.updated', 'idea.imported', 'idea.skipped',
      'article.created', 'article.updated', 'article.imported', 'article.status_changed', 'article.yuque_refreshed', 'article.yuque_refresh_failed', 'version.created', 'version.rollback_detected',
      'publication.requested', 'publication.gate_a_challenge_issued', 'publication.gate_a_confirmed', 'publication.gate_a_stage_succeeded', 'publication.gate_a_stage_failed', 'publication.gate_b_challenge_issued', 'publication.gate_b_confirmed', 'publication.cancelled', 'publication.manual_done', 'publication.published', 'publication.failed', 'publication.stale', 'publication.verified',
      'revise.created', 'task.created', 'task.updated', 'task.blocked', 'task.closed',
      'artifact.created', 'job.queued', 'job.started', 'job.succeeded', 'job.failed', 'job.interrupted',
      'channel.configured', 'credential.updated', 'snapshot.exported', 'snapshot.restored', 'comment.created', 'preflight.completed', 'review.completed', 'link.added', 'link.removed',
    ]) {
      assert.equal(isAllowedEventAction(action), true, action)
      assert.ok(EVENT_ACTIONS.includes(action), action)
    }
    assert.equal(isAllowedEventAction('article.deleted'), false)
    assert.equal(isAllowedEventAction('ops.heartbeat'), false)
    assert.equal(isAllowedEventAction(''), false)
    const countBefore = services.db.get('SELECT COUNT(*) AS n FROM events').n
    assert.throws(
      () => services.events.emit({ action: 'article.deleted', entityType: 'article', entityId: 'a1', actor: { type: 'ui', id: 'ui:local' }, payload: {} }),
      (error) => error?.code === 'bad_request' && error?.details?.action === 'article.deleted',
    )
    assert.equal(services.db.get('SELECT COUNT(*) AS n FROM events').n, countBefore)
  } finally {
    await cleanup()
  }
})

test('event emit validates actor shape, strips extra fields, persists payload, and returns DTO', async () => {
  const { services, cleanup } = await makeWorkbench()
  try {
    assert.throws(() => services.events.emit({ action: 'idea.created', entityType: 'idea', entityId: 'i1', actor: { type: 'robot', id: 'x' }, payload: {} }), (error) => error?.code === 'bad_request')
    assert.throws(() => services.events.emit({ action: 'idea.created', entityType: 'idea', entityId: 'i1', actor: { type: 'ui' }, payload: {} }), (error) => error?.code === 'bad_request')
    assert.throws(() => services.events.emit({ action: 'idea.created', entityType: '', entityId: 'i1', actor: { type: 'ui', id: 'ui:local' }, payload: {} }), (error) => error?.code === 'bad_request')
    assert.throws(() => services.events.emit({ action: 'idea.created', entityType: 'idea', entityId: 'i1', actor: { type: 'ui', id: 'ui:local' }, payload: { bad: 10n } }), (error) => error?.code === 'bad_request' || error instanceof TypeError)

    const saved = services.events.emit({
      action: 'idea.created',
      entityType: 'idea',
      entityId: 'idea_1',
      actor: { type: 'ui', id: 'alice', displayName: 'Alice' },
      payload: { title: '选题', column: '技术' },
    })
    assert.equal(saved.action, 'idea.created')
    assert.equal(saved.entityType, 'idea')
    assert.equal(saved.entityId, 'idea_1')
    assert.deepEqual(saved.actor, { type: 'ui', id: 'alice' })
    assert.deepEqual(saved.payload, { title: '选题', column: '技术' })
    assert.ok(saved.id && saved.createdAt > 0)
    const row = services.db.get('SELECT * FROM events WHERE id = ?', saved.id)
    assert.deepEqual(JSON.parse(row.actor_json), { type: 'ui', id: 'alice' })
    assert.deepEqual(JSON.parse(row.payload_json), { title: '选题', column: '技术' })
    assert.equal(services.events.list({ entityType: 'idea', entityId: 'idea_1' }).length, 1)
  } finally {
    await cleanup()
  }
})

test('events auto-redact registered secrets and sensitive patterns in nested payload and actor; token plaintext never persisted', async () => {
  const registry = createSecretsRegistry()
  registry.register(SENTINEL)
  const { services, env, cleanup } = await makeWorkbench({ deps: { secretsRegistry: registry } })
  try {
    const tokenPlain = 'TOKEN_PLAINTEXT_SHOULD_NOT_LEAK_1234567890'
    const saved = services.events.emit({
      action: 'credential.updated',
      entityType: 'credentials',
      entityId: 'yuque.token',
      actor: { type: 'agent', id: `agent-${SENTINEL}` },
      payload: {
        note: `提前 ${SENTINEL} access_token=abc123 X-Auth-Token: ttt secret=shh Authorization: Bearer zzz`,
        token: tokenPlain,
        nested: { list: [`raw ${SENTINEL}`, { secretValue: tokenPlain, ok: 1 }] },
      },
    })
    const serialized = JSON.stringify(saved)
    for (const secret of [SENTINEL, tokenPlain, 'abc123', 'X-Auth-Token: ttt', 'secret=shh', 'zzz']) {
      assert.equal(serialized.includes(secret), false, `event DTO must not contain ${secret}`)
    }
    assert.equal(saved.payload.note.includes('[REDACTED]'), true)
    assert.equal(saved.payload.token, '[REDACTED]')
    assert.equal(saved.actor.id.includes(SENTINEL), false)
    const row = services.db.get('SELECT * FROM events WHERE id = ?', saved.id)
    const dbSerialized = row.payload_json + row.actor_json
    for (const secret of [SENTINEL, tokenPlain, 'abc123', 'X-Auth-Token: ttt', 'secret=shh', 'zzz']) {
      assert.equal(dbSerialized.includes(secret), false, `DB event must not contain ${secret}`)
    }
    // raw DB file scan (WAL may hold current pages; check main + wal + shm)
    for (const name of fs.readdirSync(env.dataDir).filter((file) => file.startsWith('workbench.db'))) {
      const bytes = fs.readFileSync(path.join(env.dataDir, name))
      assert.equal(bytes.includes(Buffer.from(SENTINEL)), false, `${name} must not contain sentinel`)
      assert.equal(bytes.includes(Buffer.from(tokenPlain)), false, `${name} must not contain token plaintext`)
    }
  } finally {
    await cleanup()
  }
})

test('domain services write real events through workbench events service and emit snapshot-restored style audit shape', async () => {
  const { services, cleanup } = await makeWorkbench()
  try {
    const idea = services.ideas.create({ title: '事件写入', column: '技术' })
    const article = services.articles.create({ title: '事件文章', slug: 'event' })
    const link = services.links.add({ entityType: 'article', entityId: article.id, kind: 'external', label: '参考', url: 'https://example.com/e' })
    services.links.removeById(link.id)
    const rows = services.db.query('SELECT * FROM events ORDER BY rowid ASC')
    const actions = rows.map((row) => row.action)
    assert.ok(actions.includes('idea.created'))
    assert.ok(actions.includes('article.created'))
    assert.ok(actions.includes('link.added'))
    assert.ok(actions.includes('link.removed'))
    for (const row of rows) {
      const actor = JSON.parse(row.actor_json)
      assert.equal(actor.type, 'ui')
      assert.equal(actor.id, 'ui:local')
    }
    // version refresh failure writes article.yuque_refresh_failed through events service
    services.articles.updateStatus(article.id, { to: 'drafting' }).catch?.(() => {})
    await assert.rejects(
      () => services.versions.refresh({ articleId: article.id, fetchDocument: async () => { throw createError('external_auth', 'bad token') } }),
      (error) => error?.code === 'external_auth',
    )
    const failed = services.db.get("SELECT * FROM events WHERE action = 'article.yuque_refresh_failed'")
    assert.ok(failed)
    assert.equal(JSON.parse(failed.payload_json).code, 'external_auth')
  } finally {
    await cleanup()
  }
})

test('buildEvidenceHash is sensitive to every evidence field; computeActionDigest binds gate/options/evidence', () => {
  const base = {
    contentHash: 'a'.repeat(64),
    commitBefore: '1111111111111111111111111111111111111111',
    commitAfter: '2222222222222222222222222222222222222222',
    changedFiles: ['docs/ai/post.md'],
    artifactPaths: ['.vitepress/dist/ai/2026-12-15-slug.html'],
  }
  const baseHash = buildEvidenceHash(base)
  assert.match(baseHash, /^[0-9a-f]{64}$/)
  assert.equal(buildEvidenceHash({ ...base, changedFiles: [...base.changedFiles] }), baseHash)
  assert.notEqual(buildEvidenceHash({ ...base, contentHash: 'b'.repeat(64) }), baseHash)
  assert.notEqual(buildEvidenceHash({ ...base, commitBefore: '3'.repeat(40) }), baseHash)
  assert.notEqual(buildEvidenceHash({ ...base, commitAfter: '4'.repeat(40) }), baseHash)
  assert.notEqual(buildEvidenceHash({ ...base, changedFiles: ['docs/ai/post.md', 'docs/ai/other.md'] }), baseHash)
  assert.notEqual(buildEvidenceHash({ ...base, artifactPaths: ['.vitepress/dist/ai/other.html'] }), baseHash)

  const actionBase = {
    publicationId: 'pub_1', articleId: 'art_1', versionId: 'ver_1', contentHash: 'a'.repeat(64),
    channelId: 'site-vitepress', adapterId: 'site-vitepress', gate: 'A', options: { mode: 'site' },
  }
  const a = computeActionDigest(actionBase)
  assert.match(a, /^[0-9a-f]{64}$/)
  assert.equal(computeActionDigest({ ...actionBase, options: { mode: 'site' } }), a)
  for (const [key, value] of [
    ['publicationId', 'pub_2'], ['articleId', 'art_2'], ['versionId', 'ver_2'], ['contentHash', 'b'.repeat(64)],
    ['channelId', 'wechat'], ['adapterId', 'wechat'], ['gate', 'B'], ['options', { mode: 'other' }],
  ]) {
    assert.notEqual(computeActionDigest({ ...actionBase, [key]: value }), a, key)
  }
  const gateBBase = { ...actionBase, gate: 'B', buildEvidenceHash: baseHash }
  const b = computeActionDigest(gateBBase)
  assert.notEqual(b, computeActionDigest({ ...actionBase, gate: 'B' }))
  assert.notEqual(computeActionDigest({ ...gateBBase, buildEvidenceHash: 'c'.repeat(64) }), b)
})
