import fs from 'node:fs'
import path from 'node:path'
import { createError } from '../shared/errors.js'
import { emitEvent, resolveEventActor } from '../shared/events.js'
import { redactValue } from './redact.js'
import { artifactToDto } from './dto.js'
import {
  ALLOWED_FILE_SUFFIXES,
  EXPORT_MIME_TYPES,
  assertSafeRelativePath,
  isPathInside,
  resolveSafePath,
} from './exports.js'

export const ARTIFACT_KINDS = [
  'wechat_html', 'wechat_cover_235', 'wechat_cover_11', 'wechat_export', 'wechat_preflight',
  'site_preview', 'export_pkg', 'manual_export', 'manual_checklist', 'backup',
]

export function createArtifactsService({
  db,
  events = null,
  clock,
  ids,
  dataDir,
  artifactsDir,
  exportsDir,
  secretsRegistry,
  fsOps,
  resolveActor,
} = {}) {
  const f = { ...fs, ...(fsOps ?? {}) }
  const now = () => (clock?.now ? clock.now() : Date.now())
  const nextId = (prefix = 'artifact') => (ids?.next ? ids.next(prefix) : `${prefix}_${Math.random().toString(36).slice(2, 10)}`)
  const actorFor = (actor) => resolveEventActor(actor, resolveActor)
  const dataRoot = path.resolve(String(dataDir))
  const artifactsRoot = path.resolve(String(artifactsDir ?? path.join(dataRoot, 'artifacts')))
  const exportsRoot = path.resolve(String(exportsDir ?? path.join(dataRoot, 'exports')))

  function get(id) {
    const row = db.get('SELECT * FROM artifacts WHERE id = ?', id)
    if (!row) throw createError('not_found', `产物不存在：${String(id)}`, { artifactId: id })
    return artifactToDto(row)
  }

  function list(filters = {}) {
    const where = []
    const params = []
    if (filters.articleId !== undefined) { where.push('article_id = ?'); params.push(filters.articleId) }
    if (filters.channelId !== undefined) { where.push('channel_id = ?'); params.push(filters.channelId) }
    if (filters.kind !== undefined) { where.push('kind = ?'); params.push(filters.kind) }
    const whereSql = where.length > 0 ? `WHERE ${where.join(' AND ')}` : ''
    return db.query(`SELECT * FROM artifacts ${whereSql} ORDER BY created_at DESC, rowid DESC`, ...params).map(artifactToDto)
  }

  function register(input = {}, opts = {}) {
    if (!input || typeof input !== 'object') throw createError('bad_request', '产物参数必须是对象')
    if (!ARTIFACT_KINDS.includes(input.kind)) throw createError('bad_request', `产物 kind 非法：${String(input.kind)}`, { field: 'kind' })
    const relativePath = assertSafeRelativePath(input.path, { field: 'path' })
    const meta = redactValue(input.meta ?? {}, secretsRegistry ?? [])
    let metaJson
    try { metaJson = JSON.stringify(meta) } catch { throw createError('bad_request', '产物 meta 不可序列化', { field: 'meta' }) }
    const id = nextId('artifact')
    const at = now()
    return db.transaction(() => {
      db.run(
        'INSERT INTO artifacts (id, article_id, version_id, channel_id, kind, title, path, url, content_hash, meta_json, created_at) VALUES (?,?,?,?,?,?,?,?,?,?,?)',
        id, input.articleId ?? null, input.versionId ?? null, input.channelId ?? null, input.kind, input.title ?? '', relativePath, input.url ?? null, input.contentHash ?? null, metaJson, at,
      )
      emitEvent(events, {
        action: 'artifact.created',
        entityType: 'artifact',
        entityId: id,
        actor: actorFor(opts.actor),
        payload: { artifactId: id, kind: input.kind, path: relativePath, articleId: input.articleId ?? null, channelId: input.channelId ?? null },
      })
      return get(id)
    })
  }

  function resolveFile(id) {
    const row = db.get('SELECT * FROM artifacts WHERE id = ?', id)
    if (!row) throw createError('not_found', `产物不存在：${String(id)}`, { artifactId: id })
    const candidate = resolveSafePath(dataRoot, row.path, { fsOps: f, field: 'path' })
    const exists = f.existsSync(candidate)
    if (!exists) {
      if (!isPathInside(artifactsRoot, candidate) && !isPathInside(exportsRoot, candidate)) {
        throw createError('bad_request', '产物路径不在允许目录内', { artifactId: id })
      }
      throw createError('not_found', `产物文件不存在：${row.path}`, { artifactId: id })
    }
    const real = f.realpathSync(candidate)
    const artifactsReal = f.existsSync(artifactsRoot) ? f.realpathSync(artifactsRoot) : artifactsRoot
    const exportsReal = f.existsSync(exportsRoot) ? f.realpathSync(exportsRoot) : exportsRoot
    if (!isPathInside(artifactsReal, real) && !isPathInside(exportsReal, real)) {
      throw createError('bad_request', '产物路径不在允许目录内', { artifactId: id })
    }
    const suffix = path.extname(real).toLowerCase()
    if (!ALLOWED_FILE_SUFFIXES.includes(suffix)) {
      throw createError('bad_request', `产物后缀不在白名单：${suffix || '(none)'}`, { artifactId: id })
    }
    const stat = f.statSync(real)
    if (!stat.isFile()) throw createError('bad_request', '产物路径不是文件', { artifactId: id })
    return {
      path: candidate,
      relativePath: row.path,
      mime: EXPORT_MIME_TYPES[suffix] ?? 'application/octet-stream',
      size: stat.size,
      suffix,
    }
  }

  return { register, get, list, resolveFile, artifactsRoot, exportsRoot }
}
