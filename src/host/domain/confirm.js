import crypto from 'node:crypto'
import { createError } from '../shared/errors.js'
import { canonicalJson, sha256Hex } from './hash.js'
import { actorString, normalizeActor } from './actors.js'

export const GATES = ['A', 'B']
export const DEFAULT_CONFIRM_TTL_MS = 600000
export const TOKEN_BYTES = 32

export function buildEvidenceHash(evidence = {}) {
  const value = {
    contentHash: evidence.contentHash ?? null,
    commitBefore: evidence.commitBefore ?? null,
    commitAfter: evidence.commitAfter ?? null,
    changedFiles: Array.isArray(evidence.changedFiles) ? evidence.changedFiles : [],
    artifactPaths: Array.isArray(evidence.artifactPaths) ? evidence.artifactPaths : [],
  }
  return sha256Hex(canonicalJson(value))
}

export function computeActionDigest(input = {}) {
  const body = {
    v: 1,
    publicationId: input.publicationId ?? null,
    articleId: input.articleId ?? null,
    versionId: input.versionId ?? null,
    contentHash: input.contentHash ?? null,
    channelId: input.channelId ?? null,
    adapterId: input.adapterId ?? null,
    gate: input.gate ?? null,
    options: input.options ?? {},
  }
  if (input.buildEvidenceHash !== undefined) body.buildEvidenceHash = input.buildEvidenceHash
  return sha256Hex(canonicalJson(body))
}

export function createConfirmService({ db, clock, ids, randomBytes, config, secretsRegistry } = {}) {
  const now = () => (clock?.now ? clock.now() : Date.now())
  const nextId = (prefix = 'token') => (ids?.next ? ids.next(prefix) : `${prefix}_${Math.random().toString(36).slice(2, 10)}`)
  const makeRandomBytes = typeof randomBytes === 'function' ? randomBytes : crypto.randomBytes
  const defaultTtl = Number.isFinite(config?.confirmTtlMs) && config.confirmTtlMs > 0 ? config.confirmTtlMs : DEFAULT_CONFIRM_TTL_MS

  function issueToken({ publicationId, gate, digest, ttlMs, actor } = {}) {
    if (typeof publicationId !== 'string' || publicationId.trim().length === 0) {
      throw createError('bad_request', 'publicationId 必填', { field: 'publicationId' })
    }
    if (!GATES.includes(gate)) {
      throw createError('bad_request', `确认门非法（仅允许 A|B）：${String(gate)}`, { field: 'gate' })
    }
    if (typeof digest !== 'string' || digest.trim().length === 0) {
      throw createError('bad_request', 'action digest 必填', { field: 'digest' })
    }
    const ttl = ttlMs === undefined || ttlMs === null ? defaultTtl : Number(ttlMs)
    if (!Number.isFinite(ttl) || ttl <= 0) throw createError('bad_request', 'ttlMs 必须是正数', { field: 'ttlMs' })
    const normalizedActor = actor === undefined || actor === null ? null : normalizeActor(actor)
    const random = makeRandomBytes(TOKEN_BYTES)
    const token = Buffer.from(random.buffer, random.byteOffset, random.byteLength).toString('base64url')
    const tokenHash = sha256Hex(token)
    const id = nextId('token')
    const createdAt = now()
    const expiresAt = createdAt + ttl
    db.run(
      'INSERT INTO confirm_tokens (id, publication_id, gate, token_hash, action_digest, expires_at, used_at, invalidated_at, created_at, actor) VALUES (?,?,?,?,?,?,?,?,?,?)',
      id, publicationId.trim(), gate, tokenHash, digest, expiresAt, null, null, createdAt, actorString(normalizedActor),
    )
    if (secretsRegistry && typeof secretsRegistry.register === 'function') secretsRegistry.register(token)
    return {
      token,
      tokenHash,
      tokenId: id,
      publicationId: publicationId.trim(),
      gate,
      digest,
      actionDigest: digest,
      expiresAt,
      createdAt,
      actor: normalizedActor,
    }
  }

  function verifyAndConsume(inputOrToken, maybeOptions = {}) {
    const input = typeof inputOrToken === 'string' ? { ...maybeOptions, token: inputOrToken } : (inputOrToken ?? {})
    const { token, publicationId, gate, digest } = input
    const invalid = (reason, details = {}) => createError('confirm_invalid', `确认令牌无效（${reason}）`, { reason, ...details })
    if (typeof token !== 'string' || token.length === 0) throw invalid('missing')
    const tokenHash = sha256Hex(token)
    const row = db.get('SELECT * FROM confirm_tokens WHERE token_hash = ?', tokenHash)
    if (!row) throw invalid('not_found')
    if (row.used_at !== null && row.used_at !== undefined) throw invalid('used', { tokenId: row.id })
    if (row.invalidated_at !== null && row.invalidated_at !== undefined) throw invalid('invalidated', { tokenId: row.id })
    const at = now()
    if (at >= Number(row.expires_at)) throw invalid('expired', { tokenId: row.id, expiresAt: row.expires_at })
    if (row.publication_id !== publicationId) throw invalid('publication_mismatch', { tokenId: row.id })
    if (row.gate !== gate) throw invalid('gate_mismatch', { tokenId: row.id })
    if (row.action_digest !== digest) {
      throw createError('confirm_digest_mismatch', '确认动作摘要与签发时不匹配，请重新获取确认信息', { tokenId: row.id })
    }
    const changes = db.run('UPDATE confirm_tokens SET used_at = ? WHERE id = ? AND used_at IS NULL AND invalidated_at IS NULL', at, row.id).changes
    if (Number(changes) !== 1) throw invalid('used', { tokenId: row.id })
    return {
      ok: true,
      tokenId: row.id,
      publicationId: row.publication_id,
      gate: row.gate,
      digest: row.action_digest,
      actionDigest: row.action_digest,
      actor: row.actor,
      usedAt: at,
      expiresAt: row.expires_at,
    }
  }

  function invalidateTokens(publicationId, reason = null, options = {}) {
    const gate = options && typeof options === 'object' ? options.gate : undefined
    const at = now()
    let sql = 'UPDATE confirm_tokens SET invalidated_at = ? WHERE publication_id = ? AND used_at IS NULL AND invalidated_at IS NULL'
    const params = [at, publicationId]
    if (gate !== undefined) {
      sql += ' AND gate = ?'
      params.push(gate)
    }
    return Number(db.run(sql, ...params).changes)
  }

  function listTokens(publicationId) {
    return db.query('SELECT * FROM confirm_tokens WHERE publication_id = ? ORDER BY created_at ASC, rowid ASC', publicationId).map((row) => ({
      tokenId: row.id,
      id: row.id,
      publicationId: row.publication_id,
      gate: row.gate,
      actionDigest: row.action_digest,
      digest: row.action_digest,
      expiresAt: row.expires_at,
      usedAt: row.used_at,
      invalidatedAt: row.invalidated_at,
      createdAt: row.created_at,
      actor: row.actor,
      active: row.used_at === null && row.invalidated_at === null,
    }))
  }

  return { issueToken, verifyAndConsume, invalidateTokens, listTokens, computeActionDigest, buildEvidenceHash }
}
