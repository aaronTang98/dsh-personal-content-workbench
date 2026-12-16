import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import http from 'node:http'
import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { DatabaseSync } from 'node:sqlite'
import { apply, name } from '../../src/host/index.js'
import { listSnapshots } from '../../src/host/domain/snapshot.js'
import { readSchemaVersion } from '../../src/host/domain/db.js'
import { makeTempEnv } from '../helpers/temp-env.mjs'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')

function createFakeContext({ withWebServer = true, withTools = true } = {}) {
  const services = new Map()
  const routes = new Map()
  const tools = new Map()
  const effects = []
  const pending = []

  const webServer = {
    register(route) {
      if (routes.has(route.path)) throw new Error(`duplicate route path: ${route.path}`)
      routes.set(route.path, route)
      return () => routes.delete(route.path)
    },
  }
  const toolsService = {
    register(tool) {
      if (tools.has(tool.name)) throw new Error(`duplicate tool name: ${tool.name}`)
      tools.set(tool.name, tool)
      return () => tools.delete(tool.name)
    },
  }
  if (withWebServer) services.set('webServer', webServer)
  if (withTools) services.set('tools', toolsService)

  function resolveService(nameKey) {
    const value = services.get(nameKey)
    return value === undefined ? undefined : value
  }
  function inject(names, callback) {
    const ready = () => names.every((item) => resolveService(item) !== undefined)
    let disposed = false
    let childDisposer = null
    const child = new Proxy({ get: (key) => resolveService(key) }, {
      get(target, prop, receiver) {
        if (Reflect.has(target, prop)) return Reflect.get(target, prop, receiver)
        return typeof prop === 'string' ? resolveService(prop) : undefined
      },
    })
    const activate = () => {
      if (disposed || childDisposer !== null || !ready()) return false
      const ret = callback(child)
      childDisposer = typeof ret === 'function' ? ret : null
      return true
    }
    if (!activate()) pending.push(activate)
    return {
      dispose() {
        if (disposed) return
        disposed = true
        if (childDisposer) childDisposer()
        childDisposer = null
      },
    }
  }
  const ctx = {
    get: (key) => resolveService(key),
    inject,
    effect(fn) {
      const disposer = fn()
      effects.push(disposer)
      return disposer
    },
  }
  return {
    ctx,
    routes,
    tools,
    effects,
    services,
    setService(key, value) {
      services.set(key, value)
      const remaining = []
      for (const activate of pending.splice(0)) {
        if (!activate()) remaining.push(activate)
      }
      pending.push(...remaining)
    },
  }
}

test('index.apply registers one route and is idempotent across consecutive applies; cleanup closes DB and removes route', () => {
  const env = makeTempEnv()
  const previousHome = process.env.HOME
  process.env.HOME = env.homeDir
  try {
    const fake = createFakeContext({ withTools: true })
    const pluginConfig = { dataDir: env.dataDir, yuque: { legacyTokenFile: env.legacyTokenFile } }
    const cleanup1 = apply(fake.ctx, pluginConfig)
    assert.equal(name, 'personal-content-workbench')
    assert.equal(fake.routes.size, 1)
    const route = fake.routes.get('/content-api')
    assert.equal(route.kind, 'prefix')
    assert.equal(route.auth, 'anonymous')
    assert.equal(typeof route.handler, 'function')
    assert.equal(listSnapshots(env.snapshotsDir).filter((s) => s.reason === 'pre-migrate').length, 1)
    assert.equal(fake.tools.size, 18, 'T5 populates the 18 content_* tools')

    // Simulate configEditor double re-apply: second apply must dispose previous route/workbench without duplicate errors.
    const cleanup2 = apply(fake.ctx, pluginConfig)
    assert.equal(fake.routes.size, 1)
    assert.equal(listSnapshots(env.snapshotsDir).filter((s) => s.reason === 'pre-migrate').length, 1, 'migrations must not re-run')
    const conn = new DatabaseSync(path.join(env.dataDir, 'workbench.db'))
    try {
      assert.equal(readSchemaVersion(conn), 1)
      assert.equal(Number(conn.prepare('SELECT COUNT(*) AS n FROM channels').get().n), 4)
    } finally {
      conn.close()
    }

    cleanup2()
    cleanup2()
    assert.equal(fake.routes.size, 0)
    // DB was closed cleanly; a fresh connection can still read it.
    const reopened = new DatabaseSync(path.join(env.dataDir, 'workbench.db'))
    try {
      assert.equal(readSchemaVersion(reopened), 1)
    } finally {
      reopened.close()
    }
    assert.equal(typeof cleanup1, 'function')
  } finally {
    process.env.HOME = previousHome
    env.cleanup()
  }
})

