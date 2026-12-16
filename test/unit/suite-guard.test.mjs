import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { defaultDataDir, defaultLegacyTokenFile, expandTilde, isProductionDataDir, assertNotProductionDataDir, resolveDirs } from '../../src/host/domain/paths.js'
import { resolveConfig as resolveAppConfig } from '../../src/host/app.js'
import { makeTempEnv } from '../helpers/temp-env.mjs'
import { observeRealProd, prodPathForHome } from '../helpers/real-prod-guard.mjs'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
const RUN_TESTS = path.join(ROOT, 'scripts/run-tests.mjs')

function parseGuard(stdout) {
  const line = stdout.split('\n').find((item) => item.startsWith('[suite-guard] '))
  return line ? JSON.parse(line.slice('[suite-guard] '.length)) : null
}

test('homeDir injection: dataDir/legacyTokenFile/prod guards resolve only against injected fake home', () => {
  const env = makeTempEnv()
  const realProdBefore = observeRealProd()
  try {
    const fakeHome = env.homeDir
    assert.equal(defaultDataDir(fakeHome), env.prodDataDir)
    assert.equal(defaultLegacyTokenFile(fakeHome), path.join(fakeHome, '.dsh', 'secrets', 'yuque-token'))
    assert.equal(expandTilde('~/sub', fakeHome), path.join(fakeHome, 'sub'))
    assert.equal(isProductionDataDir(env.prodDataDir, { homeDir: fakeHome }), true)
    assert.equal(isProductionDataDir(path.join(fakeHome, 'other'), { homeDir: fakeHome }), false)
    assert.throws(
      () => assertNotProductionDataDir(env.prodDataDir, { homeDir: fakeHome }),
      (error) => error?.code === 'production_data_dir_forbidden',
    )
    assert.equal(assertNotProductionDataDir(env.prodDataDir, { allowProd: true, homeDir: fakeHome }), undefined)
    assert.doesNotThrow(() => assertNotProductionDataDir(env.dataDir, { homeDir: fakeHome }))
    assert.equal(resolveDirs({}, {}, { homeDir: fakeHome }).dataDir, env.prodDataDir)
    const appCfg = resolveAppConfig({ config: {}, pluginConfig: {}, env: {}, homeDir: fakeHome })
    assert.equal(appCfg.dataDir, env.prodDataDir)
    assert.equal(appCfg.yuque.legacyTokenFile, defaultLegacyTokenFile(fakeHome))
    assert.ok(appCfg.dataDir.startsWith('/tmp/'))
    assert.equal(prodPathForHome(fakeHome), env.prodDataDir)
    assert.equal(fs.existsSync(env.prodDataDir), false)
    assert.deepEqual(observeRealProd(), realProdBefore)
  } finally {
    env.cleanup()
  }
})

test('suite safety net positive: wrapper runs temp test glob, reports unchanged fake/real prod paths, exit 0', () => {
  const env = makeTempEnv()
  const realProdBefore = observeRealProd()
  try {
    const passTest = path.join(env.root, 'noop.test.mjs')
    fs.writeFileSync(passTest, "import test from 'node:test'\nimport assert from 'node:assert/strict'\ntest('noop', () => assert.equal(1 + 1, 2))\n")
    const result = spawnSync(process.execPath, [RUN_TESTS, '--home-dir', env.homeDir, '--glob', passTest], {
      cwd: ROOT,
      encoding: 'utf8',
      env: { ...process.env, HOME: env.homeDir },
    })
    assert.equal(result.status, 0, result.stdout + result.stderr)
    const guard = parseGuard(result.stdout)
    assert.ok(guard)
    assert.equal(guard.ok, true)
    assert.equal(guard.unchanged, true)
    assert.equal(guard.existsBefore, false)
    assert.equal(guard.existsAfter, false)
    assert.equal(guard.realProdPath, env.prodDataDir)
    assert.equal(fs.existsSync(env.prodDataDir), false)
    assert.deepEqual(observeRealProd(), realProdBefore, 'real production data path metadata must be unchanged')
  } finally {
    env.cleanup()
  }
})

test('suite safety net negative: test creating fake prod path makes wrapper fail and wrapper never deletes it', () => {
  const env = makeTempEnv()
  const realProdBefore = observeRealProd()
  try {
    const marker = path.join(env.prodDataDir, 'nested', 'marker.txt')
    const createTest = path.join(env.root, 'create-prod.test.mjs')
    fs.writeFileSync(createTest, `import test from 'node:test'\nimport fs from 'node:fs'\nimport path from 'node:path'\ntest('create fake prod', () => {\n  const marker = ${JSON.stringify(marker)}\n  fs.mkdirSync(path.dirname(marker), { recursive: true })\n  fs.writeFileSync(marker, 'created-by-test')\n})\n`)
    const result = spawnSync(process.execPath, [RUN_TESTS, '--home-dir', env.homeDir, '--glob', createTest], {
      cwd: ROOT,
      encoding: 'utf8',
      env: { ...process.env, HOME: env.homeDir },
    })
    assert.notEqual(result.status, 0)
    const guard = parseGuard(result.stdout)
    assert.ok(guard)
    assert.equal(guard.ok, false)
    assert.equal(guard.unchanged, false)
    assert.equal(guard.existsBefore, false)
    assert.equal(guard.existsAfter, true)
    assert.match(result.stderr, /VIOLATION/)
    assert.match(result.stderr, /refusing to delete/)
    assert.equal(fs.existsSync(marker), true, 'wrapper must not delete the flagged directory')
    assert.equal(fs.readFileSync(marker, 'utf8'), 'created-by-test')
    assert.deepEqual(observeRealProd(), realProdBefore, 'real production data path metadata must be unchanged')
  } finally {
    env.cleanup()
  }
})

test('suite safety net negative: test modifying existing fake prod metadata makes wrapper fail and keeps files', () => {
  const env = makeTempEnv()
  const realProdBefore = observeRealProd()
  try {
    fs.mkdirSync(env.prodDataDir, { recursive: true })
    const existing = path.join(env.prodDataDir, 'existing.txt')
    fs.writeFileSync(existing, 'before')
    const modifyTest = path.join(env.root, 'modify-prod.test.mjs')
    fs.writeFileSync(modifyTest, `import test from 'node:test'\nimport fs from 'node:fs'\ntest('modify fake prod', () => {\n  fs.appendFileSync(${JSON.stringify(existing)}, '-after')\n})\n`)
    const result = spawnSync(process.execPath, [RUN_TESTS, '--home-dir', env.homeDir, '--glob', modifyTest], {
      cwd: ROOT,
      encoding: 'utf8',
      env: { ...process.env, HOME: env.homeDir },
    })
    assert.notEqual(result.status, 0)
    const guard = parseGuard(result.stdout)
    assert.equal(guard.ok, false)
    assert.equal(guard.unchanged, false)
    assert.equal(guard.existsBefore, true)
    assert.equal(guard.existsAfter, true)
    assert.match(result.stderr, /VIOLATION/)
    assert.equal(fs.readFileSync(existing, 'utf8'), 'before-after', 'wrapper must not restore/delete real-like path')
    assert.deepEqual(observeRealProd(), realProdBefore)
  } finally {
    env.cleanup()
  }
})
