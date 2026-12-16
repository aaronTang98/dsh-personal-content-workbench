import os from 'node:os'
import path from 'node:path'

export function expandTilde(value) {
  if (typeof value !== 'string') return value
  if (value === '~') return os.homedir()
  if (value.startsWith('~/')) return path.join(os.homedir(), value.slice(2))
  return value
}

export function defaultDataDir() {
  return path.resolve(os.homedir(), '.dsh', 'personal-content-workbench')
}

export function isProductionDataDir(dir) {
  return path.resolve(String(dir)) === defaultDataDir()
}

export function assertNotProductionDataDir(dataDir, { allowProd = false } = {}) {
  if (!allowProd && isProductionDataDir(dataDir)) {
    const error = new Error(`refusing to operate on the production data directory without --allow-prod: ${path.resolve(String(dataDir))}`)
    error.code = 'production_data_dir_forbidden'
    throw error
  }
}

export function assertTestDataDirAllowed(dataDir, { env = process.env } = {}) {
  const nodeEnv = env.NODE_ENV
  const allowProd = env.PCW_ALLOW_PROD_DATA === '1'
  if (nodeEnv === 'test' && isProductionDataDir(dataDir) && !allowProd) {
    const error = new Error(`refusing to use the production data directory (${defaultDataDir()}) while NODE_ENV=test; pass a /tmp dataDir or PCW_ALLOW_PROD_DATA=1`)
    error.code = 'production_data_dir_forbidden'
    throw error
  }
  return true
}

export function resolveDirs(config = {}, overrides = {}) {
  const dataDir = path.resolve(String(config.dataDir ?? defaultDataDir()))
  const pick = (overrideKey, configKey, fallback) => {
    const override = overrides[overrideKey]
    if (typeof override === 'string' && override.length > 0) return path.resolve(override)
    const cfg = config[configKey] ?? config.dirs?.[configKey]
    if (typeof cfg === 'string' && cfg.length > 0) return path.resolve(cfg)
    return path.resolve(fallback)
  }
  return {
    dataDir,
    snapshotsDir: pick('snapshotsDir', 'snapshotsDir', path.join(dataDir, 'snapshots')),
    exportsDir: pick('exportDir', 'exportDir', path.join(dataDir, 'exports')),
    artifactsDir: pick('artifactsDir', 'artifactsDir', path.join(dataDir, 'artifacts')),
    logsDir: pick('logsDir', 'logsDir', path.join(dataDir, 'logs', 'jobs')),
    cacheDir: pick('cacheDir', 'cacheDir', path.join(dataDir, 'cache', 'yuque-images')),
    tmpDir: pick('tmpDir', 'tmpDir', path.join(dataDir, 'tmp')),
  }
}
