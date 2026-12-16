// CLI: npm run snapshot:export -- --data-dir <dir> --out <file> [--allow-prod]
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { APP_VERSION } from '../src/host/domain/schema.js'
import { buildSnapshot, writeSnapshotFile } from '../src/host/domain/snapshot.js'
import { assertNotProductionDataDir, expandTilde } from '../src/host/domain/paths.js'

function parseArgs(argv) {
  const args = { allowProd: false }
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i]
    if (arg === '--data-dir') args.dataDir = argv[++i]
    else if (arg === '--out') args.out = argv[++i]
    else if (arg === '--allow-prod') args.allowProd = true
    else throw new Error(`unknown argument: ${arg}`)
  }
  if (!args.dataDir) throw new Error('--data-dir is required')
  if (!args.out) throw new Error('--out is required')
  return args
}

function readKnownSecrets(dataDir) {
  const file = path.join(dataDir, 'secrets.json')
  try {
    if (!fs.existsSync(file)) return []
    const parsed = JSON.parse(fs.readFileSync(file, 'utf8'))
    return Object.values(parsed?.secrets ?? {}).filter((value) => typeof value === 'string' && value.length > 0)
  } catch {
    return []
  }
}

try {
  const args = parseArgs(process.argv.slice(2))
  const homeDir = process.env.HOME || os.homedir()
  const dataDir = path.resolve(expandTilde(args.dataDir, homeDir))
  assertNotProductionDataDir(dataDir, { allowProd: args.allowProd, homeDir })
  const dbPath = path.join(dataDir, 'workbench.db')
  if (!fs.existsSync(dbPath)) throw new Error(`database not found: ${dbPath}`)
  const conn = new DatabaseSync(dbPath)
  try {
    const clock = { now: () => Date.now(), nowIso: () => new Date().toISOString() }
    const snapshot = buildSnapshot({ conn, reason: 'manual', clock, appVersion: APP_VERSION })
    const written = writeSnapshotFile({ snapshot, filePath: path.resolve(expandTilde(args.out, homeDir)), secretValues: readKnownSecrets(dataDir) })
    console.log(JSON.stringify({ ok: true, out: written.path, bytes: written.bytes, revision: snapshot.revision, reason: snapshot.reason, schema_version: snapshot.schema_version }, null, 2))
  } finally {
    try { conn.close() } catch { /* ignore */ }
  }
} catch (error) {
  console.error(`snapshot-export: ${error?.message ?? error}`)
  process.exitCode = 1
}
