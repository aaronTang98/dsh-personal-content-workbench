import fs from 'node:fs'
import path from 'node:path'

export function makeTempEnv(prefix = 'pcw-test-') {
  const root = fs.mkdtempSync(path.join('/tmp', prefix))
  const homeDir = path.join(root, 'home')
  fs.mkdirSync(homeDir, { recursive: true, mode: 0o700 })
  const prodDataDir = path.join(homeDir, '.dsh', 'personal-content-workbench')
  const dataDir = path.join(root, 'data')
  const dirs = {
    dataDir,
    snapshotsDir: path.join(dataDir, 'snapshots'),
    exportDir: path.join(dataDir, 'exports'),
    artifactsDir: path.join(dataDir, 'artifacts'),
    logsDir: path.join(dataDir, 'logs', 'jobs'),
    cacheDir: path.join(dataDir, 'cache', 'yuque-images'),
    tmpDir: path.join(dataDir, 'tmp'),
  }
  const legacyTokenFile = path.join(root, 'legacy-yuque-token')
  let cleaned = false
  const cleanup = () => {
    if (cleaned) return
    cleaned = true
    try { fs.rmSync(root, { recursive: true, force: true }) } catch { /* ignore */ }
  }
  process.once('exit', cleanup)
  return {
    root,
    homeDir,
    prodDataDir,
    fakeProdDataDir: prodDataDir,
    ...dirs,
    legacyTokenFile,
    cleanup,
    isCleaned: () => cleaned,
  }
}
