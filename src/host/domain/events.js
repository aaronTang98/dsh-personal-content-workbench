import { createError } from '../shared/errors.js'
import { emitEvent as emitVia } from '../shared/events.js'
import { normalizeActor } from './actors.js'
import { redactText, assertNoSecrets } from './redact.js'
import { eventToDto } from './dto.js'

export const EVENT_ACTIONS = [
  'idea.created', 'idea.updated', 'idea.imported', 'idea.skipped',
  'article.created', 'article.updated', 'article.imported', 'article.status_changed', 'article.yuque_refreshed', 'article.yuque_refresh_failed', 'version.created', 'version.rollback_detected',
  'publication.requested', 'publication.gate_a_challenge_issued', 'publication.gate_a_confirmed', 'publication.gate_a_stage_succeeded', 'publication.gate_a_stage_failed', 'publication.gate_b_challenge_issued', 'publication.gate_b_confirmed', 'publication.cancelled', 'publication.manual_done', 'publication.published', 'publication.failed', 'publication.stale', 'publication.verified',
  'revise.created', 'task.created', 'task.updated', 'task.blocked', 'task.closed',
  'artifact.created', 'job.queued', 'job.started', 'job.succeeded', 'job.failed', 'job.interrupted',
  'channel.configured', 'credential.updated', 'snapshot.exported', 'snapshot.restored', 'comment.created', 'preflight.completed', 'review.completed', 'link.added', 'link.removed', 'tool.invoked',
]

const ACTION_SET = new Set(EVENT_ACTIONS)
const SENSITIVE_KEY_PATTERN = /(token|secret|password|authorization|cookie|api[_-]?key)/i

export function isAllowedEventAction(action) {
  return typeof action === 'string' && ACTION_SET.has(action)
}

function sanitizeValue(value, registryOrValues, key = null) {
  if (key !== null && SENSITIVE_KEY_PATTERN.test(key)) return '[REDACTED]'
  if (typeof value === 'string') return redactText(value, registryOrValues ?? [])
  if (Array.isArray(value)) return value.map((item) => sanitizeValue(item, registryOrValues))
  if (value && typeof value === 'object') {
    const out = {}
    for (const [childKey, childValue] of Object.entries(value)) {
      out[childKey] = sanitizeValue(childValue, registryOrValues, childKey)
    }
    return out
  }
  return value
}

function sanitizeRecord(value, registryOrValues) {
  if (typeof value === 'string') return redactText(value, registryOrValues ?? [])
  if (Array.isArray(value)) return value.map((item) => sanitizeValue(item, registryOrValues))
  if (value && typeof value === 'object') {
    const out = {}
    for (const [key, child] of Object.entries(value)) out[key] = sanitizeValue(child, registryOrValues, key)
    return out
  }
  return value
}

export function createEventsService({ db, clock, ids, secretsRegistry } = {}) {
  const now = () => (clock?.now ? clock.now() : Date.now())
  const nextId = (prefix = 'event') => (ids?.next ? ids.next(prefix) : `${prefix}_${Math.random().toString(36).slice(2, 10)}`)
  const secretSource = () => (secretsRegistry?.list ? secretsRegistry.list() : [])

  function emit(event = {}) {
    if (!event || typeof event !== 'object') throw createError('bad_request', '事件必须是对象')
    if (!isAllowedEventAction(event.action)) {
      throw createError('bad_request', `事件 action 不在白名单：${String(event.action)}`, { action: event.action })
    }
    if (typeof event.entityType !== 'string' || event.entityType.trim().length === 0) throw createError('bad_request', '事件 entityType 必填', { field: 'entityType' })
    if (typeof event.entityId !== 'string' || event.entityId.trim().length === 0) throw createError('bad_request', '事件 entityId 必填', { field: 'entityId' })
    const actor = normalizeActor(event.actor)
    const values = secretSource()
    const secretActor = normalizeActorSafe(sanitizeRecord(actor, values), actor)
    const payload = event.payload === undefined ? {} : event.payload
    if (payload === null || typeof payload !== 'object' || Array.isArray(payload)) {
      throw createError('bad_request', '事件 payload 必须是对象', { field: 'payload' })
    }
    const sanitizedPayload = sanitizeRecord(payload, values)
    let actorJson
    let payloadJson
    try {
      actorJson = JSON.stringify(secretActor)
      payloadJson = JSON.stringify(sanitizedPayload)
    } catch (error) {
      throw createError('bad_request', `事件 payload 不可序列化：${error?.message ?? error}`, { field: 'payload' })
    }
    if (actorJson === undefined || payloadJson === undefined) throw createError('bad_request', '事件 payload 不可序列化', { field: 'payload' })
    assertNoSecrets(actorJson + payloadJson, values)
    const id = nextId('event')
    const createdAt = now()
    db.run('INSERT INTO events (id, entity_type, entity_id, action, actor_json, payload_json, created_at) VALUES (?,?,?,?,?,?,?)',
      id, event.entityType.trim(), event.entityId.trim(), event.action, actorJson, payloadJson, createdAt)
    return eventToDto(db.get('SELECT * FROM events WHERE id = ?', id))
  }

  function normalizeActorSafe(candidate, fallback) {
    try { return normalizeActor(candidate) } catch { return normalizeActor(fallback) }
  }

  function list(filters = {}) {
    const where = []
    const params = []
    if (filters.entityType !== undefined) { where.push('entity_type = ?'); params.push(filters.entityType) }
    if (filters.entityId !== undefined) { where.push('entity_id = ?'); params.push(filters.entityId) }
    if (filters.action !== undefined) { where.push('action = ?'); params.push(filters.action) }
    const limit = Number.isInteger(filters.limit) ? Math.max(0, filters.limit) : 200
    const offset = Number.isInteger(filters.offset) ? Math.max(0, filters.offset) : 0
    const whereSql = where.length > 0 ? `WHERE ${where.join(' AND ')}` : ''
    return db.query(`SELECT * FROM events ${whereSql} ORDER BY created_at DESC, rowid DESC LIMIT ? OFFSET ?`, ...params, limit, offset).map(eventToDto)
  }

  function record(event) { return emit(event) }
  function write(event) { return emit(event) }

  return { emit, record, write, list }
}

// Emit helper for services that accept either a real events service or a minimal fake collector.
export function emitEvent(events, event) {
  return emitVia(events, event)
}
