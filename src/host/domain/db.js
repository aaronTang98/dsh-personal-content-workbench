// SQLite (node:sqlite DatabaseSync) open/migrate/seed/write-transaction helpers (contract §2.2).
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { DatabaseSync } from 'node:sqlite'
import { DEFAULT_CHANNELS, PHASE1_TABLES, APP_VERSION } from './schema.js'
import { storeSnapshot, applyStartupSnapshot, readMetaRow } from './snapshot.js'

export const DEFAULT_MIGRATIONS_DIR = fileURLToPath(new URL('./migrations', import.meta.url))

function dbError(message, code, cause) {
  const error = new Error(message)
  error.code = code
  if (cause !== undefined) error.cause = cause
  return error
}

export function applyConnectionPragmas(conn) {
  conn.exec('PRAGMA journal_mode=WAL')
  conn.exec('PRAGMA busy_timeout=5000')
  conn.exec('PRAGMA foreign_keys=ON')
}

export function openDatabase({ dbPath, openDb, pragmas = true } = {}) {
  if (typeof dbPath !== 'string' || dbPath.length === 0) throw dbError('dbPath is required', 'bad_request')
  const opener = openDb ?? ((file) => new DatabaseSync(file))
  const conn = opener(dbPath)
  if (pragmas) applyConnectionPragmas(conn)
  return conn
}

export function tableExists(conn, table) {
  const row = conn.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name = ?").get(table)
  return row !== undefined && row !== null
}

export function listTables(conn) {
  return conn.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY name").all().map((row) => row.name)
}

export function readSchemaVersion(conn) {
  if (!tableExists(conn, 'meta')) return 0
  const row = conn.prepare('SELECT schema_version FROM meta LIMIT 1').get()
  return row ? Number(row.schema_version) : 0
}

export function migrationsFromDisk(migrationsDir = DEFAULT_MIGRATIONS_DIR) {
  if (!fs.existsSync(migrationsDir)) throw dbError(`migrations directory not found: ${migrationsDir}`, 'migration_invalid')
  const names = fs.readdirSync(migrationsDir).filter((name) => name.endsWith('.sql')).sort()
  const migrations = []
  const seen = new Set()
  for (const name of names) {
    const match = /^(\d+)_/.exec(name)
    if (!match) throw dbError(`migration file must start with a numeric version: ${name}`, 'migration_invalid')
    const version = Number(match[1])
    if (!Number.isInteger(version) || version <= 0 || seen.has(version)) {
      throw dbError(`invalid or duplicate migration version in ${name}`, 'migration_invalid')
    }
    seen.add(version)
    migrations.push({ version, name, sql: fs.readFileSync(path.join(migrationsDir, name), 'utf8') })
  }
  migrations.sort((a, b) => a.version - b.version)
  for (let i = 1; i < migrations.length; i += 1) {
    if (migrations[i].version === migrations[i - 1].version) throw dbError('duplicate migration version', 'migration_invalid')
  }
  return migrations
}

