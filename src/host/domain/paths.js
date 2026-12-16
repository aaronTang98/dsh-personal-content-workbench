import os from 'node:os'
import path from 'node:path'

export function resolveHomeDir(homeDir) {
  if (typeof homeDir === 'string' && homeDir.trim().length > 0) return path.resolve(homeDir)
  return os.homedir()
}

export function expandTilde(value, homeDir) {
  if (typeof value !== 'string') return value
  const home = resolveHomeDir(homeDir)
  if (value === '~') return home
  if (value.startsWith('~/')) return path.join(home, value.slice(2))
  return value
}

export function defaultDataDir(homeDir) {
  return path.resolve(resolveHomeDir(homeDir), '.dsh', 'personal-content-workbench')
}

export function defaultLegacyTokenFile(homeDir) {
  return path.join(resolveHomeDir(homeDir), '.dsh', 'secrets', 'yuque-token')
}

export function isProductionDataDir(dir, { homeDir } = {}) {
  return path.resolve(String(dir)) === defaultDataDir(homeDir)
}

export function assertNotProductionDataDir(dataDir, { allowProd = false, homeDir } = {}) {
  if (!allowProd && isProductionDataDir(dataDir, { homeDir })) {
    const error = new Error(`refusing to operate on the production data directory without --allow-prod: ${path.resolve(String(dataDir))}`)
    error.code = 'production_data_dir_forbidden'
    throw error
  }
}

export function assertTestDataDirAllowed(dataDir, { env = process.env, homeDir } = {}) {
  const nodeEnv = env.NODE_ENV
  const allowProd = env.PCW_ALLOW_PROD_DATA === '1'
  if (nodeEnv === 'test' && isProductionDataDir(dataDir, { homeDir }) && !allowProd) {
    const error = new Error(`refusing to use the production data directory (${defaultDataDir(homeDir)}) while NODE_ENV=test; pass a /tmp dataDir or PCW_ALLOW_PROD_DATA=1`)
    error.code = 'production_data_dir_forbidden'
    throw error
  }
  return true
}

export function resolveDirs(config = {}, overrides = {}, options = {}) {
  const homeDir = options.homeDir ?? config.homeDir ?? os.homedir()
  const dataDir = path.resolve(expandTilde(String(config.dataDir ?? defaultDataDir(homeDir)), homeDir))
  const pick = (overrideKey, configKey, fallback) => {
    const override = overrides[overrideKey]
    if (typeof override === 'string' && override.length > 0) return path.resolve(expandTilde(override, homeDir))
    const cfg = config[configKey] ?? config.dirs?.[configKey]
    if (typeof cfg === 'string' && cfg.length > 0) return path.resolve(expandTilde(cfg, homeDir))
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