test('index.apply tolerates missing connection/credentials at startup and picks up connection lazily', async () => {
  const env = makeTempEnv()
  const previousHome = process.env.HOME
  process.env.HOME = env.homeDir
  let cleanup
  let server
  try {
    const fake = createFakeContext()
    const pluginConfig = { dataDir: env.dataDir, yuque: { legacyTokenFile: env.legacyTokenFile } }
    cleanup = apply(fake.ctx, pluginConfig)
    const route = fake.routes.get('/content-api')
    assert.ok(route)
    server = http.createServer(route.handler)
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
    const port = server.address().port
    const request = (headers = {}) => new Promise((resolve, reject) => {
      const req = http.request({ hostname: '127.0.0.1', port, path: '/content-api/ping', method: 'GET', headers: { host: `127.0.0.1:${port}`, ...headers }, setHost: false }, (res) => {
        const chunks = []
        res.on('data', (c) => chunks.push(c))
        res.on('end', () => resolve({ status: res.statusCode, json: JSON.parse(Buffer.concat(chunks).toString('utf8')) }))
      })
      req.on('error', reject)
      req.end()
    })
    // without connection: degraded four-check fence admits loopback GET
    assert.equal((await request()).status, 200)

    // late connection services become available: injected scope activates and admit is used
    const admitCalls = []
    const connection = {
      admit(facts) {
        admitCalls.push(facts)
        return facts.headers.cookie === 'session=ok'
          ? { peer: { principal: { kind: 'owner' }, interactions: 'answer' } }
          : { rejection: 401 }
      },
    }
    fake.setService('connection', connection)
    fake.setService('connection.authentication', { authenticate() {} })
    const unauthorized = await request()
    assert.equal(unauthorized.status, 401)
    assert.equal(unauthorized.json.code, 'unauthorized')
    const authorized = await request({ cookie: 'session=ok' })
    assert.equal(authorized.status, 200)
    assert.equal(authorized.json.data.pong, true)
    assert.ok(admitCalls.length >= 2)
    assert.equal(admitCalls[0].url, `http://127.0.0.1:${port}/content-api/ping`)
  } finally {
    if (server) await new Promise((resolve) => server.close(resolve))
    if (typeof cleanup === 'function') cleanup()
    process.env.HOME = previousHome
    env.cleanup()
  }
})

test('index.apply works when webServer/tools services are absent at startup and degrades cleanly', () => {
  const env = makeTempEnv()
  const previousHome = process.env.HOME
  process.env.HOME = env.homeDir
  try {
    const fake = createFakeContext({ withWebServer: false, withTools: false })
    const cleanup = apply(fake.ctx, { dataDir: env.dataDir, yuque: { legacyTokenFile: env.legacyTokenFile } })
    assert.equal(fake.routes.size, 0)
    assert.equal(fake.tools.size, 0)
    cleanup()
  } finally {
    process.env.HOME = previousHome
    env.cleanup()
  }
})

test('check-independence passes on empty src and catches forbidden imports/timers/plugin names/requestRejection', () => {
  const tempRoot = fs.mkdtempSync('/tmp/pcw-indep-')
  try {
    fs.mkdirSync(path.join(tempRoot, 'src'), { recursive: true })
    fs.writeFileSync(path.join(tempRoot, 'package.json'), JSON.stringify({
      name: 'dsh-personal-content-workbench',
      dependencies: {},
      devDependencies: {},
      dsh: { client: { inject: [] } },
    }))
    const empty = spawnSync(process.execPath, [path.join(ROOT, 'scripts/check-independence.mjs'), '--root', tempRoot], { cwd: ROOT, encoding: 'utf8' })
    assert.equal(empty.status, 0, empty.stdout + empty.stderr)
    assert.equal(JSON.parse(empty.stdout).ok, true)

    fs.writeFileSync(path.join(tempRoot, 'src/bad.js'), "import 'dsh-studio'\nsetInterval(() => {}, 10)\n// connection.requestRejection\n")
    const bad = spawnSync(process.execPath, [path.join(ROOT, 'scripts/check-independence.mjs'), '--root', tempRoot], { cwd: ROOT, encoding: 'utf8' })
    assert.equal(bad.status, 1)
    const result = JSON.parse(bad.stdout)
    assert.equal(result.ok, false)
    assert.ok(result.violations.some((line) => /dsh-studio/.test(line)))
    assert.ok(result.violations.some((line) => /imports non-allowlisted/.test(line)))
    assert.ok(result.violations.some((line) => /timer/.test(line)))
    assert.ok(result.violations.some((line) => /requestRejection/.test(line)))
  } finally {
    fs.rmSync(tempRoot, { recursive: true, force: true })
  }
})
