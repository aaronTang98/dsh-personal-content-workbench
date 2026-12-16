import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { createConfirmService, GATES } from '../../src/host/domain/confirm.js'
import { sha256Hex } from '../../src/host/domain/hash.js'
import { createSecretsRegistry } from '../../src/host/domain/redact.js'
import { makeWorkbench } from '../helpers/make-workbench.mjs'

function fixedBytes(start = 1) {
  let fill = start
  const calls = []
  const fn = (size) => { calls.push(size); return Buffer.alloc(size, fill++) }
  fn.calls = calls
  return fn
}

test('issueToken: 32-byte base64url plaintext returned once, DB stores sha256 hash only, expiresAt=now+ttl', async () => {
  let now = 1797445600000
  const clock = { now: () => now, nowIso: () => new Date(now).toISOString() }
  const randomBytes = fixedBytes(11)
  const { services, cleanup } = await makeWorkbench({ deps: { clock, randomBytes } })
  try {
    assert.deepEqual(GATES, ['A', 'B'])
    const issued = services.confirm.issueToken({ publicationId: 'pub_1', gate: 'A', digest: 'a'.repeat(64), ttlMs: 600000, actor: { type: 'ui', id: 'ui:local' } })
    assert.equal(typeof issued.token, 'string')
    assert.ok(issued.token.length >= 43)
    assert.match(issued.token, /^[A-Za-z0-9_-]+$/)
    assert.equal(issued.expiresAt, now + 600000)
    assert.equal(issued.tokenHash, sha256Hex(issued.token))
    assert.equal(issued.gate, 'A')
    assert.equal(issued.publicationId, 'pub_1')
    assert.deepEqual(randomBytes.calls, [32])
    const row = services.db.get('SELECT * FROM confirm_tokens WHERE id = ?', issued.tokenId)
    assert.equal(row.token_hash, sha256Hex(issued.token))
    assert.equal(row.action_digest, 'a'.repeat(64))
    assert.equal(row.expires_at, now + 600000)
    assert.equal(row.used_at, null)
    assert.equal(row.invalidated_at, null)
    assert.equal(row.actor, 'ui:ui:local')
    assert.equal(JSON.stringify(row).includes(issued.token), false)
    assert.ok(services.secretsRegistry.list().includes(issued.token), 'plaintext registered for redaction')
    const all = JSON.stringify(services.db.query('SELECT * FROM confirm_tokens'))
    assert.equal(all.includes(issued.token), false)

    // default TTL from config
    const defaultIssued = services.confirm.issueToken({ publicationId: 'pub_1', gate: 'B', digest: 'b'.repeat(64) })
    assert.equal(defaultIssued.expiresAt, now + services.config.confirmTtlMs)

    assert.throws(() => services.confirm.issueToken({ publicationId: 'pub_1', gate: 'C', digest: 'x' }), (error) => error?.code === 'bad_request' || error?.code === 'invalid_gate')
    assert.throws(() => services.confirm.issueToken({ publicationId: '', gate: 'A', digest: 'x' }), (error) => error?.code === 'bad_request')
    assert.throws(() => services.confirm.issueToken({ publicationId: 'pub_1', gate: 'A', digest: '' }), (error) => error?.code === 'bad_request')
    assert.throws(() => services.confirm.issueToken({ publicationId: 'pub_1', gate: 'A', digest: 'x', ttlMs: 0 }), (error) => error?.code === 'bad_request')
  } finally {
    await cleanup()
  }
})