export function runMigrations({
  conn,
  migrationsDir = DEFAULT_MIGRATIONS_DIR,
  snapshotsDir,
  clock,
  appVersion = APP_VERSION,
  ids,
  secretValues = [],
} = {}) {
  if (!conn) throw dbError('runMigrations requires a connection', 'migration_failed')
  if (!clock) throw dbError('runMigrations requires a clock', 'migration_failed')
  const migrations = migrationsFromDisk(migrationsDir)
  const currentVersion = readSchemaVersion(conn)
  const pending = migrations.filter((migration) => migration.version > currentVersion)
  if (pending.length === 0) {
    return { applied: [], schemaVersion: currentVersion, preMigrateSnapshot: null }
  }
  const latestVersion = pending[pending.length - 1].version
  let preMigrateSnapshot = null
  if (snapshotsDir) {
    preMigrateSnapshot = storeSnapshot({
      conn,
      snapshotsDir,
      reason: 'pre-migrate',
      clock,
      appVersion,
      secretValues,
      oldSchemaVersion: currentVersion,
    })
  }
  let txStarted = false
  try {
    conn.exec('BEGIN IMMEDIATE')
    txStarted = true
    for (const migration of pending) {
      try {
        conn.exec(migration.sql)
      } catch (error) {
        throw dbError(`migration ${migration.name} failed: ${error?.message ?? error}`, 'migration_failed', error)
      }
    }
    if (!tableExists(conn, 'meta')) throw dbError('migrations must create the meta table', 'migration_failed')
    const meta = readMetaRow(conn)
    const now = clock.now()
    if (meta === null) {
      conn.prepare('INSERT INTO meta (schema_version, revision, last_snapshot_revision, install_id, updated_at) VALUES (?, ?, ?, ?, ?)')
        .run(latestVersion, 0, 0, ids?.next?.('install') ?? randomInstallId(), now)
    } else {
      conn.prepare('UPDATE meta SET schema_version = ?, updated_at = ? WHERE rowid = (SELECT rowid FROM meta LIMIT 1)').run(latestVersion, now)
    }
    conn.exec('COMMIT')
    txStarted = false
    return {
      applied: pending.map((migration) => migration.name),
      schemaVersion: latestVersion,
      preMigrateSnapshot,
    }
  } catch (error) {
    if (txStarted) {
      try { conn.exec('ROLLBACK') } catch { /* ignore */ }
    }
    if (error?.code === 'migration_failed') throw error
    throw dbError(`migration failed: ${error?.message ?? error}`, 'migration_failed', error)
  }
}

function randomInstallId() {
  return `install_${Math.random().toString(36).slice(2)}${Date.now().toString(36)}`
}

function normalizeChannelSeed(channel) {
  const configJson = typeof channel.config_json === 'string' ? channel.config_json : JSON.stringify(channel.config ?? {})
  const capabilitiesJson = typeof channel.capabilities_json === 'string' ? channel.capabilities_json : JSON.stringify(channel.capabilities ?? {})
  return {
    id: channel.id,
    adapterId: channel.adapter_id ?? channel.adapterId,
    name: channel.name ?? channel.id,
    enabled: channel.enabled === undefined ? 1 : Number(channel.enabled) ? 1 : 0,
    configJson,
    capabilitiesJson,
  }
}

export function seedChannels({ conn, clock, channels = DEFAULT_CHANNELS } = {}) {
  if (!conn || !clock) throw dbError('seedChannels requires conn and clock', 'bad_request')
  const now = clock.now()
  let inserted = 0
  const stmt = conn.prepare('INSERT OR IGNORE INTO channels (id, adapter_id, name, enabled, config_json, capabilities_json, capabilities_verified_at, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)')
  for (const raw of channels) {
    const seed = normalizeChannelSeed(raw)
    const result = stmt.run(seed.id, seed.adapterId, seed.name, seed.enabled, seed.configJson, seed.capabilitiesJson, raw.capabilities_verified_at ?? raw.capabilitiesVerifiedAt ?? null, now, now)
    inserted += Number(result.changes ?? 0)
  }
  return inserted
}

export function loadChannels(conn) {
  const rows = conn.prepare('SELECT id, adapter_id, name, enabled, config_json, capabilities_json, capabilities_verified_at, created_at, updated_at FROM channels ORDER BY id').all()
  return rows.map((row) => ({
    id: row.id,
    adapterId: row.adapter_id,
    name: row.name,
    enabled: Number(row.enabled) === 1,
    config: safeParseJson(row.config_json, {}),
    capabilities: safeParseJson(row.capabilities_json, {}),
    capabilitiesVerifiedAt: row.capabilities_verified_at ?? null,
    createdAt: Number(row.created_at),
    updatedAt: Number(row.updated_at),
  }))
}

function safeParseJson(text, fallback) {
  try { return JSON.parse(text) } catch { return fallback }
}

