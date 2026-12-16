// pcw-snapshot/v1 export, storage, retention and restore (contract §2.5).
import fs from 'node:fs'
import path from 'node:path'
import { SNAPSHOT_FORMAT, SNAPSHOT_SCHEMA_VERSION, SNAPSHOT_TABLES, SNAPSHOT_EXCLUDED_TABLES } from './schema.js'
import { assertNoSecrets } from './redact.js'

const SNAPSHOT_FILE_RE = /^(pre-migrate-v\d+|startup|manual|pre-restore)-.+\.json$/
const VALID_REASONS = new Set(['manual', 'pre-migrate', 'startup', 'pre-restore'])

function snapshotError(message, code = 'snapshot_invalid') {
  const error = new Error(message)
  error.code = code
  return error
}

function isPlainObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

function tableExists(conn, table) {
  const row = conn.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name = ?").get(table)
  return row !== undefined && row !== null
}

function selectAllRows(conn, table) {
  if (!tableExists(conn, table)) return []
  return conn.prepare(`SELECT * FROM "${table.replaceAll('"', '""')}"`).all().map((row) => ({ ...row }))
}

export function readMetaRow(conn) {
  if (!tableExists(conn, 'meta')) return null
  const row = conn.prepare('SELECT schema_version, revision, last_snapshot_revision, install_id, updated_at FROM meta LIMIT 1').get()
  return row ? { ...row } : null
}

export function buildSnapshot({ conn, reason = 'manual', clock, appVersion = '0.1.0', schemaVersion, revision } = {}) {
  if (!VALID_REASONS.has(reason)) throw snapshotError(`unknown snapshot reason: ${reason}`)
  const metaRow = tableExists(conn, 'meta') ? readMetaRow(conn) : null
  const tables = {}
  for (const table of SNAPSHOT_TABLES) tables[table] = selectAllRows(conn, table)
  const schemaVersionValue = schemaVersion ?? metaRow?.schema_version ?? 0
  const revisionValue = revision ?? metaRow?.revision ?? 0
  return {
    format: SNAPSHOT_FORMAT,
    schema_version: Number(schemaVersionValue),
    app_version: appVersion,
    revision: Number(revisionValue),
    created_at: clock.nowIso(),
    reason,
    tables,
  }
}

export function validateSnapshot(snapshot, { supportedSchemaVersion = SNAPSHOT_SCHEMA_VERSION } = {}) {
  if (!isPlainObject(snapshot)) throw snapshotError('snapshot must be an object')
  if (snapshot.format !== SNAPSHOT_FORMAT) throw snapshotError(`unsupported snapshot format: ${String(snapshot.format)}`)
  if (!Number.isInteger(snapshot.schema_version) || snapshot.schema_version !== supportedSchemaVersion) {
    throw snapshotError(`incompatible snapshot schema_version: ${String(snapshot.schema_version)} (expected ${supportedSchemaVersion})`)
  }
  if (!Number.isInteger(snapshot.revision) || snapshot.revision < 0) throw snapshotError('snapshot revision must be a non-negative integer')
  if (typeof snapshot.created_at !== 'string' || snapshot.created_at.length === 0) throw snapshotError('snapshot created_at is required')
  if (!VALID_REASONS.has(snapshot.reason)) throw snapshotError(`unknown snapshot reason: ${String(snapshot.reason)}`)
  if (typeof snapshot.app_version !== 'string') throw snapshotError('snapshot app_version is required')
  if (!isPlainObject(snapshot.tables)) throw snapshotError('snapshot tables must be an object')
  for (const table of SNAPSHOT_TABLES) {
    if (!Array.isArray(snapshot.tables[table])) throw snapshotError(`snapshot tables.${table} must be an array`)
  }
  for (const excluded of SNAPSHOT_EXCLUDED_TABLES) {
    if (Object.hasOwn(snapshot.tables, excluded)) throw snapshotError(`snapshot must not contain excluded table: ${excluded}`)
  }
  return true
}

export function serializeSnapshot(snapshot, { secretValues = [] } = {}) {
  const text = JSON.stringify(snapshot, null, 2) + '\n'
  assertNoSecrets(text, secretValues)
  return text
}

export function writeSnapshotFile({ snapshot, filePath, secretValues = [] } = {}) {
  const text = serializeSnapshot(snapshot, { secretValues })
  const resolved = path.resolve(filePath)
  fs.mkdirSync(path.dirname(resolved), { recursive: true })
  const tmp = `${resolved}.${process.pid}.tmp`
  try {
    fs.writeFileSync(tmp, text, 'utf8')
    fs.renameSync(tmp, resolved)
  } catch (error) {
    try { fs.rmSync(tmp, { force: true }) } catch { /* ignore */ }
    throw error
  }
  return { path: resolved, bytes: Buffer.byteLength(text, 'utf8') }
}

