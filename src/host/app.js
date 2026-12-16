// Pure-Node workbench container, dependency injection and config resolution (contract §7.1/§12).
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import crypto from 'node:crypto'
import { createCredentialStore } from './dsh/credentials.js'
import { readConfigFallback } from './dsh/config.js'
import { createSecretsRegistry } from './domain/redact.js'
import { DEFAULT_CHANNELS, APP_VERSION } from './domain/schema.js'
import { initializeDatabase, loadChannels } from './domain/db.js'
import { createSnapshotService } from './domain/snapshot.js'
import { createExec } from './domain/exec.js'
import { createLinksService } from './domain/links.js'
import { createIdeasService } from './domain/ideas.js'
import { createArticlesService } from './domain/articles.js'
import { createVersionsService } from './domain/versions.js'
import { createEventsService } from './domain/events.js'
import { createConfirmService } from './domain/confirm.js'
import { createLoggingService } from './domain/logging.js'
import { createArtifactsService } from './domain/artifacts.js'
import { createExportsService } from './domain/exports.js'
import { createJobsService } from './domain/jobs.js'
import { createQueueService } from './domain/queue.js'
import { createTasksService } from './domain/tasks.js'
import { createCommentsService } from './domain/comments.js'
import { createDefaultAdapters } from './channels/index.js'
import { createYuqueSource } from './sources/yuque.js'
import { createContentApiHandler } from './http.js'
import { createContentTools, registerContentTools } from './tools.js'
import { assertTestDataDirAllowed, defaultDataDir, defaultLegacyTokenFile, expandTilde, resolveDirs } from './domain/paths.js'

export { createContentApiHandler, createContentTools, registerContentTools }
export { defaultDataDir, defaultLegacyTokenFile }

// NOTE: no real homedir is frozen at module load time. dataDir/legacyTokenFile defaults
// are resolved against `homeDir` (deps.homeDir, default os.homedir()) inside resolveConfig/createWorkbench.
export const DEFAULT_CONFIG = {
  appVersion: APP_VERSION,
  dataDir: '',
  yuque: {
    baseUrl: 'https://www.yuque.com',
    repo: 'baitangcoffee/blog',
    timeoutMs: 30000,
    legacyTokenFile: '~/.dsh/secrets/yuque-token',
  },
  wechat: { baseUrl: 'https://api.weixin.qq.com' },
  confirmTtlMs: 600000,
  blogRepoDir: '',
  siteBaseUrl: '',
  pagesRepoUrl: '',
  nodePath: '',
  npmPath: '',
  syncScript: '',
  reviewScript: '',
  indexScript: '',
  buildCommand: '',
  deployCommand: '',
  previewTimeoutMs: 300000,
  deployTimeoutMs: 600000,
  trust: { allowedHosts: [], allowedOrigins: [] },
  queue: { maxConcurrent: 2, jobTimeoutDefaults: {} },
  credentials: { backend: 'file' },
}

function isPlainObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

export function deepMerge(...sources) {
  const out = {}
  for (const source of sources) {
    if (!isPlainObject(source)) continue
    for (const [key, value] of Object.entries(source)) {
      if (value === undefined) continue
      if (isPlainObject(value)) {
        out[key] = deepMerge(isPlainObject(out[key]) ? out[key] : {}, value)
      } else {
        out[key] = value
      }
    }
  }
  return out
}

function hasOwnKeys(object) {
  return isPlainObject(object) && Object.keys(object).length > 0
}

export function configFromEnv(env = process.env) {
  const layer = {}
  if (typeof env?.PCW_DATA_DIR === 'string' && env.PCW_DATA_DIR.trim() !== '') layer.dataDir = env.PCW_DATA_DIR.trim()
  if (typeof env?.PCW_CONFIRM_TTL_MS === 'string' && env.PCW_CONFIRM_TTL_MS.trim() !== '') {
    const value = Number(env.PCW_CONFIRM_TTL_MS)
    if (Number.isFinite(value) && value >= 0) layer.confirmTtlMs = value
  }
  return layer
}

/**
 * Merge config layers: defaults < plugin config (or <dataDir>/config.json) < PCW_* env < direct config.
 * `deps.dataDir` is applied by createWorkbench after resolveConfig (highest dataDir override).
 */
