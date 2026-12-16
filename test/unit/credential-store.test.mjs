import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { createCredentialStore, isValidDshCredentialKey, CredentialStoreError } from '../../src/host/dsh/credentials.js'
import { createSecretsRegistry, redactText, assertNoSecrets } from '../../src/host/domain/redact.js'
import { buildSnapshot, writeSnapshotFile } from '../../src/host/domain/snapshot.js'
import { makeTempEnv } from '../helpers/temp-env.mjs'
import { makeWorkbench } from '../helpers/make-workbench.mjs'

const SENTINEL = 'SENTINEL_CREDENTIAL_FILE_001'

test('file backend default: 0600/0700 atomic write, read/has/describe/delete, restart readable', () => {
  const env = makeTempEnv()
  try {
    const dir = path.join(env.root, 'secret-dir')
    const filePath = path.join(dir, 'secrets.json')
    const registry = createSecretsRegistry()
    const store = createCredentialStore({ filePath, legacyTokenFile: null, secretsRegistry: registry })
    assert.equal(store.backend, 'file')
    assert.equal(store.set('yuque.token', SENTINEL), true)

    const dirMode = fs.statSync(dir).mode & 0o777
    const fileMode = fs.statSync(filePath).mode & 0o777
    assert.equal(dirMode, 0o700)
    assert.equal(fileMode, 0o600)
    assert.deepEqual(fs.readdirSync(dir), ['secrets.json'])
    assert.equal(store.get('yuque.token'), SENTINEL)
    assert.equal(store.has('yuque.token'), true)
    assert.deepEqual(store.describe(), { 'yuque.token': { configured: true, source: 'file' } })
    assert.ok(registry.list().includes(SENTINEL))
    assert.equal(redactText(`token=${SENTINEL}`, registry).includes(SENTINEL), false)

    const restarted = createCredentialStore({ filePath, legacyTokenFile: null })
    assert.equal(restarted.get('yuque.token'), SENTINEL)
    assert.deepEqual(restarted.describe(), { 'yuque.token': { configured: true, source: 'file' } })

    assert.equal(restarted.delete('yuque.token'), true)
    assert.equal(restarted.get('yuque.token'), undefined)
    assert.equal(restarted.has('yuque.token'), false)
    assert.deepEqual(restarted.describe(), { 'yuque.token': { configured: false, source: 'none' } })
    assert.equal(fs.statSync(filePath).mode & 0o777, 0o600)
    assert.deepEqual(JSON.parse(fs.readFileSync(filePath, 'utf8')).secrets, {})
  } finally {
    env.cleanup()
  }
})

test('credential whitelist rejects unknown keys and empty values', () => {
  const env = makeTempEnv()
  try {
    const filePath = path.join(env.root, 'secrets.json')
    const store = createCredentialStore({ filePath, legacyTokenFile: null })
    assert.throws(() => store.set('wechat.appSecret', 'x'), (error) => error?.code === 'unknown_credential_key' && error instanceof CredentialStoreError)
    assert.throws(() => store.get('wechat.appSecret'), (error) => error?.code === 'unknown_credential_key')
    assert.throws(() => store.delete('wechat.token'), (error) => error?.code === 'unknown_credential_key')
    assert.throws(() => store.set('yuque.token', ''), (error) => error?.code === 'bad_request')
    assert.equal(fs.existsSync(filePath), false)
  } finally {
    env.cleanup()
  }
})

test('file backend rejects world-readable credential file', () => {
  const env = makeTempEnv()
  try {
    const filePath = path.join(env.root, 'secrets.json')
    fs.writeFileSync(filePath, JSON.stringify({ version: 1, secrets: { 'yuque.token': SENTINEL } }), { mode: 0o644 })
    fs.chmodSync(filePath, 0o644)
    const store = createCredentialStore({ filePath, legacyTokenFile: null })
    assert.throws(() => store.get('yuque.token'), (error) => error?.code === 'credential_store_insecure')
  } finally {
    env.cleanup()
  }
})

