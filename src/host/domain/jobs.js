import { createError, normalizeError } from '../shared/errors.js'
import { emitEvent, resolveEventActor } from '../shared/events.js'
import { redactText, redactValue } from './redact.js'
import { jobToDto } from './dto.js'

export const JOB_TERMINAL_STATUSES = ['succeeded', 'failed', 'cancelled', 'interrupted']
export const JOB_ACTIVE_STATUSES = ['queued', 'running']

function defaultSystemActor() {
  return { type: 'system', id: 'queue' }
}

export function createJobsService({ db, events = null, clock, ids, logging, dataDir, secretsRegistry, resolveActor } = {}) {
  const now = () => (clock?.now ? clock.now() : Date.now())
  const nextId = (prefix = 'job') => (ids?.next ? ids.next(prefix) : `${prefix}_${Math.random().toString(36).slice(2, 10)}`)
  const actorFor = (actor) => resolveEventActor(actor ?? defaultSystemActor(), resolveActor)

  function getRow(id) {
    return db.get('SELECT * FROM jobs WHERE id = ?', id) ?? null
  }

  function get(id) {
    const row = getRow(id)
    if (!row) throw createError('not_found', `job 不存在：${String(id)}`, { jobId: id })
    return jobToDto(row)
  }

  function findByKey(key) {
    if (!key) return null
    const row = db.get('SELECT * FROM jobs WHERE idempotency_key = ? ORDER BY created_at DESC, rowid DESC LIMIT 1', key)
    return row ? jobToDto(row) : null
  }

  function list(filters = {}) {
    const where = []
    const params = []
    if (filters.status !== undefined) { where.push('status = ?'); params.push(filters.status) }
    if (filters.type !== undefined) { where.push('type = ?'); params.push(filters.type) }
    if (filters.active === true) { where.push("status IN ('queued','running')") }
    const limit = Number.isInteger(filters.limit) ? Math.max(0, filters.limit) : 50
    const offset = Number.isInteger(filters.offset) ? Math.max(0, filters.offset) : 0
    const whereSql = where.length > 0 ? `WHERE ${where.join(' AND ')}` : ''
    const order = filters.order === 'asc' ? 'ASC' : 'DESC'
    return db.query(`SELECT * FROM jobs ${whereSql} ORDER BY created_at ${order}, rowid ${order} LIMIT ? OFFSET ?`, ...params, limit, offset).map(jobToDto)
  }

  function listQueuedRows() {
    return db.query("SELECT * FROM jobs WHERE status = 'queued' ORDER BY created_at ASC, rowid ASC")
  }

  function listActive() {
    return db.query("SELECT * FROM jobs WHERE status IN ('queued','running') ORDER BY created_at ASC, rowid ASC").map(jobToDto)
  }

  function listRecent(limit = 20) {
    return db.query('SELECT * FROM jobs ORDER BY created_at DESC, rowid DESC LIMIT ?', Math.max(0, Number(limit) || 20)).map(jobToDto)
  }

  function countByStatuses(statuses) {
    if (!statuses || statuses.length === 0) return 0
    const placeholders = statuses.map(() => '?').join(',')
    return db.get(`SELECT COUNT(*) AS n FROM jobs WHERE status IN (${placeholders})`, ...statuses).n
  }

  function createRecord({ id: explicitId, type, payload = {}, articleId = null, publicationId = null, idempotencyKey = null, status = 'queued', logPath = null, actor } = {}) {
    if (typeof type !== 'string' || type.trim().length === 0) throw createError('bad_request', 'job type 必填', { field: 'type' })
    if (payload === null || typeof payload !== 'object' || Array.isArray(payload)) throw createError('bad_request', 'job payload 必须是对象', { field: 'payload' })
    const safePayload = redactValue(payload, secretsRegistry ?? [])
    let payloadJson
    try { payloadJson = JSON.stringify(safePayload) } catch { throw createError('bad_request', 'job payload 不可序列化', { field: 'payload' }) }
    const id = explicitId ?? nextId('job')
    const at = now()
    const resolvedLogPath = logPath ?? (logging?.relativeLogPath ? logging.relativeLogPath(id) : null)
    return db.transaction(() => {
      db.run(
        'INSERT INTO jobs (id, type, payload_json, status, progress, log_path, result_json, error, publication_id, article_id, idempotency_key, created_at, started_at, finished_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)',
        id, type.trim(), payloadJson, status, 0, resolvedLogPath, null, null, publicationId, articleId, idempotencyKey, at, null, null,
      )
      if (status === 'queued') {
        emitEvent(events, { action: 'job.queued', entityType: 'job', entityId: id, actor: actorFor(actor), payload: { jobId: id, type: type.trim(), status: 'queued', articleId, publicationId } })
      }
      return jobToDto(getRow(id))
    })
  }

  function markStarted(id, { actor } = {}) {
    const row = getRow(id)
    if (!row) throw createError('not_found', `job 不存在：${String(id)}`, { jobId: id })
    const at = now()
    db.run("UPDATE jobs SET status = 'running', progress = 0, started_at = ?, finished_at = NULL, error = NULL WHERE id = ?", at, id)
    emitEvent(events, { action: 'job.started', entityType: 'job', entityId: id, actor: actorFor(actor), payload: { jobId: id, type: row.type, status: 'running', articleId: row.article_id, publicationId: row.publication_id } })
    return get(id)
  }

  function markProgress(id, progress) {
    const row = getRow(id)
    if (!row) throw createError('not_found', `job 不存在：${String(id)}`, { jobId: id })
    const value = Math.max(0, Math.min(100, Number(progress) || 0))
    db.run('UPDATE jobs SET progress = ? WHERE id = ?', value, id)
    return get(id)
  }

  function markSucceeded(id, result, { actor } = {}) {
    const row = getRow(id)
    if (!row) throw createError('not_found', `job 不存在：${String(id)}`, { jobId: id })
    const safeResult = redactValue(result ?? null, secretsRegistry ?? [])
    let resultJson = null
    try { resultJson = safeResult === null ? null : JSON.stringify(safeResult) } catch { resultJson = JSON.stringify({ note: 'result not serializable' }) }
    const at = now()
    db.run("UPDATE jobs SET status = 'succeeded', progress = 100, result_json = ?, error = NULL, finished_at = ? WHERE id = ?", resultJson, at, id)
    emitEvent(events, { action: 'job.succeeded', entityType: 'job', entityId: id, actor: actorFor(actor), payload: { jobId: id, type: row.type, status: 'succeeded', articleId: row.article_id, publicationId: row.publication_id } })
    return get(id)
  }

  function markFailed(id, error, { result, code, timedOut = false, cancelled = false, outcomeUnknown = false, actor } = {}) {
    const row = getRow(id)
    if (!row) throw createError('not_found', `job 不存在：${String(id)}`, { jobId: id })
    const appError = error instanceof Error ? normalizeError(error, 'job_failed') : { code: code ?? 'job_failed', message: String(error ?? 'job failed') }
    const safeMessage = redactText(String(appError.message ?? 'job failed'), secretsRegistry ?? [])
    const errorCode = code ?? appError.code ?? 'job_failed'
    const errorText = `${errorCode}: ${safeMessage}`
    let resultJson = null
    if (result !== undefined) {
      const safeResult = redactValue(result, secretsRegistry ?? [])
      try { resultJson = JSON.stringify(safeResult) } catch { resultJson = null }
    }
    const at = now()
    db.run("UPDATE jobs SET status = 'failed', error = ?, result_json = ?, finished_at = ? WHERE id = ?", errorText, resultJson, at, id)
    emitEvent(events, {
      action: 'job.failed',
      entityType: 'job',
      entityId: id,
      actor: actorFor(actor),
      payload: { jobId: id, type: row.type, status: 'failed', code: errorCode, message: safeMessage, timedOut: Boolean(timedOut), outcomeUnknown: Boolean(outcomeUnknown), articleId: row.article_id, publicationId: row.publication_id },
    })
    return get(id)
  }

  function markCancelled(id, reason = 'cancelled', { actor } = {}) {
    const row = getRow(id)
    if (!row) throw createError('not_found', `job 不存在：${String(id)}`, { jobId: id })
    const safeReason = redactText(typeof reason === 'string' ? reason : String(reason ?? 'cancelled'), secretsRegistry ?? [])
    const at = now()
    db.run("UPDATE jobs SET status = 'cancelled', error = ?, result_json = NULL, finished_at = ? WHERE id = ?", safeReason, at, id)
    emitEvent(events, { action: 'job.failed', entityType: 'job', entityId: id, actor: actorFor(actor), payload: { jobId: id, type: row.type, status: 'cancelled', cancelled: true, reason: safeReason } })
    return get(id)
  }

  function markInterrupted(id, { previousStatus, reason = 'interrupted', actor } = {}) {
    const row = getRow(id)
    if (!row) throw createError('not_found', `job 不存在：${String(id)}`, { jobId: id })
    const safeReason = redactText(String(reason ?? 'interrupted'), secretsRegistry ?? [])
    const at = now()
    db.run("UPDATE jobs SET status = 'interrupted', error = ?, finished_at = ? WHERE id = ?", safeReason, at, id)
    emitEvent(events, {
      action: 'job.interrupted',
      entityType: 'job',
      entityId: id,
      actor: actorFor(actor),
      payload: { jobId: id, type: row.type, status: 'interrupted', previousStatus: previousStatus ?? row.status, reason: safeReason },
    })
    return get(id)
  }

  function recoverInterrupted({ actor } = {}) {
    const rows = db.query("SELECT * FROM jobs WHERE status IN ('queued','running') ORDER BY created_at ASC, rowid ASC")
    for (const row of rows) markInterrupted(row.id, { previousStatus: row.status, reason: 'host restart: interrupted, not auto-retried', actor })
    return rows.length
  }

  return {
    createRecord,
    get,
    getRow,
    findByKey,
    list,
    listQueuedRows,
    listActive,
    listRecent,
    countByStatuses,
    markStarted,
    markProgress,
    markSucceeded,
    markFailed,
    markCancelled,
    markInterrupted,
    recoverInterrupted,
  }
}
