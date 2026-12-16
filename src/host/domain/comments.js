import { createError } from '../shared/errors.js'
import { emitEvent, resolveEventActor } from '../shared/events.js'
import { commentToDto } from './dto.js'

const ENTITY_TABLES = { article: { table: 'articles', soft: true }, task: { table: 'tasks', soft: false }, publication: { table: 'publications', soft: false } }

export function createCommentsService({ db, events = null, clock, ids, resolveActor } = {}) {
  const now = () => (clock?.now ? clock.now() : Date.now())
  const nextId = (prefix = 'comment') => (ids?.next ? ids.next(prefix) : `${prefix}_${Math.random().toString(36).slice(2, 10)}`)
  const actorFor = (actor) => resolveEventActor(actor, resolveActor)

  function assertEntity(entityType, entityId) {
    const config = ENTITY_TABLES[entityType]
    if (!config) throw createError('bad_request', `未知评论实体类型：${String(entityType)}`, { field: 'entityType' })
    const row = config.soft
      ? db.get(`SELECT id FROM ${config.table} WHERE id = ? AND deleted_at IS NULL`, entityId)
      : db.get(`SELECT id FROM ${config.table} WHERE id = ?`, entityId)
    if (!row) throw createError('not_found', `${entityType} 不存在：${String(entityId)}`, { entityType, entityId })
  }

  function create({ entityType, entityId, body, actor } = {}, opts = {}) {
    if (!ENTITY_TABLES[entityType]) throw createError('bad_request', `未知评论实体类型：${String(entityType)}`, { field: 'entityType' })
    if (typeof entityId !== 'string' || entityId.length === 0) throw createError('bad_request', 'entityId 必填', { field: 'entityId' })
    if (typeof body !== 'string' || body.trim().length === 0) throw createError('bad_request', '评论内容不能为空', { field: 'body' })
    assertEntity(entityType, entityId)
    const resolved = actorFor(actor ?? opts.actor)
    const id = nextId('comment')
    const at = now()
    return db.transaction(() => {
      db.run('INSERT INTO comments (id, entity_type, entity_id, author_type, author_id, body, created_at) VALUES (?,?,?,?,?,?,?)',
        id, entityType, entityId, resolved.type, resolved.id, body.trim(), at)
      emitEvent(events, {
        action: 'comment.created', entityType: 'comment', entityId: id, actor: resolved,
        payload: { commentId: id, entityType, entityId, authorType: resolved.type, authorId: resolved.id, bodyPreview: body.trim().slice(0, 200) },
      })
      return commentToDto(db.get('SELECT * FROM comments WHERE id = ?', id))
    })
  }

  function list({ entityType, entityId } = {}) {
    if (!ENTITY_TABLES[entityType]) throw createError('bad_request', `未知评论实体类型：${String(entityType)}`, { field: 'entityType' })
    return db.query('SELECT * FROM comments WHERE entity_type = ? AND entity_id = ? ORDER BY created_at ASC, rowid ASC', entityType, entityId).map(commentToDto)
  }

  return { create, list }
}
