import fs from 'node:fs'
import path from 'node:path'
import { createError } from '../shared/errors.js'
import { redactText } from './redact.js'

const SAFE_JOB_ID = /^[A-Za-z0-9][A-Za-z0-9._-]*$/

export function createLoggingService({
  logsDir,
  secretsRegistry,
  fsOps,
  dataDir,
  maxFileBytes = 5 * 1024 * 1024,
  maxJobLogs = 200,
  defaultTailBytes = 64 * 1024,
  maxReadBytes = 256 * 1024,
} = {}) {
  const f = { ...fs, ...(fsOps ?? {}) }
  const root = path.resolve(String(logsDir))
  const dataRoot = dataDir ? path.resolve(String(dataDir)) : null

  function assertJobId(jobId) {
    if (typeof jobId !== 'string' || !SAFE_JOB_ID.test(jobId) || jobId === '.' || jobId === '..') {
      throw createError('bad_request', `非法 jobId/log 名称：${String(jobId)}`, { field: 'jobId' })
    }
    return jobId
  }

  function logFilePath(jobId) {
    assertJobId(jobId)
    const file = path.resolve(root, `${jobId}.log`)
    const rel = path.relative(root, file)
    if (rel.startsWith('..') || path.isAbsolute(rel)) throw createError('bad_request', '日志路径越界', { field: 'jobId' })
    return file
  }

  function relativeLogPath(jobId) {
    const abs = logFilePath(jobId)
    if (!dataRoot) return abs
    return path.relative(dataRoot, abs)
  }

  function ensureRoot() {
    f.mkdirSync(root, { recursive: true, mode: 0o700 })
  }

  function alignStart(buf, start) {
    let i = start
    while (i < buf.length && (buf[i] & 0xc0) === 0x80) i += 1
    return i
  }

  function append(jobId, text) {
    const file = logFilePath(jobId)
    ensureRoot()
    const redacted = redactText(typeof text === 'string' ? text : String(text ?? ''), secretsRegistry ?? [])
    const existing = f.existsSync(file) ? f.readFileSync(file) : Buffer.alloc(0)
    let combined = Buffer.concat([existing, Buffer.from(redacted, 'utf8')])
    if (combined.length > maxFileBytes) {
      const marker = Buffer.from('[truncated]\n', 'utf8')
      const budget = Math.max(0, maxFileBytes - marker.length)
      let start = Math.max(0, combined.length - budget)
      start = alignStart(combined, start)
      combined = Buffer.concat([marker, combined.subarray(start)])
    }
    f.writeFileSync(file, combined)
    return redacted.length
  }

  function readTail(jobId, options = {}) {
    const file = logFilePath(jobId)
    if (!f.existsSync(file)) throw createError('not_found', `日志不存在：${jobId}`, { jobId })
    const buf = f.readFileSync(file)
    const size = buf.length
    const hasOffset = options.offset !== undefined && options.offset !== null
    let limit = options.limit === undefined || options.limit === null ? defaultTailBytes : Number(options.limit)
    if (!Number.isFinite(limit) || limit <= 0) throw createError('bad_request', 'limit 必须是正数', { field: 'limit' })
    limit = Math.min(Math.floor(limit), maxReadBytes)
    if (!hasOffset) {
      let start = Math.max(0, size - limit)
      start = alignStart(buf, start)
      return { offset: start, nextOffset: size, truncated: start > 0, text: buf.subarray(start, size).toString('utf8') }
    }
    let start = Number(options.offset)
    if (!Number.isFinite(start) || start < 0) throw createError('bad_request', 'offset 必须是非负数', { field: 'offset' })
    start = Math.min(Math.floor(start), size)
    // If offset lands in the middle of a UTF-8 sequence, move back to its start so no character is lost.
    while (start > 0 && start < size && (buf[start] & 0xc0) === 0x80) start -= 1
    let end = Math.min(size, start + limit)
    if (end < size) {
      while (end > start && (buf[end] & 0xc0) === 0x80) end -= 1
      if (end === start && start < size) {
        end = start + 1
        while (end < size && (buf[end] & 0xc0) === 0x80) end += 1
      }
    }
    return { offset: start, nextOffset: end, truncated: false, text: buf.subarray(start, end).toString('utf8') }
  }

  function listLogs() {
    if (!f.existsSync(root)) return []
    return f.readdirSync(root).filter((name) => name.endsWith('.log')).map((name) => ({
      jobId: name.slice(0, -4),
      fileName: name,
      path: path.join(root, name),
      size: f.statSync(path.join(root, name)).size,
      mtimeMs: f.statSync(path.join(root, name)).mtimeMs,
    }))
  }

  function prune(keep = maxJobLogs) {
    const target = Math.max(0, Number.isFinite(Number(keep)) ? Number(keep) : maxJobLogs)
    const entries = listLogs().sort((a, b) => (b.mtimeMs - a.mtimeMs) || b.fileName.localeCompare(a.fileName))
    let deleted = 0
    for (const entry of entries.slice(target)) {
      f.rmSync(entry.path, { force: true })
      deleted += 1
    }
    return deleted
  }

  return {
    logsDir: root,
    maxFileBytes,
    maxJobLogs,
    defaultTailBytes,
    maxReadBytes,
    logFilePath,
    relativeLogPath,
    append,
    readTail,
    listLogs,
    prune,
  }
}

export const createLogService = createLoggingService
