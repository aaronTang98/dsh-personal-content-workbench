import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { createWorkbench, resolveConfig, defaultDataDir, DEFAULT_CONFIG } from '../../src/host/app.js'
import { assertTestDataDirAllowed } from '../../src/host/domain/paths.js'
import { createSecretsRegistry } from '../../src/host/domain/redact.js'
import { createCredentialStore } from '../../src/host/dsh/credentials.js'
import { savePluginConfig, readConfigFallback } from '../../src/host/dsh/config.js'
import { makeTempEnv } from '../helpers/temp-env.mjs'
import { makeWorkbench } from '../helpers/make-workbench.mjs'

test('defaults are populated without hard-coding user project paths', () => {
  const cfg = resolveConfig({ config: {}, pluginConfig: {}, env: {} })
  assert.equal(cfg.confirmTtlMs, 600000)
  assert.equal(cfg.yuque.baseUrl, 'https://www.yuque.com')
  assert.equal(cfg.yuque.repo, 'baitangcoffee/blog')
  assert.equal(cfg.yuque.timeoutMs, 30000)
  assert.equal(cfg.wechat.baseUrl, 'https://api.weixin.qq.com')
  assert.equal(cfg.blogRepoDir, '')
  assert.equal(cfg.siteBaseUrl, '')
  assert.equal(cfg.pagesRepoUrl, '')
  assert.equal(cfg.previewTimeoutMs, 300000)
  assert.equal(cfg.deployTimeoutMs, 600000)
  assert.ok(String(cfg.yuque.legacyTokenFile).endsWith(path.join('.dsh', 'secrets', 'yuque-token')))
  assert.equal(cfg.appVersion, '0.1.0')
})

test('config precedence: defaults < plugin config < PCW_* env < direct config; deps.dataDir overrides all', async () => {
  const envRoot = makeTempEnv()
  try {
    const pluginDir = path.join(envRoot.root, 'plugin-data')
    const envDir = path.join(envRoot.root, 'env-data')
    const directDir = path.join(envRoot.root, 'direct-data')
    const depsDir = path.join(envRoot.root, 'deps-data')
    const cfg = resolveConfig({
      config: { dataDir: directDir, confirmTtlMs: 300 },
      pluginConfig: { dataDir: pluginDir, confirmTtlMs: 100, trust: { allowedHosts: ['from-plugin.local'] } },
      env: { PCW_DATA_DIR: envDir, PCW_CONFIRM_TTL_MS: '200' },
    })
    assert.equal(cfg.dataDir, path.resolve(directDir))
    assert.equal(cfg.confirmTtlMs, 300)
    assert.deepEqual(cfg.trust.allowedHosts, ['from-plugin.local'])

    const envOverPlugin = resolveConfig({
      config: {},
      pluginConfig: { dataDir: pluginDir, confirmTtlMs: 100 },
      env: { PCW_DATA_DIR: envDir, PCW_CONFIRM_TTL_MS: '200' },
    })
    assert.equal(envOverPlugin.dataDir, path.resolve(envDir))
    assert.equal(envOverPlugin.confirmTtlMs, 200)

    const pluginOnly = resolveConfig({ config: {}, pluginConfig: { dataDir: pluginDir, confirmTtlMs: 100 }, env: {} })
    assert.equal(pluginOnly.dataDir, path.resolve(pluginDir))
    assert.equal(pluginOnly.confirmTtlMs, 100)

    const viaDeps = createWorkbench({
      config: { dataDir: directDir, yuque: { legacyTokenFile: envRoot.legacyTokenFile } },
      deps: {
        env: { NODE_ENV: 'test', PCW_DATA_DIR: envDir },
        dataDir: depsDir,
      },
    })
    await viaDeps.ready
    try {
      assert.equal(viaDeps.services.dataDir, path.resolve(depsDir))
      assert.equal(fs.existsSync(path.join(depsDir, 'workbench.db')), true)
      assert.equal(fs.existsSync(path.join(directDir, 'workbench.db')), false)
    } finally {
      viaDeps.dispose()
    }
  } finally {
    envRoot.cleanup()
  }
})

