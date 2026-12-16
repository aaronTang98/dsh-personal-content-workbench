import fs from 'node:fs'
import path from 'node:path'
import { createError } from '../shared/errors.js'
import { redactText, redactValue } from './redact.js'

export const ALLOWED_FILE_SUFFIXES = ['.html', '.md', '.json', '.png', '.jpg', '.jpeg', '.webp', '.txt', '.log']
export const EXPORT_MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.md': 'text/markdown; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.txt': 'text/plain; charset=utf-8',
  '.log': 'text/plain; charset=utf-8',
}

export function isPathInside(rootDir, candidatePath) {
  const root = path.resolve(String(rootDir))
  const candidate = path.resolve(String(candidatePath))
  if (candidate === root) return true
  return candidate.startsWith(root + path.sep)
}

export function assertSafeRelativePath(relativePath, { field = 'path' } = {}) {
  if (typeof relativePath !== 'string') throw createError('bad_request', `${field} 必须是字符串`, { field })
  if (relativePath.length === 0 || relativePath.trim().length === 0) throw createError('bad_request', `${field} 不能为空`, { field })
  if (relativePath.includes('\0')) throw createError('bad_request', `${field} 含非法空字符`, { field })
  if (relativePath.includes('\\')) throw createError('bad_request', `${field} 不允许反斜杠`, { field })
  if (path.isAbsolute(relativePath) || relativePath.startsWith('/') || /^[A-Za-z]:/.test(relativePath)) {
    throw createError('bad_request', `${field} 不允许绝对路径`, { field })
  }
  const segments = relativePath.split('/')
  for (const segment of segments) {
    if (!segment || segment === '.' || segment === '..') {
      throw createError('bad_request', `${field} 含非法路径片段：${segment || '(empty)'}`, { field })
    }
  }
  return segments.join('/')
}

export function resolveSafePath(rootDir, relativePath, { fsOps, field = 'path' } = {}) {
  const f = { ...fs, ...(fsOps ?? {}) }
  const normalized = assertSafeRelativePath(relativePath, { field })
  const rootAbs = path.resolve(String(rootDir))
  const candidate = path.resolve(rootAbs, normalized)
  if (!isPathInside(rootAbs, candidate)) throw createError('bad_request', `${field} 越出允许目录`, { field })
  const rootExists = f.existsSync(rootAbs)
  const rootReal = rootExists ? f.realpathSync(rootAbs) : rootAbs
  let current = rootAbs
  for (const segment of normalized.split('/')) {
    const next = path.join(current, segment)
    let stat
    try {
      stat = f.lstatSync(next)
    } catch (error) {
      if (error?.code === 'ENOENT') break
      throw error
    }
    if (stat.isSymbolicLink()) {
      let target
      try {
        target = f.realpathSync(next)
      } catch {
        throw createError('bad_request', `${field} 指向悬空或非法符号链接`, { field })
      }
      if (!isPathInside(rootReal, target)) throw createError('bad_request', `${field} 通过符号链接越出允许目录`, { field })
    }
    current = next
  }
  if (f.existsSync(candidate)) {
    let real
    try {
      real = f.realpathSync(candidate)
    } catch {
      throw createError('bad_request', `${field} 无法解析真实路径`, { field })
    }
    if (!isPathInside(rootReal, real)) throw createError('bad_request', `${field} 通过符号链接越出允许目录`, { field })
    const rel = path.relative(rootReal, real)
    return path.join(rootAbs, rel)
  }
  return candidate
}

export function validateExportChannelId(channelId) {
  if (typeof channelId !== 'string' || !/^[A-Za-z0-9][A-Za-z0-9._-]*$/.test(channelId) || channelId === '.' || channelId === '..') {
    throw createError('bad_request', `非法渠道目录：${String(channelId)}`, { field: 'channelId' })
  }
  return channelId
}

export function validateExportDate(date) {
  if (typeof date !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(date)) throw createError('bad_request', `非法导出日期：${String(date)}`, { field: 'date' })
  const parsed = new Date(`${date}T00:00:00.000Z`)
  if (Number.isNaN(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== date) {
    throw createError('bad_request', `非法导出日期：${date}`, { field: 'date' })
  }
  return date
}

export function validateExportSlug(slug) {
  if (typeof slug !== 'string' || slug.trim().length === 0) throw createError('bad_request', 'slug 不能为空', { field: 'slug' })
  if (slug === '.' || slug === '..' || slug.includes('/') || slug.includes('\\') || slug.includes('\0')) {
    throw createError('bad_request', `非法导出 slug：${slug}`, { field: 'slug' })
  }
  return slug
}

export function validateExportFilename(filename) {
  const normalized = assertSafeRelativePath(filename, { field: 'filename' })
  const suffix = path.extname(normalized).toLowerCase()
  if (!ALLOWED_FILE_SUFFIXES.includes(suffix)) {
    throw createError('bad_request', `文件后缀不在白名单：${suffix || '(none)'}`, { field: 'filename' })
  }
  return normalized
}

export function resolveExportDirPath(exportDir, { channelId, date, slug } = {}, { fsOps } = {}) {
  const channel = validateExportChannelId(channelId)
  const day = validateExportDate(date)
  const safeSlug = validateExportSlug(slug)
  const relative = `${channel}/${day}-${safeSlug}`
  return resolveSafePath(exportDir, relative, { fsOps, field: 'exportDir' })
}

export function createExportsService({ exportDir, dataDir, secretsRegistry, fsOps } = {}) {
  const f = { ...fs, ...(fsOps ?? {}) }
  const root = path.resolve(String(exportDir ?? path.join(dataDir ?? '.', 'exports')))

  function resolveDir(params) {
    return resolveExportDirPath(root, params, { fsOps: f })
  }

  function resolveFile(params = {}) {
    const { channelId, date, slug, filename } = params
    const channel = validateExportChannelId(channelId)
    const day = validateExportDate(date)
    const safeSlug = validateExportSlug(slug)
    const normalizedName = validateExportFilename(filename)
    return resolveSafePath(root, `${channel}/${day}-${safeSlug}/${normalizedName}`, { fsOps: f, field: 'filename' })
  }

  function ensureDir(params) {
    const dir = resolveDir(params)
    f.mkdirSync(dir, { recursive: true, mode: 0o700 })
    return resolveExportDirPath(root, params, { fsOps: f })
  }

  function ensureParent(file) {
    f.mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 })
  }

  function writeTextFile(params, text) {
    const { channelId, date, slug, filename } = params
    f.mkdirSync(ensureDir({ channelId, date, slug }), { recursive: true, mode: 0o700 })
    const file = resolveFile(params)
    ensureParent(file)
    const redacted = redactText(typeof text === 'string' ? text : String(text ?? ''), secretsRegistry ?? [])
    f.writeFileSync(file, redacted, 'utf8')
    return file
  }

  function writeMeta(params, meta) {
    const redacted = redactValue(meta ?? {}, secretsRegistry ?? [])
    const text = `${JSON.stringify(redacted, null, 2)}\n`
    return writeTextFile({ ...params, filename: 'meta.json' }, text)
  }

  function writeBinaryFile(params, data) {
    const file = resolveFile(params)
    ensureParent(file)
    f.mkdirSync(ensureDir({ channelId: params.channelId, date: params.date, slug: params.slug }), { recursive: true, mode: 0o700 })
    f.writeFileSync(file, data)
    return file
  }

  return {
    exportDir: root,
    resolveDir,
    resolveFile,
    ensureDir,
    writeTextFile,
    writeMeta,
    writeBinaryFile,
  }
}
