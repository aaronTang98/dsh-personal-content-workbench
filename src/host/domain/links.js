import crypto from 'node:crypto'
import { createError } from '../shared/errors.js'
import { emitEvent, resolveEventActor } from '../shared/events.js'

export const LINK_KINDS = ['requirement', 'engineering', 'external']

export function normalizeExternalLinks(input, { nextId } = {}) {
  if (input === undefined || input === null) return []
  if (!Array.isArray(input)) throw createError('bad_request', 'external_links 必须是数组', { field: 'externalLinks' })
  const makeId = typeof nextId === 'function' ? nextId : (prefix = 'link') => `${prefix}_${crypto.randomUUID()}`
  const out = []
  const seenUrls = new Set()
  for (const raw of input) {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw createError('bad_request', '外部链接项必须是对象', { field: 'externalLinks' })
    const kind = raw.kind
    if (!LINK_KINDS.includes(kind)) throw createError('bad_request', `外部链接 kind 非法：${String(kind)}`, { field: 'externalLinks.kind' })
    const label = typeof raw.label === 'string' ? raw.label.trim() : ''
    if (!label) throw createError('bad_request', '外部链接 label 不能为空', { field: 'externalLinks.label' })
    const urlText = typeof raw.url === 'string' ? raw.url.trim() : ''
    let parsed
    try {
      parsed = new URL(urlText)
    } catch {
      throw createError('bad_request', `外部链接 url 非法：${urlText}`, { field: 'externalLinks.url' })
    }
    if (!['http:', 'https:'].includes(parsed.protocol)) {
      throw createError('bad_request', `外部链接仅支持 http(s)：${urlText}`, { field: 'externalLinks.url' })
    }
    if (seenUrls.has(urlText)) throw createError('bad_request', `同一实体外部链接 URL 重复：${urlText}`, { field: 'externalLinks.url' })
    seenUrls.add(urlText)
    const id = typeof raw.id === 'string' && raw.id.trim().length > 0 ? raw.id.trim() : makeId('link')
    out.push({ id, kind, label, url: urlText })
  }
  return out
}

const ENTITY_TABLES = {
  idea: { table: 'ideas' },
  article: { table: 'articles' },
  task: { table: 'tasks' },
}

function publicLink(row) {
  return { id: row.id, kind: row.kind, label: row.label, url: row.url }
}