test('plugin config falls back to <dataDir>/config.json when DSH plugin config is unavailable', () => {
  const env = makeTempEnv()
  try {
    fs.mkdirSync(env.dataDir, { recursive: true })
    fs.writeFileSync(path.join(env.dataDir, 'config.json'), JSON.stringify({ confirmTtlMs: 12345, trust: { allowedHosts: ['cfg.local'] } }))
    const cfg = resolveConfig({
      config: { dataDir: env.dataDir, yuque: { legacyTokenFile: env.legacyTokenFile } },
      env: { NODE_ENV: 'test' },
    })
    assert.equal(cfg.confirmTtlMs, 12345)
    assert.deepEqual(cfg.trust.allowedHosts, ['cfg.local'])

    const pluginWins = resolveConfig({
      config: { dataDir: env.dataDir, yuque: { legacyTokenFile: env.legacyTokenFile } },
      pluginConfig: { confirmTtlMs: 999 },
      env: { NODE_ENV: 'test' },
    })
    assert.equal(pluginWins.confirmTtlMs, 999)

    fs.writeFileSync(path.join(env.dataDir, 'config.json'), '{ not json')
    assert.throws(
      () => resolveConfig({ config: { dataDir: env.dataDir }, env: { NODE_ENV: 'test' } }),
      (error) => error?.code === 'config_invalid',
    )
  } finally {
    env.cleanup()
  }
})

test('test isolation guard rejects production dataDir under NODE_ENV=test and allows explicit allow flag check', () => {
  const prodDir = defaultDataDir()
  const existedBefore = fs.existsSync(prodDir)
  const env = makeTempEnv()
  try {
    assert.throws(
      () => createWorkbench({
        config: { dataDir: prodDir, yuque: { legacyTokenFile: env.legacyTokenFile } },
        deps: { env: { NODE_ENV: 'test' } },
      }),
      (error) => error?.code === 'production_data_dir_forbidden' && /NODE_ENV=test/.test(error.message),
    )
    assert.equal(fs.existsSync(prodDir), existedBefore, 'guard must reject before creating production directory')
    assert.throws(
      () => createWorkbench({
        config: { dataDir: prodDir, yuque: { legacyTokenFile: env.legacyTokenFile } },
        deps: { env: { NODE_ENV: 'test', PCW_ALLOW_PROD_DATA: '0' } },
      }),
      (error) => error?.code === 'production_data_dir_forbidden',
    )
    // pure guard check with allow flag does not touch the filesystem
    assert.equal(assertTestDataDirAllowed(prodDir, { env: { NODE_ENV: 'test', PCW_ALLOW_PROD_DATA: '1' } }), true)
    assert.equal(fs.existsSync(prodDir), existedBefore)
    assert.equal(existedBefore, false, 'test must run with no production data directory present')
  } finally {
    env.cleanup()
  }
})

test('injected clock/ids/randomBytes/fetch/exec/credentials/adapters/channels/resolveActor/trust/queue/fsOps/openDb/deps.config/sessionChecker/exportDir all take effect', async () => {
  const fixedNow = 1797445600123
  const calls = { ids: [], openDb: [], mkdir: [] }
  const clock = { now: () => fixedNow, nowIso: () => '2026-12-17T00:00:00.000Z' }
  const ids = { next: (prefix = 'id') => { calls.ids.push(prefix); return `${prefix}_${calls.ids.length}` } }
  const randomBytes = (size) => Buffer.alloc(size, 7)
  const fetchStub = async () => new Response('stub')
  const execStub = { run: async () => ({ exitCode: 0, stdout: 'ok', stderr: '', timedOut: false }) }
  const registry = createSecretsRegistry()
  const credentials = createCredentialStore({ backend: 'memory', secretsRegistry: registry })
  const adapters = { stub: { id: 'stub' } }
  const channels = [{ id: 'stub-channel', adapter_id: 'stub-adapter', name: 'Stub', capabilities: { tier: 'export', secretKeys: [] } }]
  const resolveActor = () => ({ type: 'ui', id: 'tester' })
  const fsOps = {
    mkdirSync: (dir, options) => { calls.mkdir.push(dir); return fs.mkdirSync(dir, options) },
    chmodSync: (dir, mode) => fs.chmodSync(dir, mode),
  }
  const openDb = (dbPath) => { calls.openDb.push(dbPath); return new DatabaseSync(dbPath) }
  const sessionChecker = () => true
  const env = makeTempEnv()
  const customExportDir = path.join(env.root, 'custom-exports')
  try {
    const { services, cleanup } = await makeWorkbench({
      env,
      deps: {
        clock,
        ids,
        randomBytes,
        fetch: fetchStub,
        exec: execStub,
        credentials,
        adapters,
        channels,
        resolveActor,
        trust: { allowedHosts: ['pcw.local'] },
        queue: { maxConcurrent: 3 },
        fsOps,
        openDb,
        config: { confirmTtlMs: 8888 },
        sessionChecker,
        exportDir: customExportDir,
      },
    })
    try {
      assert.equal(services.clock.now(), fixedNow)
      assert.equal(services.clock.nowIso(), '2026-12-17T00:00:00.000Z')
      assert.equal(services.db.getMeta().installId, 'install_1')
      assert.equal(services.ids.next('custom'), 'custom_2')
      assert.equal(services.randomBytes(4).length, 4)
      assert.equal(services.fetch, fetchStub)
      assert.equal(services.exec, execStub)
      assert.equal(services.credentials, credentials)
      assert.equal(services.adapters, adapters)
      assert.equal(services.channels[0].id, 'stub-channel')
      assert.deepEqual(services.resolveActor(), { type: 'ui', id: 'tester' })
      assert.deepEqual(services.trust.allowedHosts, ['pcw.local'])
      assert.equal(services.queue.maxConcurrent, 3)
      assert.equal(services.migrationResult.applied.length, 1)
      assert.equal(calls.openDb.length, 1)
      assert.equal(calls.openDb[0], path.join(env.dataDir, 'workbench.db'))
      assert.ok(calls.mkdir.includes(env.dataDir))
      assert.equal(services.secretsRegistry, registry)
      assert.equal(services.config.confirmTtlMs, 8888)
      assert.equal(services.sessionChecker, sessionChecker)
      assert.equal(services.dirs.exportsDir, path.resolve(customExportDir))
      assert.equal(fs.existsSync(customExportDir), true)
    } finally {
      await cleanup()
    }
  } finally {
    env.cleanup()
  }
})