function snapshotTimestamp(clock) {
  return clock.nowIso().replace(/[:.]/g, '-')
}

function uniqueSnapshotPath(dir, base) {
  let candidate = path.join(dir, `${base}.json`)
  let suffix = 1
  while (fs.existsSync(candidate)) {
    candidate = path.join(dir, `${base}-${suffix}.json`)
    suffix += 1
  }
  return candidate
}

function listSnapshotFiles(snapshotsDir) {
  let names
  try {
    names = fs.readdirSync(snapshotsDir)
  } catch (error) {
    if (error?.code === 'ENOENT') return []
    throw error
  }
  return names.filter((name) => SNAPSHOT_FILE_RE.test(name)).map((name) => path.join(snapshotsDir, name))
}

export function pruneSnapshots(snapshotsDir, keep = 10) {
  const files = listSnapshotFiles(snapshotsDir)
  const entries = files.map((filePath) => {
    let createdAt = ''
    let reason = ''
    try {
      const parsed = JSON.parse(fs.readFileSync(filePath, 'utf8'))
      createdAt = typeof parsed.created_at === 'string' ? parsed.created_at : ''
      reason = typeof parsed.reason === 'string' ? parsed.reason : ''
    } catch { /* fall back to stat */ }
    const stat = fs.statSync(filePath)
    return { filePath, createdAt, reason, mtimeMs: stat.mtimeMs }
  })
  entries.sort((a, b) => {
    if (a.createdAt !== b.createdAt) return a.createdAt < b.createdAt ? -1 : 1
    if (a.mtimeMs !== b.mtimeMs) return a.mtimeMs - b.mtimeMs
    return a.filePath < b.filePath ? -1 : a.filePath > b.filePath ? 1 : 0
  })
  const removed = []
  const excess = entries.length - keep
  if (excess > 0) {
    for (const entry of entries.slice(0, excess)) {
      fs.rmSync(entry.filePath, { force: true })
      removed.push(path.basename(entry.filePath))
    }
  }
  return { kept: Math.min(entries.length, keep), removed }
}

export function storeSnapshot({
  conn,
  snapshotsDir,
  reason = 'manual',
  clock,
  appVersion = '0.1.0',
  secretValues = [],
  oldSchemaVersion,
} = {}) {
  const snapshot = buildSnapshot({ conn, reason, clock, appVersion })
  fs.mkdirSync(snapshotsDir, { recursive: true })
  const ts = snapshotTimestamp(clock)
  const base = reason === 'pre-migrate'
    ? `pre-migrate-v${Number.isInteger(oldSchemaVersion) ? oldSchemaVersion : snapshot.schema_version}-${ts}`
    : `${reason}-${ts}`
  const filePath = uniqueSnapshotPath(snapshotsDir, base)
  const written = writeSnapshotFile({ snapshot, filePath, secretValues })
  pruneSnapshots(snapshotsDir, 10)
  return {
    id: path.basename(filePath).replace(/\.json$/, ''),
    fileName: path.basename(filePath),
    path: written.path,
    bytes: written.bytes,
    revision: snapshot.revision,
    reason,
    createdAt: snapshot.created_at,
  }
}

export function listSnapshots(snapshotsDir) {
  const entries = []
  for (const filePath of listSnapshotFiles(snapshotsDir)) {
    try {
      const stat = fs.statSync(filePath)
      const snapshot = JSON.parse(fs.readFileSync(filePath, 'utf8'))
      entries.push({
        id: path.basename(filePath).replace(/\.json$/, ''),
        fileName: path.basename(filePath),
        reason: typeof snapshot.reason === 'string' ? snapshot.reason : '',
        createdAt: typeof snapshot.created_at === 'string' ? snapshot.created_at : '',
        revision: Number.isInteger(snapshot.revision) ? snapshot.revision : 0,
        bytes: stat.size,
        path: filePath,
      })
    } catch { /* ignore corrupt files in listing */ }
  }
  entries.sort((a, b) => (a.createdAt !== b.createdAt ? (a.createdAt < b.createdAt ? 1 : -1) : a.fileName < b.fileName ? 1 : -1))
  return entries
}

