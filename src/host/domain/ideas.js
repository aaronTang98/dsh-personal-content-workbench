import { createError } from '../shared/errors.js'
import { IDEA_STATUSES } from '../shared/statuses.js'
import { emitEvent, resolveEventActor } from '../shared/events.js'
import { ideaToDto } from './dto.js'
import { createLinksService } from './links.js'

function pick(obj, camel, snake) {
  if (Object.hasOwn(obj ?? {}, camel)) return obj[camel]
  return obj?.[snake]
}

function strOrNull(value) {
  if (value === undefined || value === null) return null
  return typeof value === 'string' ? value : String(value)
}

export function createIdeasService({ db, events = null, clock, ids, resolveActor, links } = {}) {
  const now = () => (clock?.now ? clock.now() : Date.now())
  const nextId = (prefix = 'idea') => (ids?.next ? ids.next(prefix) : `${prefix}_${Math.random().toString(36).slice(2, 10)}`)
  const actorFor = (actor) => resolveEventActor(actor, resolveActor)
  const linkService = links ?? createLinksService({ db, events, clock, ids, resolveActor })

  function loadRow(id) {
    const row = db.get('SELECT * FROM ideas WHERE id = ? AND deleted_at IS NULL', id)
    if (!row) throw createError('not_found', `选题不存在：${String(id)}`, { id })
    return row
  }

  function dtoFor(row) {
    return ideaToDto(row, { externalLinks: linkService.list('idea', row.id) })
  }

  function create(input = {}, opts = {}) {
    if (!input || typeof input !== 'object') throw createError('bad_request', '选题参数必须是对象')
    const title = typeof input.title === 'string' ? input.title.trim() : ''
    if (!title) throw createError('bad_request', '选题标题不能为空', { field: 'title' })
    const status = input.status ?? 'idea'
    if (!IDEA_STATUSES.includes(status)) throw createError('bad_request', `选题状态非法：${String(status)}`, { field: 'status' })
    const externalLinks = linkService.normalize(pick(input, 'externalLinks', 'external_links') ?? [])
    const id = nextId('idea')
    const at = now()
    return db.transaction(() => {
      db.run(
        'INSERT INTO ideas (id, title, "column", angle, source_refs, visual_note, status, source_row, external_links_json, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?)',
        id, title, strOrNull(input.column), strOrNull(input.angle), strOrNull(pick(input, 'sourceRefs', 'source_refs')), strOrNull(pick(input, 'visualNote', 'visual_note')), status, strOrNull(pick(input, 'sourceRow', 'source_row')), JSON.stringify(externalLinks), at, at,
      )
      linkService.replaceForEntity('idea', id, externalLinks, { actor: opts.actor, silent: true })
      emitEvent(events, { action: 'idea.created', entityType: 'idea', entityId: id, actor: actorFor(opts.actor), payload: { ideaId: id, title, column: strOrNull(input.column), status } })
      return dtoFor(loadRow(id))
    })
  }

  function get(id) {
    return dtoFor(loadRow(id))
  }

  function list(filters = {}) {
    const where = ['deleted_at IS NULL']
    const params = []
    if (filters.status !== undefined) {
      where.push('status = ?')
      params.push(filters.status)
    }
    const limit = Number.isInteger(filters.limit) ? Math.max(0, filters.limit) : -1
    const offset = Number.isInteger(filters.offset) ? Math.max(0, filters.offset) : 0
    const rows = db.query(`SELECT * FROM ideas WHERE ${where.join(' AND ')} ORDER BY created_at DESC, rowid DESC LIMIT ? OFFSET ?`, ...params, limit, offset)
    return rows.map(dtoFor)
  }

  function update(id, patch = {}, opts = {}) {
    if (!patch || typeof patch !== 'object') throw createError('bad_request', '选题补丁必须是对象')
    const row = loadRow(id)
    const fields = []
    const params = []
    const set = (column, value) => { fields.push(`${column} = ?`); params.push(value) }
    if (patch.title !== undefined) {
      const title = typeof patch.title === 'string' ? patch.title.trim() : ''
      if (!title) throw createError('bad_request', '选题标题不能为空', { field: 'title' })
      set('title', title)
    }
    if (patch.column !== undefined) set('"column"', strOrNull(patch.column))
    if (patch.angle !== undefined) set('angle', strOrNull(patch.angle))
    if (Object.hasOwn(patch, 'sourceRefs') || Object.hasOwn(patch, 'source_refs')) set('source_refs', strOrNull(pick(patch, 'sourceRefs', 'source_refs')))
    if (Object.hasOwn(patch, 'visualNote') || Object.hasOwn(patch, 'visual_note')) set('visual_note', strOrNull(pick(patch, 'visualNote', 'visual_note')))
    if (patch.status !== undefined) {
      if (!IDEA_STATUSES.includes(patch.status)) throw createError('bad_request', `选题状态非法：${String(patch.status)}`, { field: 'status' })
      set('status', patch.status)
    }
    if (Object.hasOwn(patch, 'sourceRow') || Object.hasOwn(patch, 'source_row')) set('source_row', strOrNull(pick(patch, 'sourceRow', 'source_row')))
    let links
    if (Object.hasOwn(patch, 'externalLinks') || Object.hasOwn(patch, 'external_links')) {
      links = linkService.normalize(pick(patch, 'externalLinks', 'external_links') ?? [])
      set('external_links_json', JSON.stringify(links))
    }
    const at = now()
    set('updated_at', at)
    return db.transaction(() => {
      db.run(`UPDATE ideas SET ${fields.join(', ')} WHERE id = ?`, ...params, id)
      if (links !== undefined) linkService.replaceForEntity('idea', id, links, { actor: opts.actor, silent: true })
      emitEvent(events, { action: 'idea.updated', entityType: 'idea', entityId: id, actor: actorFor(opts.actor), payload: { ideaId: id, fields: Object.keys(patch).filter((key) => key !== 'actor'), status: patch.status ?? row.status } })
      return dtoFor(loadRow(id))
    })
  }

  function remove(id, opts = {}) {
    loadRow(id)
    const at = now()
    db.transaction(() => {
      db.run('UPDATE ideas SET deleted_at = ?, updated_at = ? WHERE id = ?', at, at, id)
      emitEvent(events, { action: 'idea.updated', entityType: 'idea', entityId: id, actor: actorFor(opts.actor), payload: { ideaId: id, deleted: true } })
    })
    const row = db.get('SELECT * FROM ideas WHERE id = ?', id)
    return ideaToDto(row, { externalLinks: linkService.list('idea', id) })
  }

  function findByTitle(title) {
    return db.get('SELECT * FROM ideas WHERE title = ? AND deleted_at IS NULL', title) ?? null
  }

  return { create, get, list, update, remove, findByTitle }
}