test('memory credentials injection works and does not create secrets.json', async () => {
  const registry = createSecretsRegistry()
  const credentials = createCredentialStore({ backend: 'memory', secretsRegistry: registry })
  const SENTINEL_MEM = 'SENTINEL_MEMORY_INJECT_1'
  credentials.set('yuque.token', SENTINEL_MEM)
  const { services, cleanup } = await makeWorkbench({ deps: { credentials } })
  try {
    assert.equal(await services.credentials.get('yuque.token'), SENTINEL_MEM)
    const desc = await services.credentials.describe()
    assert.equal(desc['yuque.token'].configured, true)
    assert.equal(fs.existsSync(path.join(services.dataDir, 'secrets.json')), false)
    assert.ok(registry.list().includes(SENTINEL_MEM))
  } finally {
    await cleanup()
  }
})

test('savePluginConfig falls back to <dataDir>/config.json on EACCES and configEditor success stays in profile', async () => {
  const env = makeTempEnv()
  try {
    fs.mkdirSync(env.dataDir, { recursive: true })
    const editCalls = []
    const okEditor = {
      async edit(entry, change) {
        editCalls.push(change({ confirmTtlMs: 100 }))
      },
    }
    const okResult = await savePluginConfig({ configEditor: okEditor, entry: {}, patch: { confirmTtlMs: 500 }, dataDir: env.dataDir })
    assert.equal(okResult.savedTo, 'configEditor')
    assert.equal(editCalls.length, 1)
    assert.equal(editCalls[0].confirmTtlMs, 500)
    assert.equal(fs.existsSync(path.join(env.dataDir, 'config.json')), false)

    const eacces = Object.assign(new Error('EACCES: permission denied, open package.json.lock'), { code: 'EACCES' })
    const deniedEditor = { async edit() { throw eacces } }
    const fallback = await savePluginConfig({ configEditor: deniedEditor, entry: {}, patch: { confirmTtlMs: 777 }, dataDir: env.dataDir })
    assert.equal(fallback.ok, true)
    assert.equal(fallback.savedTo, 'config.json')
    assert.equal(fallback.fallback, true)
    assert.match(fallback.warning, /EACCES/)
    const fileCfg = readConfigFallback(env.dataDir).config
    assert.equal(fileCfg.confirmTtlMs, 777)

    const wb = createWorkbench({
      config: { dataDir: env.dataDir, yuque: { legacyTokenFile: env.legacyTokenFile } },
      deps: { env: { NODE_ENV: 'test', PCW_DATA_DIR: env.dataDir } },
    })
    await wb.ready
    try {
      assert.equal(wb.services.config.confirmTtlMs, 777)
    } finally {
      wb.dispose()
    }

    const otherError = Object.assign(new Error('validation failed'), { code: 'config_invalid' })
    await assert.rejects(
      () => savePluginConfig({ configEditor: { async edit() { throw otherError } }, entry: {}, patch: {}, dataDir: env.dataDir }),
      /validation failed/,
    )
  } finally {
    env.cleanup()
  }
})