export function readSnapshotFile(filePath) {
  let snapshot
  try {
    snapshot = JSON.parse(fs.readFileSync(filePath, 'utf8'))
  } catch (error) {
    throw snapshotError(`cannot read snapshot file ${filePath}: ${error?.message ?? error}`)
  }
  validateSnapshot(snapshot)
  return snapshot
}

export function readSnapshotById(snapshotsDir, snapshotId) {
  if (typeof snapshotId !== 'string' || snapshotId.length === 0) throw snapshotError('snapshotId is required')
  if (snapshotId.includes('/') || snapshotId.includes('\\') || snapshotId.includes('..') || snapshotId.includes('\0')) {
    throw snapshotError('invalid snapshotId')
  }
  const fileName = snapshotId.endsWith('.json') ? snapshotId : `${snapshotId}.json`
  const resolved = path.resolve(snapshotsDir, fileName)
  const base = path.resolve(snapshotsDir)
  if (!resolved.startsWith(base + path.sep)) throw snapshotError('invalid snapshotId')
  if (!fs.existsSync(resolved)) throw snapshotError(`snapshot not found: ${snapshotId}`, 'not_found')
  return { id: fileName.replace(/\.json$/, ''), fileName, path: resolved, snapshot: readSnapshotFile(resolved) }
}

function tableColumns(conn, table) {
  return conn.prepare(`PRAGMA table_info("${table.replaceAll('"', '""')}")`).all().map((row) => row.name)
}

function insertRow(conn, table, row, columns) {
  const usable = columns.filter((column) => Object.hasOwn(row, column))
  if (usable.length === 0) {
    conn.prepare(`INSERT INTO "${table}" DEFAULT VALUES`).run()
    return
  }
  const quoted = usable.map((column) => `"${column.replaceAll('"', '""')}"`).join(', ')
  const placeholders = usable.map(() => '?').join(', ')
  const values = usable.map((column) => row[column] ?? null)
  conn.prepare(`INSERT INTO "${table}" (${quoted}) VALUES (${placeholders})`).run(...values)
}

function defaultIds() {
  return { next: (prefix = '') => `${prefix ? `${prefix}_` : ''}${Math.random().toString(36).slice(2)}${Date.now().toString(36)}` }
}

export function restoreSnapshot({
  conn,
  snapshot,
  snapshotsDir,
  clock,
  appVersion = '0.1.0',
  secretValues = [],
  ids = defaultIds(),
  confirm = false,
  snapshotId,
} = {}) {
  if (confirm !== true) throw snapshotError('snapshot restore requires confirm: true', 'confirm_required')
  validateSnapshot(snapshot)
  let preRestoreSnapshotId = null
  if (snapshotsDir) {
    const pre = storeSnapshot({ conn, snapshotsDir, reason: 'pre-restore', clock, appVersion, secretValues })
    preRestoreSnapshotId = pre.id
  }
  const now = clock.now()
  const tablesToClear = [...SNAPSHOT_TABLES, ...SNAPSHOT_EXCLUDED_TABLES]
  let newRevision
  conn.exec('BEGIN IMMEDIATE')
  try {
    for (const table of tablesToClear.reverse()) {
      if (tableExists(conn, table)) conn.prepare(`DELETE FROM "${table}"`).run()
    }
    // Import snapshot tables in dependency order; confirm_tokens are intentionally discarded.
    const importOrder = ['channels', 'ideas', 'articles', 'article_versions', 'publications', 'tasks', 'comments', 'events', 'artifacts', 'entity_links', 'settings']
    for (const table of importOrder) {
      if (!tableExists(conn, table)) continue
      const columns = tableColumns(conn, table)
      for (const row of snapshot.tables[table] ?? []) {
        if (isPlainObject(row)) insertRow(conn, table, row, columns)
      }
    }
    // meta: restore snapshot meta row(s), then enforce revision = snapshot.revision + 1.
    newRevision = snapshot.revision + 1
    if (tableExists(conn, 'meta')) {
      const metaColumns = tableColumns(conn, 'meta')
      const metaRows = snapshot.tables.meta ?? []
      for (const row of metaRows) if (isPlainObject(row)) insertRow(conn, 'meta', row, metaColumns)
      const existing = conn.prepare('SELECT COUNT(*) AS n FROM meta').get()
      if (!existing || Number(existing.n) === 0) {
        conn.prepare('INSERT INTO meta (schema_version, revision, last_snapshot_revision, install_id, updated_at) VALUES (?, ?, ?, ?, ?)').run(SNAPSHOT_SCHEMA_VERSION, newRevision, 0, ids.next('install'), now)
      } else {
        conn.prepare('UPDATE meta SET schema_version = ?, revision = ?, updated_at = ?').run(SNAPSHOT_SCHEMA_VERSION, newRevision, now)
        const current = conn.prepare('SELECT install_id FROM meta LIMIT 1').get()
        if (!current || typeof current.install_id !== 'string' || current.install_id.length === 0) {
          conn.prepare('UPDATE meta SET install_id = ?').run(ids.next('install'))
        }
      }
    }
    // Defensive: confirm_tokens and jobs are always empty after restore.
    if (tableExists(conn, 'confirm_tokens')) conn.prepare('DELETE FROM confirm_tokens').run()
    if (tableExists(conn, 'jobs')) conn.prepare('DELETE FROM jobs').run()
    if (tableExists(conn, 'events')) {
      const actor = JSON.stringify({ type: 'system', id: 'snapshot-restore' })
      const payload = JSON.stringify({ snapshotId: snapshotId ?? null, revision: newRevision })
      const eventId = ids.next('event')
      conn.prepare('INSERT INTO events (id, entity_type, entity_id, action, actor_json, payload_json, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)')
        .run(eventId, 'system', 'snapshot', 'snapshot.restored', actor, payload, now)
    }
    conn.exec('COMMIT')
  } catch (error) {
    try { conn.exec('ROLLBACK') } catch { /* ignore */ }
    throw error
  }
  return { snapshotId: snapshotId ?? null, revision: newRevision, restoredAt: now, preRestoreSnapshotId }
}