export function resolveConfig({ config = {}, pluginConfig, env = process.env, configFile, homeDir } = {}) {
  const direct = isPlainObject(config) ? config : {}
  const plugin = isPlainObject(pluginConfig) ? pluginConfig : {}
  const envLayer = configFromEnv(env)
  const resolvedHome = typeof homeDir === 'string' && homeDir.trim() !== '' ? path.resolve(homeDir) : os.homedir()
  const defaultDir = defaultDataDir(resolvedHome)
  const defaultLegacy = defaultLegacyTokenFile(resolvedHome)
  const directDataDir = typeof direct.dataDir === 'string' && direct.dataDir.trim() !== '' ? direct.dataDir.trim() : undefined
  const envDataDir = envLayer.dataDir
  const pluginDataDir = typeof plugin.dataDir === 'string' && plugin.dataDir.trim() !== '' ? plugin.dataDir.trim() : undefined
  const preliminaryDataDir = path.resolve(expandTilde(String(directDataDir ?? envDataDir ?? pluginDataDir ?? defaultDir), resolvedHome))
  let fileConfig = null
  if (!hasOwnKeys(plugin)) {
    const file = configFile ?? path.join(preliminaryDataDir, 'config.json')
    if (fs.existsSync(file)) {
      let parsed
      try {
        parsed = JSON.parse(fs.readFileSync(file, 'utf8'))
      } catch (error) {
        const wrapped = new Error(`invalid config file ${file}: ${error?.message ?? error}`)
        wrapped.code = 'config_invalid'
        throw wrapped
      }
      if (!isPlainObject(parsed)) {
        const error = new Error(`config file ${file} must contain an object`)
        error.code = 'config_invalid'
        throw error
      }
      fileConfig = parsed
    }
  }
  const pluginLayer = hasOwnKeys(plugin) ? plugin : fileConfig ?? {}
  const baseConfig = {
    ...DEFAULT_CONFIG,
    dataDir: defaultDir,
    yuque: { ...DEFAULT_CONFIG.yuque, legacyTokenFile: defaultLegacy },
  }
  const merged = deepMerge(baseConfig, pluginLayer, envLayer, direct)
  if (typeof merged.dataDir !== 'string' || merged.dataDir.trim() === '') merged.dataDir = defaultDir
  merged.dataDir = path.resolve(expandTilde(String(merged.dataDir), resolvedHome))
  merged.homeDir = resolvedHome
  if (typeof merged.yuque?.legacyTokenFile === 'string') {
    merged.yuque.legacyTokenFile = expandTilde(merged.yuque.legacyTokenFile, resolvedHome)
  }
  merged.appVersion = String(merged.appVersion ?? APP_VERSION)
  merged.confirmTtlMs = Number.isFinite(Number(merged.confirmTtlMs)) ? Number(merged.confirmTtlMs) : 600000
  merged.trust = isPlainObject(merged.trust) ? merged.trust : { allowedHosts: [], allowedOrigins: [] }
  merged.queue = isPlainObject(merged.queue) ? merged.queue : { maxConcurrent: 2, jobTimeoutDefaults: {} }
  return merged
}

function normalizeClock(clock) {
  if (clock && typeof clock.now === 'function') {
    return {
      now: () => Number(clock.now()),
      nowIso: () => (typeof clock.nowIso === 'function' ? String(clock.nowIso()) : new Date(Number(clock.now())).toISOString()),
    }
  }
  return { now: () => Date.now(), nowIso: () => new Date().toISOString() }
}

function ensureDirs(dirs, fsOps) {
  const mkdir = typeof fsOps?.mkdirSync === 'function' ? fsOps.mkdirSync.bind(fsOps) : fs.mkdirSync
  const chmod = typeof fsOps?.chmodSync === 'function' ? fsOps.chmodSync.bind(fsOps) : fs.chmodSync
  for (const dir of [dirs.dataDir, dirs.snapshotsDir, dirs.exportsDir, dirs.artifactsDir, dirs.logsDir, dirs.cacheDir, dirs.tmpDir]) {
    mkdir(dir, { recursive: true })
  }
  try { chmod(dirs.dataDir, 0o700) } catch { /* ignore platforms without chmod */ }
}