export function createDbService({ conn, dbPath, clock, ids, appVersion = APP_VERSION } = {}) {
  const service = {
    connection: conn,
    dbPath,
    appVersion,
    prepare(sql) { return conn.prepare(sql) },
    exec(sql) { return conn.exec(sql) },
    query(sql, ...params) { return conn.prepare(sql).all(...params) },
    get(sql, ...params) { return conn.prepare(sql).get(...params) },
    run(sql, ...params) { return conn.prepare(sql).run(...params) },
    getMeta() {
      const row = readMetaRow(conn)
      if (!row) return null
      return {
        schemaVersion: Number(row.schema_version),
        revision: Number(row.revision),
        lastSnapshotRevision: Number(row.last_snapshot_revision),
        installId: row.install_id,
        updatedAt: Number(row.updated_at),
      }
    },
    getRevision() {
      const row = conn.prepare('SELECT revision FROM meta LIMIT 1').get()
      return row ? Number(row.revision) : 0
    },
    setMeta(patch = {}) {
      const row = readMetaRow(conn)
      if (!row) throw dbError('meta row is missing', 'internal')
      const map = {
        schema_version: patch.schema_version ?? patch.schemaVersion ?? row.schema_version,
        revision: patch.revision ?? row.revision,
        last_snapshot_revision: patch.last_snapshot_revision ?? patch.lastSnapshotRevision ?? row.last_snapshot_revision,
        install_id: patch.install_id ?? patch.installId ?? row.install_id,
        updated_at: patch.updated_at ?? patch.updatedAt ?? row.updated_at,
      }
      conn.prepare('UPDATE meta SET schema_version = ?, revision = ?, last_snapshot_revision = ?, install_id = ?, updated_at = ? WHERE rowid = (SELECT rowid FROM meta LIMIT 1)')
        .run(map.schema_version, map.revision, map.last_snapshot_revision, map.install_id, map.updated_at)
      return this.getMeta()
    },
    transaction(fn) {
      if (typeof fn !== 'function') throw dbError('transaction requires a function', 'bad_request')
      conn.exec('BEGIN IMMEDIATE')
      try {
        const result = fn(service)
        const now = clock.now()
        conn.prepare('UPDATE meta SET revision = revision + 1, updated_at = ? WHERE rowid = (SELECT rowid FROM meta LIMIT 1)').run(now)
        conn.exec('COMMIT')
        return result
      } catch (error) {
        try { conn.exec('ROLLBACK') } catch { /* ignore */ }
        throw error
      }
    },
    close() {
      try { conn.close() } catch { /* ignore */ }
    },
  }
  return service
}

export function initializeDatabase({
  dataDir,
  dbPath,
  conn: injectedConn,
  openDb,
  migrationsDir = DEFAULT_MIGRATIONS_DIR,
  snapshotsDir,
  clock,
  appVersion = APP_VERSION,
  ids,
  secretValues = [],
  channels,
  startupSnapshot = true,
  pragmas = true,
} = {}) {
  if (!clock) throw dbError('initializeDatabase requires a clock', 'bad_request')
  const resolvedDbPath = dbPath ?? path.join(dataDir, 'workbench.db')
  const conn = injectedConn ?? openDatabase({ dbPath: resolvedDbPath, openDb, pragmas })
  if (injectedConn && pragmas) applyConnectionPragmas(conn)
  const migrationResult = runMigrations({ conn, migrationsDir, snapshotsDir, clock, appVersion, ids, secretValues })
  seedChannels({ conn, clock, channels: channels ?? DEFAULT_CHANNELS })
  const dbService = createDbService({ conn, dbPath: resolvedDbPath, clock, ids, appVersion })
  let startupRecord = null
  if (startupSnapshot && snapshotsDir) {
    startupRecord = applyStartupSnapshot({ conn, snapshotsDir, clock, appVersion, secretValues })
  }
  return { conn, dbPath: resolvedDbPath, dbService, migrationResult, startupSnapshot: startupRecord, tables: listTables(conn) }
}

export { PHASE1_TABLES }