export function applyStartupSnapshot({ conn, snapshotsDir, clock, appVersion = '0.1.0', secretValues = [] } = {}) {
  const meta = readMetaRow(conn)
  if (meta === null) return null
  if (Number(meta.revision) === Number(meta.last_snapshot_revision)) return null
  const stored = storeSnapshot({ conn, snapshotsDir, reason: 'startup', clock, appVersion, secretValues })
  conn.prepare('UPDATE meta SET last_snapshot_revision = ? WHERE rowid = (SELECT rowid FROM meta LIMIT 1)').run(Number(meta.revision))
  return stored
}

export function createSnapshotService({
  conn,
  snapshotsDir,
  clock,
  appVersion = '0.1.0',
  ids = defaultIds(),
  getSecretValues = () => [],
} = {}) {
  const secretValues = () => {
    try {
      const value = typeof getSecretValues === 'function' ? getSecretValues() : getSecretValues
      return Array.isArray(value) ? value : []
    } catch { return [] }
  }
  return {
    snapshotsDir,
    build({ reason = 'manual' } = {}) {
      return buildSnapshot({ conn, reason, clock, appVersion })
    },
    writeStored({ reason = 'manual' } = {}) {
      return storeSnapshot({ conn, snapshotsDir, reason, clock, appVersion, secretValues: secretValues() })
    },
    exportToFile(outFile, { reason = 'manual', snapshot } = {}) {
      if (!outFile) throw snapshotError('outFile is required')
      const value = snapshot ?? buildSnapshot({ conn, reason, clock, appVersion })
      const written = writeSnapshotFile({ snapshot: value, filePath: outFile, secretValues: secretValues() })
      return { out: written.path, bytes: written.bytes, revision: value.revision, reason: value.reason }
    },
    list() {
      return listSnapshots(snapshotsDir)
    },
    read(snapshotId) {
      return readSnapshotById(snapshotsDir, snapshotId)
    },
    restore({ snapshotId, snapshotPath, confirm = false } = {}) {
      let loaded
      if (snapshotPath) {
        const snapshot = readSnapshotFile(snapshotPath)
        loaded = { id: path.basename(snapshotPath).replace(/\.json$/, ''), snapshot }
      } else {
        const found = readSnapshotById(snapshotsDir, snapshotId)
        loaded = { id: found.id, snapshot: found.snapshot }
      }
      return restoreSnapshot({ conn, snapshot: loaded.snapshot, snapshotsDir, clock, appVersion, secretValues: secretValues(), ids, confirm, snapshotId: loaded.id })
    },
    restoreFile(filePath, { confirm = false } = {}) {
      return this.restore({ snapshotPath: filePath, confirm })
    },
    triggerStartup() {
      return applyStartupSnapshot({ conn, snapshotsDir, clock, appVersion, secretValues: secretValues() })
    },
    prune(keep = 10) {
      return pruneSnapshots(snapshotsDir, keep)
    },
  }
}
