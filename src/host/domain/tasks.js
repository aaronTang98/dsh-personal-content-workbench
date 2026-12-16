import { createError } from '../shared/errors.js'
import { TASK_STATUSES, TASK_TYPES } from '../shared/statuses.js'
import { emitEvent, resolveEventActor } from '../shared/events.js'
import { taskToDto } from './dto.js'
import { createLinksService } from './links.js'

function pick(obj, camel, snake) {
  if (Object.hasOwn(obj ?? {}, camel)) return obj[camel]
  return obj?.[snake]
}

function parseJson(value, fallback) {
  try { return typeof value === 'string' ? JSON.parse(value) : fallback } catch { return fallback }
}

export function createTasksService({ db, events = null, clock, ids, resolveActor, links } = {}) {
  const now = () => (clock?.now ? clock.now() : Date.now())
  const nextId = (prefix = 'task') => (ids?.next ? ids.next(prefix) : `${prefix}_${Math.random().toString(36).slice(2, 10)}`)
  const actorFor = (actor) => resolveEventActor(actor, resolveActor)
  const linkService = links ?? createLinksService({ db, events, clock, ids, resolveActor })

  function loadRow(id) {
    const row = db.get('SELECT * FROM tasks WHERE id = ?', id)
    if (!row) throw createError('not_found', `任务不存在：${String(id)}`, { id })
    return row
  }

  function dtoFor(row) {
    return taskToDto(row, { externalLinks: linkService.list('task', row.id) })
  }

  function validateChecklist(value) {
    if (value === undefined) return []
    if (!Array.isArray(value)) throw createError('bad_request', 'checklist 必须是数组', { field: 'checklist' })
    return value
  }

  function create(input = {}, opts = {}) {
    if (!input || typeof input !== 'object') throw createError('bad_request', '任务参数必须是对象')
    const type = input.type ?? 'content'
    if (!TASK_TYPES.includes(type)) throw createError('bad_request', `任务类型非法（仅 revise|content）：${String(type)}`, { field: 'type' })
    const title = typeof input.title === 'string' ? input.title.trim() : ''
    if (!title) throw createError('bad_request', '任务标题不能为空', { field: 'title' })
    const status = input.status ?? 'todo'
    if (!TASK_STATUSES.includes(status)) throw createError('bad_request', `任务状态非法：${String(status)}`, { field: 'status' })
    const checklist = validateChecklist(input.checklist)
    const channelIds = Array.isArray(pick(input, 'channelIds', 'channel_ids')) ? pick(input, 'channelIds', 'channel_ids') : []
    const externalLinks = linkService.normalize(pick(input, 'externalLinks', 'external_links') ?? [])
    const id = nextId('task')
    const at = now()
    return db.transaction(() => {
      db.run(
        `INSERT INTO tasks (id, type, article_id, idea_id, channel_ids_json, related_version_id, from_version_id, idempotency_key, title, status, owner, checklist_json, blocked_reason, external_links_json, due_at, revision, created_at, updated_at, closed_at)
         VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
        id, type, pick(input, 'articleId', 'article_id') ?? null, pick(input, 'ideaId', 'idea_id') ?? null, JSON.stringify(channelIds),
        pick(input, 'relatedVersionId', 'related_version_id') ?? null, pick(input, 'fromVersionId', 'from_version_id') ?? null, input.idempotencyKey ?? null,
        title, status, input.owner ?? null, JSON.stringify(checklist), pick(input, 'blockedReason', 'blocked_reason') ?? null, JSON.stringify(externalLinks),
        pick(input, 'dueAt', 'due_at') ?? null, 1, at, at, status === 'done' ? at : null,
      )
      linkService.replaceForEntity('task', id, externalLinks, { actor: opts.actor, silent: true })
      emitEvent(events, { action: 'task.created', entityType: 'task', entityId: id, actor: actorFor(opts.actor), payload: { taskId: id, type, title, status } })
      return dtoFor(loadRow(id))
    })
  }

  function get(id) {
    return dtoFor(loadRow(id))
  }

  function list(filters = {}) {
    const where = []
    const params = []
    if (filters.articleId !== undefined) { where.push('article_id = ?'); params.push(filters.articleId) }
    if (filters.ideaId !== undefined) { where.push('idea_id = ?'); params.push(filters.ideaId) }
    if (filters.type !== undefined) { where.push('type = ?'); params.push(filters.type) }
    if (filters.status !== undefined) { where.push('status = ?'); params.push(filters.status) }
    const limit = Number.isInteger(filters.limit) ? Math.max(0, filters.limit) : 100
    const offset = Number.isInteger(filters.offset) ? Math.max(0, filters.offset) : 0
    const whereSql = where.length > 0 ? `WHERE ${where.join(' AND ')}` : ''
    return db.query(`SELECT * FROM tasks ${whereSql} ORDER BY created_at DESC, rowid DESC LIMIT ? OFFSET ?`, ...params, limit, offset).map(dtoFor)
  }

  function update(id, patch = {}, opts = {}) {
    if (!patch || typeof patch !== 'object') throw createError('bad_request', '任务补丁必须是对象')
    const row = loadRow(id)
    if (Object.hasOwn(patch, 'type') && patch.type !== row.type) throw createError('bad_request', '任务类型不可修改', { field: 'type' })
    const ifRevision = patch.ifRevision ?? patch.if_revision
    if (ifRevision !== undefined && ifRevision !== null && Number(ifRevision) !== Number(row.revision)) {
      throw createError('conflict', '任务已被他人修改，请刷新后重试', { current: dtoFor(row), currentRevision: row.revision, ifRevision })
    }
    const fields = []
    const params = []
    const set = (column, value) => { fields.push(`${column} = ?`); params.push(value) }
    if (patch.title !== undefined) {
      const title = typeof patch.title === 'string' ? patch.title.trim() : ''
      if (!title) throw createError('bad_request', '任务标题不能为空', { field: 'title' })
      set('title', title)
    }
    let nextStatus = row.status
    if (patch.status !== undefined) {
      if (!TASK_STATUSES.includes(patch.status)) throw createError('bad_request', `任务状态非法：${String(patch.status)}`, { field: 'status' })
      nextStatus = patch.status
      set('status', patch.status)
      set('closed_at', patch.status === 'done' ? (row.closed_at ?? now()) : null)
    }
    if (patch.owner !== undefined) set('owner', patch.owner === null ? null : String(patch.owner))
    if (patch.checklist !== undefined) set('checklist_json', JSON.stringify(validateChecklist(patch.checklist)))
    if (Object.hasOwn(patch, 'blockedReason') || Object.hasOwn(patch, 'blocked_reason')) set('blocked_reason', patch.blockedReason ?? patch.blocked_reason ?? null)
    if (Object.hasOwn(patch, 'dueAt') || Object.hasOwn(patch, 'due_at')) set('due_at', patch.dueAt ?? patch.due_at ?? null)
    if (Object.hasOwn(patch, 'channelIds') || Object.hasOwn(patch, 'channel_ids')) set('channel_ids_json', JSON.stringify(patch.channelIds ?? patch.channel_ids ?? []))
    let links
    if (Object.hasOwn(patch, 'externalLinks') || Object.hasOwn(patch, 'external_links')) {
      links = linkService.normalize(patch.externalLinks ?? patch.external_links ?? [])
      set('external_links_json', JSON.stringify(links))
    }
    const at = now()
    const nextRevision = Number(row.revision) + 1
    set('revision', nextRevision)
    set('updated_at', at)
    return db.transaction(() => {
      db.run(`UPDATE tasks SET ${fields.join(', ')} WHERE id = ?`, ...params, id)
      if (links !== undefined) linkService.replaceForEntity('task', id, links, { actor: opts.actor, silent: true })
      const actor = actorFor(opts.actor)
      emitEvent(events, { action: 'task.updated', entityType: 'task', entityId: id, actor, payload: { taskId: id, fields: Object.keys(patch).filter((key) => !['ifRevision', 'if_revision'].includes(key)), fromStatus: row.status, toStatus: nextStatus, revision: nextRevision } })
      if (nextStatus !== row.status && nextStatus === 'blocked') {
        emitEvent(events, { action: 'task.blocked', entityType: 'task', entityId: id, actor, payload: { taskId: id, blockedReason: patch.blockedReason ?? patch.blocked_reason ?? null } })
      }
      if (nextStatus !== row.status && nextStatus === 'done') {
        emitEvent(events, { action: 'task.closed', entityType: 'task', entityId: id, actor, payload: { taskId: id, status: 'done' } })
      }
      return dtoFor(loadRow(id))
    })
  }

  return { create, get, list, update }
}