export function createWorkbench({ config = {}, deps = {} } = {}) {
  const env = deps.env ?? process.env
  const homeDir = typeof deps.homeDir === 'string' && deps.homeDir.trim().length > 0 ? path.resolve(deps.homeDir) : os.homedir()
  const directConfig = deepMerge(isPlainObject(config) ? config : {}, isPlainObject(deps.config) ? deps.config : {})
  const merged = resolveConfig({
    config: directConfig,
    pluginConfig: deps.pluginConfig,
    env,
    configFile: deps.configFile,
    homeDir,
  })
  if (typeof deps.dataDir === 'string' && deps.dataDir.length > 0) merged.dataDir = path.resolve(expandTilde(deps.dataDir, homeDir))
  const nodeEnv = env.NODE_ENV ?? process.env.NODE_ENV
  const allowProd = (env.PCW_ALLOW_PROD_DATA ?? process.env.PCW_ALLOW_PROD_DATA) === '1'
  assertTestDataDirAllowed(merged.dataDir, { env: { NODE_ENV: nodeEnv, PCW_ALLOW_PROD_DATA: allowProd ? '1' : '0' }, homeDir })

  const dirs = resolveDirs(merged, {
    snapshotsDir: deps.snapshotsDir,
    exportDir: deps.exportDir,
    artifactsDir: deps.artifactsDir,
    logsDir: deps.logsDir,
    cacheDir: deps.cacheDir,
    tmpDir: deps.tmpDir,
  }, { homeDir })
  const clock = normalizeClock(deps.clock)
  const ids = deps.ids ?? { next: (prefix = '') => `${prefix ? `${prefix}_` : ''}${crypto.randomUUID()}` }
  const randomBytes = deps.randomBytes ?? ((size) => crypto.randomBytes(size))
  const fsOps = deps.fsOps ?? fs
  const fetchImpl = deps.fetch ?? ((...args) => globalThis.fetch(...args))
  const exec = deps.exec ?? createExec()
  const resolveActor = deps.resolveActor ?? (() => ({ type: 'ui', id: 'ui:local' }))
  const trust = { ...(merged.trust ?? {}), ...(deps.trust ?? {}) }
  const queue = { ...(merged.queue ?? {}), ...(deps.queue ?? {}) }
  let secretsRegistry = deps.secretsRegistry ?? createSecretsRegistry()
  if (deps.credentials?.registry) secretsRegistry = deps.credentials.registry
  const credentials = deps.credentials ?? createCredentialStore({
    backend: deps.credentialsBackend ?? merged.credentials?.backend ?? 'file',
    filePath: path.join(dirs.dataDir, 'secrets.json'),
    legacyTokenFile: merged.yuque?.legacyTokenFile,
    secretsRegistry,
    dsh: deps.dshCredentials,
  })

  const defaultAdapters = createDefaultAdapters({ config: merged, clock, fetchImpl, exec, credentials, secretsRegistry, dirs, fsOps })
  const adapters = deps.adapters ?? defaultAdapters

  const defaultYuqueSource = createYuqueSource({ config: merged, credentials, secretsRegistry, fetchImpl })
  let conn = null
  let dbService = null
  let snapshotService = null
  let initError = null
  let migrationResult = null
  let startupSnapshot = null
  let channelsList = []
  const dbPath = path.join(dirs.dataDir, 'workbench.db')

  try {
    ensureDirs(dirs, fsOps)
    const init = initializeDatabase({
      dataDir: dirs.dataDir,
      dbPath,
      conn: deps.db,
      openDb: deps.openDb,
      migrationsDir: deps.migrationsDir,
      snapshotsDir: dirs.snapshotsDir,
      clock,
      appVersion: merged.appVersion,
      ids,
      secretValues: secretsRegistry.list(),
      channels: deps.channels ?? DEFAULT_CHANNELS,
      startupSnapshot: true,
    })
    conn = init.conn
    dbService = init.dbService
    migrationResult = init.migrationResult
    startupSnapshot = init.startupSnapshot
    channelsList = loadChannels(conn)
    snapshotService = createSnapshotService({
      conn,
      snapshotsDir: dirs.snapshotsDir,
      clock,
      appVersion: merged.appVersion,
      ids,
      getSecretValues: () => secretsRegistry.list(),
    })
  } catch (error) {
    initError = error
    try { conn?.close?.() } catch { /* ignore */ }
    conn = null
    dbService = null
    snapshotService = null
  }

  const eventsService = deps.events !== undefined
    ? deps.events
    : (dbService ? createEventsService({ db: dbService, clock, ids, secretsRegistry }) : null)
  const domainEvents = eventsService
  const confirmService = dbService ? createConfirmService({ db: dbService, clock, ids, randomBytes, config: merged, secretsRegistry }) : null
  const reviewProvider = deps.reviewProvider
  const loggingService = dbService
    ? createLoggingService({ logsDir: dirs.logsDir, secretsRegistry, fsOps, dataDir: dirs.dataDir, ...(merged.logs ?? {}) })
    : null
  const artifactsService = dbService
    ? createArtifactsService({ db: dbService, events: eventsService, clock, ids, dataDir: dirs.dataDir, artifactsDir: dirs.artifactsDir, exportsDir: dirs.exportsDir, secretsRegistry, fsOps, resolveActor, ...(deps.artifacts ?? {}) })
    : null
  const exportsService = createExportsService({ exportDir: dirs.exportsDir, dataDir: dirs.dataDir, secretsRegistry, fsOps })
  const jobsService = dbService
    ? createJobsService({ db: dbService, events: eventsService, clock, ids, logging: loggingService, dataDir: dirs.dataDir, secretsRegistry, resolveActor })
    : null
  const jobQueue = jobsService
    ? createQueueService({ jobs: jobsService, logging: loggingService, clock, ids, queueConfig: queue, secretsRegistry })
    : null
  let recoveredJobs = 0
  if (jobsService) {
    try {
      recoveredJobs = jobsService.recoverInterrupted({ actor: { type: 'system', id: 'queue' } })
    } catch (error) {
      if (!initError) initError = error
    }
  }
  let linksService = null
  let ideasService = null
  let articlesService = null
  let versionsService = null
  let tasksService = null
  let commentsService = null
  if (dbService) {
    linksService = createLinksService({ db: dbService, events: domainEvents, clock, ids, resolveActor })
    ideasService = createIdeasService({ db: dbService, events: domainEvents, clock, ids, resolveActor, links: linksService })
    articlesService = createArticlesService({ db: dbService, events: domainEvents, clock, ids, resolveActor, links: linksService, reviewProvider })
    versionsService = createVersionsService({ db: dbService, events: domainEvents, clock, ids, resolveActor, links: linksService })
    tasksService = createTasksService({ db: dbService, events: domainEvents, clock, ids, resolveActor, links: linksService })
    commentsService = createCommentsService({ db: dbService, events: domainEvents, clock, ids, resolveActor })
  }

  const services = {
    events: eventsService,
    jobs: jobsService,
    logs: loggingService,
    logging: loggingService,
    artifacts: artifactsService,
    exports: exportsService,
    /** Queue service (keeps T1 config fields maxConcurrent/jobTimeoutDefaults on the same object). */
    queue: jobQueue,
    confirm: confirmService,
    reviewProvider,
    links: linksService,
    ideas: ideasService,
    articles: articlesService,
    versions: versionsService,
    tasks: tasksService,
    comments: commentsService,
    defaultAdapters,
    yuqueSource: deps.yuqueSource ?? defaultYuqueSource,
    config: merged,
    appVersion: merged.appVersion,
    dataDir: merged.dataDir,
    dirs,
    dbPath,
    clock,
    ids,
    randomBytes,
    fetch: fetchImpl,
    exec,
    fsOps,
    credentials,
    secretsRegistry,
    trust,
    queueConfig: queue,
    recoveredJobs,
    resolveActor,
    adapters,
    channels: channelsList,
    db: dbService,
    snapshot: snapshotService,
    migrationResult,
    startupSnapshot,
    initError,
    sessionChecker: deps.sessionChecker ?? trust.sessionChecker,
    getConnection: deps.getConnection ?? (() => deps.connection),
  }

  const handler = createContentApiHandler({ services, config: merged })
  const tools = Array.isArray(deps.tools) ? deps.tools : createContentTools(services)
  let disposed = false
  const dispose = () => {
    if (disposed) return
    disposed = true
    try { jobQueue?.dispose?.() } catch { /* ignore */ }
    try {
      if (dbService) dbService.close()
      else if (conn) conn.close()
    } catch { /* ignore */ }
  }
  const ready = initError ? Promise.reject(initError) : Promise.resolve(services)
  ready.catch(() => { /* keep rejection for callers without unhandledRejection */ })
  return { services, handler, tools, dispose, ready }
}
