// CLI: npm run snapshot:restore -- --data-dir <dir> --in <file> --yes [--allow-prod]
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import crypto from 'node:crypto'
import { APP_VERSION } from '../src/host/domain/schema.js'
import { initializeDatabase } from '../src/host/domain/db.js'
import { readSnapshotFile, restoreSnapshot } from '../src/host/domain/snapshot.js'
import { assertNotProductionDataDir, expandTilde } from '../src/host/domain/paths.js'

function parseArgs(argv) {
  const args = { allowProd: false, yes: false }
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i]
    if (arg === '--data-dir') args.dataDir = argv[++i]
    else if (arg === '--in') args.inFile = argv[++i]
    else if (arg === '--yes') args.yes = true
    else if (arg === '--allow-prod') args.allowProd = true
    else throw new Error(`unknown argument: ${arg}`)
  }
  if (!args.dataDir) throw new Error('--data-dir is required')
  if (!args.inFile) throw new Error('--in is required')
  if (!args.yes) throw new Error('--yes is required to restore a snapshot')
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
  const snapshot = readSnapshotFile(path.resolve(expandTilde(args.inFile, homeDir)))
  fs.mkdirSync(dataDir, { recursive: true, mode: 0o700 })
  const clock = { now: () => Date.now(), nowIso: () => new Date().toISOString() }
  const ids = { next: (prefix = '') => `${prefix ? `${prefix}_` : ''}${crypto.randomUUID()}` }
  const dbPath = path.join(dataDir, 'workbench.db')
  const snapshotsDir = path.join(dataDir, 'snapshots')
  fs.mkdirSync(snapshotsDir, { recursive: true })
  const initialized = initializeDatabase({
    dataDir,
    dbPath,
    snapshotsDir,
    clock,
    appVersion: APP_VERSION,
    ids,
    secretValues: readKnownSecrets(dataDir),
    startupSnapshot: false,
  })
  try {
    const result = restoreSnapshot({
      conn: initialized.conn,
      snapshot,
      snapshotsDir,
      clock,
      appVersion: APP_VERSION,
      secretValues: readKnownSecrets(dataDir),
      ids,
      confirm: true,
      snapshotId: path.basename(args.inFile).replace(/\.json$/, ''),
    })
    console.log(JSON.stringify({ ok: true, dataDir, ...result }, null, 2))
  } finally {
    initialized.dbService.close()
  }
} catch (error) {
  console.error(`snapshot-restore: ${error?.message ?? error}`)
  process.exitCode = 1
}