test('legacy fallback is read-only: source legacy-file when store empty, file token wins after set, legacy file untouched', () => {
  const env = makeTempEnv()
  try {
    const legacyFile = env.legacyTokenFile
    const legacySentinel = 'SENTINEL_LEGACY_READONLY_002'
    fs.writeFileSync(legacyFile, legacySentinel + '\n', { mode: 0o600 })
    const before = fs.statSync(legacyFile)
    const filePath = path.join(env.root, 'secrets.json')
    const registry = createSecretsRegistry()
    const store = createCredentialStore({ filePath, legacyTokenFile: legacyFile, secretsRegistry: registry })
    assert.equal(store.get('yuque.token'), legacySentinel)
    assert.deepEqual(store.describe(), { 'yuque.token': { configured: true, source: 'legacy-file' } })
    assert.ok(registry.list().includes(legacySentinel))
    assert.equal(fs.existsSync(filePath), false)

    store.set('yuque.token', SENTINEL)
    assert.equal(store.get('yuque.token'), SENTINEL)
    assert.deepEqual(store.describe(), { 'yuque.token': { configured: true, source: 'file' } })
    store.delete('yuque.token')
    assert.equal(store.get('yuque.token'), legacySentinel)
    assert.deepEqual(store.describe(), { 'yuque.token': { configured: true, source: 'legacy-file' } })
    const after = fs.statSync(legacyFile)
    assert.equal(after.mtimeMs, before.mtimeMs)
    assert.equal(fs.readFileSync(legacyFile, 'utf8').trim(), legacySentinel)

    const disabled = createCredentialStore({ filePath: path.join(env.root, 'secrets-nolegacy.json'), legacyTokenFile: null })
    assert.equal(disabled.get('yuque.token'), undefined)
    assert.deepEqual(disabled.describe(), { 'yuque.token': { configured: false, source: 'none' } })
  } finally {
    env.cleanup()
  }
})

test('memory backend stores sentinel and reports configured without touching disk', () => {
  const env = makeTempEnv()
  try {
    const registry = createSecretsRegistry()
    const store = createCredentialStore({ backend: 'memory', secretsRegistry: registry })
    store.set('yuque.token', SENTINEL)
    assert.equal(store.get('yuque.token'), SENTINEL)
    assert.equal(store.has('yuque.token'), true)
    assert.deepEqual(store.describe(), { 'yuque.token': { configured: true, source: 'memory' } })
    assert.ok(registry.list().includes(SENTINEL))
    assert.equal(redactText(`Authorization: Bearer ${SENTINEL}`, registry).includes(SENTINEL), false)
    assert.equal(store.delete('yuque.token'), true)
    assert.equal(store.has('yuque.token'), false)
    assert.deepEqual(store.describe(), { 'yuque.token': { configured: false, source: 'none' } })
  } finally {
    env.cleanup()
  }
})

test('dsh backend maps yuque.token to legal record/ref keys and rejects raw yuque.token mapping (poison negative control)', async () => {
  assert.equal(isValidDshCredentialKey('record', 'personal-content-workbench/yuque-token'), true)
  assert.equal(isValidDshCredentialKey('record', 'yuque.token'), false)
  assert.equal(isValidDshCredentialKey('ref', 'YUQUE_TOKEN'), true)
  assert.equal(isValidDshCredentialKey('ref', 'yuque.token'), false)
  assert.equal(isValidDshCredentialKey('record', 'Bad/Key'), false)

  for (const kind of ['record', 'ref']) {
    const calls = []
    const adapter = kind === 'record'
      ? {
          readRecord: async (key) => { calls.push(['readRecord', key]); return key === 'personal-content-workbench/yuque-token' ? { kind: 'api-key', key: 'stored-record-secret' } : undefined },
          describeRecord: async (key) => { calls.push(['describeRecord', key]); return { configured: true, kind: 'api-key' } },
          modifyRecord: async (key, mutate) => { calls.push(['modifyRecord', key]); return mutate(undefined) },
          deleteRecord: async (key) => { calls.push(['deleteRecord', key]) },
        }
      : {
          resolve: async (key) => { calls.push(['resolve', key]); return { value: 'stored-ref-secret' } },
          describe: async (key) => { calls.push(['describe', key]); return { configured: true } },
          set: async (key, value) => { calls.push(['set', key, value]) },
          unset: async (key) => { calls.push(['unset', key]) },
        }
    const dsh = kind === 'record'
      ? { adapter, kind: 'record', key: 'personal-content-workbench/yuque-token' }
      : { adapter, kind: 'ref', key: 'YUQUE_TOKEN' }
    const registry = createSecretsRegistry()
    const store = createCredentialStore({ backend: 'dsh', dsh, secretsRegistry: registry })
    await store.set('yuque.token', 'new-secret')
    assert.equal(await store.get('yuque.token'), kind === 'record' ? 'stored-record-secret' : 'stored-ref-secret')
    assert.equal((await store.describe())['yuque.token'].source, 'dsh')
    await store.delete('yuque.token')
    for (const [method, key] of calls) {
      assert.notEqual(key, 'yuque.token', `dsh adapter must never receive raw yuque.token (${method})`)
    }
    assert.ok(registry.list().includes('new-secret'))

    // poison negative control: raw yuque.token mapping is rejected before touching the adapter
    const untouched = { readRecord: () => { throw new Error('should not be called') }, describeRecord: () => { throw new Error('should not be called') }, modifyRecord: () => { throw new Error('should not be called') }, deleteRecord: () => { throw new Error('should not be called') }, set: () => { throw new Error('should not be called') }, resolve: () => { throw new Error('should not be called') }, describe: () => { throw new Error('should not be called') }, unset: () => { throw new Error('should not be called') } }
    assert.throws(
      () => createCredentialStore({ backend: 'dsh', dsh: { adapter: untouched, kind, key: 'yuque.token' } }),
      (error) => error?.code === 'invalid_dsh_credential_key',
    )
  }
  assert.throws(() => createCredentialStore({ backend: 'dsh' }), (error) => error?.code === 'dsh_backend_unavailable')
})