export function createLinksService({ db, events = null, clock, ids, resolveActor } = {}) {
  const now = () => (clock?.now ? clock.now() : Date.now())
  const nextId = (prefix = 'link') => (ids?.next ? ids.next(prefix) : `${prefix}_${crypto.randomUUID()}`)
  const actorFor = (actor) => resolveEventActor(actor, resolveActor)

  function entityConfig(entityType) {
    const config = ENTITY_TABLES[entityType]
    if (!config) throw createError('bad_request', `未知的链接实体类型：${String(entityType)}`, { field: 'entityType' })
    return config
  }

  function assertEntity(entityType, entityId) {
    const { table } = entityConfig(entityType)
    const row = table === 'tasks'
      ? db.get(`SELECT id FROM ${table} WHERE id = ?`, entityId)
      : db.get(`SELECT id FROM ${table} WHERE id = ? AND deleted_at IS NULL`, entityId)
    if (!row) throw createError('not_found', `${entityType} 不存在：${String(entityId)}`, { entityType, entityId })
    return row
  }

  function normalize(links) {
    return normalizeExternalLinks(links, { nextId })
  }

  function list(entityType, entityId) {
    entityConfig(entityType)
    return db.query('SELECT id, kind, label, url, created_at FROM entity_links WHERE entity_type = ? AND entity_id = ? ORDER BY rowid ASC', entityType, entityId).map(publicLink)
  }

  function replaceForEntity(entityType, entityId, links, { actor, silent = false } = {}) {
    assertEntity(entityType, entityId)
    const { table } = entityConfig(entityType)
    const oldLinks = list(entityType, entityId)
    const normalized = normalize(links)
    const at = now()
    db.run('DELETE FROM entity_links WHERE entity_type = ? AND entity_id = ?', entityType, entityId)
    for (const link of normalized) {
      db.run('INSERT INTO entity_links (id, entity_type, entity_id, kind, label, url, created_at) VALUES (?,?,?,?,?,?,?)',
        link.id, entityType, entityId, link.kind, link.label, link.url, at)
    }
    db.run(`UPDATE ${table} SET external_links_json = ?, updated_at = ? WHERE id = ?`, JSON.stringify(normalized), at, entityId)
    if (!silent && events) {
      const oldIds = new Set(oldLinks.map((item) => item.id))
      const newIds = new Set(normalized.map((item) => item.id))
      for (const link of normalized) {
        if (!oldIds.has(link.id)) emitEvent(events, { action: 'link.added', entityType, entityId, actor: actorFor(actor), payload: { link } })
      }
      for (const link of oldLinks) {
        if (!newIds.has(link.id)) emitEvent(events, { action: 'link.removed', entityType, entityId, actor: actorFor(actor), payload: { link } })
      }
    }
    return normalized
  }

  function add({ entityType, entityId, kind, label, url, actor }) {
    entityConfig(entityType)
    assertEntity(entityType, entityId)
    const [normalized] = normalize([{ kind, label, url }])
    const at = now()
    return db.transaction(() => {
      const existing = db.get('SELECT id FROM entity_links WHERE entity_type = ? AND entity_id = ? AND url = ?', entityType, entityId, normalized.url)
      if (existing) throw createError('conflict', '同一实体已存在相同 URL 的外部链接', { field: 'url', existingId: existing.id })
      db.run('INSERT INTO entity_links (id, entity_type, entity_id, kind, label, url, created_at) VALUES (?,?,?,?,?,?,?)',
        normalized.id, entityType, entityId, normalized.kind, normalized.label, normalized.url, at)
      const links = list(entityType, entityId)
      const { table } = entityConfig(entityType)
      db.run(`UPDATE ${table} SET external_links_json = ?, updated_at = ? WHERE id = ?`, JSON.stringify(links), at, entityId)
      emitEvent(events, { action: 'link.added', entityType, entityId, actor: actorFor(actor), payload: { link: normalized } })
      return normalized
    })
  }

  function removeByIdInternal(linkId, { actor } = {}) {
    const row = db.get('SELECT * FROM entity_links WHERE id = ?', linkId)
    if (!row) throw createError('not_found', `外部链接不存在：${String(linkId)}`, { linkId })
    const at = now()
    db.run('DELETE FROM entity_links WHERE id = ?', linkId)
    const links = list(row.entity_type, row.entity_id)
    const { table } = entityConfig(row.entity_type)
    db.run(`UPDATE ${table} SET external_links_json = ?, updated_at = ? WHERE id = ?`, JSON.stringify(links), at, row.entity_id)
    const removed = publicLink(row)
    emitEvent(events, { action: 'link.removed', entityType: row.entity_type, entityId: row.entity_id, actor: actorFor(actor), payload: { link: removed } })
    return removed
  }

  function removeById(linkId, opts = {}) {
    return db.transaction(() => removeByIdInternal(linkId, opts))
  }

  function remove({ entityType, entityId, linkId, actor } = {}) {
    return db.transaction(() => {
      const row = db.get('SELECT * FROM entity_links WHERE id = ?', linkId)
      if (!row || row.entity_type !== entityType || row.entity_id !== entityId) {
        throw createError('not_found', `外部链接不存在：${String(linkId)}`, { linkId })
      }
      return removeByIdInternal(linkId, { actor })
    })
  }

  function replace(entityType, entityId, links, opts = {}) {
    return db.transaction(() => replaceForEntity(entityType, entityId, links, { ...opts, silent: opts.silent ?? false }))
  }

  return {
    normalize,
    normalizeExternalLinks: normalize,
    list,
    add,
    replace,
    replaceForEntity,
    remove,
    removeById,
    assertEntity,
  }
}