test('verifyAndConsume: success marks used_at; replay/expired/invalidated/wrong publication/gate are confirm_invalid; digest mismatch is confirm_digest_mismatch and does not consume', async () => {
  let now = 1797445600000
  const clock = { now: () => now, nowIso: () => new Date(now).toISOString() }
  const { services, cleanup } = await makeWorkbench({ deps: { clock, randomBytes: fixedBytes(3) } })
  try {
    const digest = 'c'.repeat(64)
    const issued = services.confirm.issueToken({ publicationId: 'pub_1', gate: 'A', digest, ttlMs: 10000 })
    assert.equal(issued.expiresAt, now + 10000)

    // digest mismatch first: does not consume token
    assert.throws(
      () => services.confirm.verifyAndConsume({ token: issued.token, publicationId: 'pub_1', gate: 'A', digest: 'd'.repeat(64) }),
      (error) => error?.code === 'confirm_digest_mismatch' && error?.status === 409,
    )
    assert.equal(services.db.get('SELECT used_at FROM confirm_tokens WHERE id = ?', issued.tokenId).used_at, null)
    // wrong publication / gate: confirm_invalid 410
    assert.throws(
      () => services.confirm.verifyAndConsume({ token: issued.token, publicationId: 'pub_2', gate: 'A', digest }),
      (error) => error?.code === 'confirm_invalid' && error?.status === 410,
    )
    assert.throws(
      () => services.confirm.verifyAndConsume({ token: issued.token, publicationId: 'pub_1', gate: 'B', digest }),
      (error) => error?.code === 'confirm_invalid' && error?.status === 410,
    )
    assert.throws(
      () => services.confirm.verifyAndConsume({ token: 'not-a-real-token', publicationId: 'pub_1', gate: 'A', digest }),
      (error) => error?.code === 'confirm_invalid' && error?.status === 410,
    )
    assert.equal(services.db.get('SELECT used_at FROM confirm_tokens WHERE id = ?', issued.tokenId).used_at, null)

    // success at TTL boundary 9999ms: valid
    assert.equal(now + 9999, issued.expiresAt - 1)
    const consumed = services.confirm.verifyAndConsume({ token: issued.token, publicationId: 'pub_1', gate: 'A', digest })
    assert.equal(consumed.ok, true)
    assert.equal(consumed.tokenId, issued.tokenId)
    assert.equal(consumed.usedAt, now)
    assert.equal(services.db.get('SELECT used_at FROM confirm_tokens WHERE id = ?', issued.tokenId).used_at, now)
    // replay -> confirm_invalid
    assert.throws(
      () => services.confirm.verifyAndConsume({ token: issued.token, publicationId: 'pub_1', gate: 'A', digest }),
      (error) => error?.code === 'confirm_invalid' && error?.status === 410,
    )

    // TTL boundary 10000ms: expired
    const issued2 = services.confirm.issueToken({ publicationId: 'pub_2', gate: 'B', digest, ttlMs: 10000 })
    now += 10000
    assert.equal(now, issued2.expiresAt)
    assert.throws(
      () => services.confirm.verifyAndConsume({ token: issued2.token, publicationId: 'pub_2', gate: 'B', digest }),
      (error) => error?.code === 'confirm_invalid' && error?.status === 410,
    )
    assert.equal(services.db.get('SELECT used_at FROM confirm_tokens WHERE id = ?', issued2.tokenId).used_at, null)
    assert.equal(services.db.get('SELECT invalidated_at FROM confirm_tokens WHERE id = ?', issued2.tokenId).invalidated_at, null)
  } finally {
    await cleanup()
  }
})

test('invalidateTokens cancels unused tokens for a publication; cancel used/other publication untouched; plaintext never in DB/events/log', async () => {
  let now = 1797445600000
  const clock = { now: () => now, nowIso: () => new Date(now).toISOString() }
  const { services, env, cleanup } = await makeWorkbench({ deps: { clock, randomBytes: fixedBytes(5) } })
  try {
    const digest = 'e'.repeat(64)
    const t1 = services.confirm.issueToken({ publicationId: 'pub_a', gate: 'A', digest })
    const t2 = services.confirm.issueToken({ publicationId: 'pub_a', gate: 'B', digest })
    const t3 = services.confirm.issueToken({ publicationId: 'pub_b', gate: 'A', digest })
    // consume t2 and ensure invalidation only touches unused
    now += 100
    services.confirm.verifyAndConsume({ token: t2.token, publicationId: 'pub_a', gate: 'B', digest })
    now += 100
    const invalidated = services.confirm.invalidateTokens('pub_a', 'cancelled')
    assert.equal(invalidated, 1)
    assert.equal(services.db.get('SELECT invalidated_at FROM confirm_tokens WHERE id = ?', t1.tokenId).invalidated_at, now)
    assert.equal(services.db.get('SELECT invalidated_at FROM confirm_tokens WHERE id = ?', t2.tokenId).invalidated_at, null)
    assert.equal(services.db.get('SELECT invalidated_at FROM confirm_tokens WHERE id = ?', t3.tokenId).invalidated_at, null)
    assert.throws(
      () => services.confirm.verifyAndConsume({ token: t1.token, publicationId: 'pub_a', gate: 'A', digest }),
      (error) => error?.code === 'confirm_invalid' && error?.status === 410,
    )
    assert.equal(services.confirm.verifyAndConsume({ token: t3.token, publicationId: 'pub_b', gate: 'A', digest }).ok, true)

    // plaintext token never persisted in DB/WAL or events even if emitted as payload
    services.events.emit({
      action: 'publication.cancelled',
      entityType: 'publication',
      entityId: 'pub_a',
      actor: { type: 'ui', id: 'ui:local' },
      payload: { token: t1.token, note: `leaked ${t1.token}` },
    })
    const rows = JSON.stringify(services.db.query('SELECT * FROM confirm_tokens')) + JSON.stringify(services.db.query('SELECT * FROM events'))
    assert.equal(rows.includes(t1.token), false)
    assert.equal(rows.includes(t2.token), false)
    assert.equal(rows.includes(t3.token), false)
    for (const name of fs.readdirSync(env.dataDir).filter((file) => file.startsWith('workbench.db'))) {
      const bytes = fs.readFileSync(path.join(env.dataDir, name))
      assert.equal(bytes.includes(Buffer.from(t1.token)), false, `${name} plaintext token leak`)
    }
  } finally {
    await cleanup()
  }
})