test('redaction covers known sentinels plus access_token/secret/X-Auth-Token/Authorization patterns', () => {
  const registry = createSecretsRegistry()
  const text = `yuque token ${SENTINEL}; access_token=abc123&x=1; secret=shh; X-Auth-Token: ttt; Authorization: Bearer zzz`
  registry.register(SENTINEL)
  const redacted = redactText(text, registry)
  assert.equal(redacted.includes(SENTINEL), false)
  assert.equal(/access_token=abc123/.test(redacted), false)
  assert.equal(/secret=shh/.test(redacted), false)
  assert.equal(/X-Auth-Token:\s*ttt/.test(redacted), false)
  assert.equal(/Authorization:\s*Bearer zzz/.test(redacted), false)
  assert.ok(redacted.includes('[REDACTED]'))
  assert.throws(() => assertNoSecrets(`prefix ${SENTINEL} suffix`, registry), (error) => error?.code === 'secret_leak')
  assert.equal(assertNoSecrets('clean text', registry), true)
})

test('secrets never enter SQLite/export snapshot; deliberate SENTINEL_X snapshot is rejected and not written', async () => {
  const SENTINEL_X = 'SENTINEL_X_SNAPSHOT_GUARD_003'
  const { services, env, cleanup } = await makeWorkbench()
  try {
    services.credentials.set('yuque.token', SENTINEL_X)
    const secretsFile = path.join(services.dataDir, 'secrets.json')
    assert.equal(fs.existsSync(secretsFile), true)
    assert.equal(fs.statSync(secretsFile).mode & 0o777, 0o600)
    assert.ok(fs.readFileSync(secretsFile, 'utf8').includes(SENTINEL_X))

    const dbBytes = fs.readFileSync(path.join(services.dataDir, 'workbench.db'))
    assert.equal(dbBytes.includes(Buffer.from(SENTINEL_X)), false, 'credential must not be stored in SQLite')
    const outFile = path.join(env.root, 'out-snapshot.json')
    const exported = services.snapshot.exportToFile(outFile, { reason: 'manual' })
    const text = fs.readFileSync(outFile, 'utf8')
    assert.equal(text.includes(SENTINEL_X), false)
    assert.equal(exported.revision, services.db.getRevision())
    const parsed = JSON.parse(text)
    assert.equal(parsed.format, 'pcw-snapshot/v1')

    // Negative control: deliberately inject a sentinel into a table / snapshot and ensure the writer refuses.
    services.db.transaction(() => {
      services.db.run('INSERT INTO settings (key, value_json, updated_at) VALUES (?, ?, ?)', 'leak-test', JSON.stringify(SENTINEL_X), 1)
    })
    const badOut = path.join(env.root, 'bad-snapshot.json')
    assert.throws(
      () => services.snapshot.exportToFile(badOut, { reason: 'manual' }),
      (error) => error?.code === 'secret_leak',
    )
    assert.equal(fs.existsSync(badOut), false, 'rejected snapshot must not be written to disk')

    const snap = buildSnapshot({ conn: services.db.connection, reason: 'manual', clock: services.clock, appVersion: '0.1.0' })
    snap.tables.settings.push({ key: 'manual-sentinel', value_json: JSON.stringify(SENTINEL_X), updated_at: 1 })
    const badOut2 = path.join(env.root, 'bad-snapshot-2.json')
    assert.throws(
      () => writeSnapshotFile({ snapshot: snap, filePath: badOut2, secretValues: [SENTINEL_X] }),
      (error) => error?.code === 'secret_leak',
    )
    assert.equal(fs.existsSync(badOut2), false)
  } finally {
    await cleanup()
    env.cleanup()
  }
})
