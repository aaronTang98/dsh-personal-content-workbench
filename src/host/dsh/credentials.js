// CredentialStore abstraction (contract §2.6/§13): default `file` backend,
// optional `memory` test backend and optional `dsh` backend with legal-key mapping.
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

export const ALLOWED_LOGICAL_KEYS = ['yuque.token']
export const DEFAULT_DSH_MAPPING = { kind: 'record', key: 'personal-content-workbench/yuque-token' }
const REF_KEY_PATTERN = /^[A-Za-z_][A-Za-z0-9_]*$/
const RECORD_KEY_PATTERN = /^[a-z][a-z0-9-]*\/[a-z][a-z0-9-]*$/

export class CredentialStoreError extends Error {
  constructor(message, code, details) {
    super(message)
    this.name = 'CredentialStoreError'
    this.code = code
    if (details !== undefined) this.details = details
  }
}

export function isValidDshCredentialKey(kind, key) {
  if (typeof key !== 'string') return false
  if (kind === 'ref') return REF_KEY_PATTERN.test(key)
  if (kind === 'record') return RECORD_KEY_PATTERN.test(key)
  return false
}

function validateLogicalKey(key, allowedKeys) {
  if (!allowedKeys.includes(key)) {
    throw new CredentialStoreError(`unknown credential key: ${key}`, 'unknown_credential_key')
  }
}

function ensureDir0700(dir) {
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 })
  // mkdir mode is subject to umask; enforce owner-only permissions explicitly.
  try { fs.chmodSync(dir, 0o700) } catch { /* ignore on platforms without chmod */ }
}

function readJsonFile(filePath) {
  if (!fs.existsSync(filePath)) return { version: 1, secrets: {} }
  const stat = fs.statSync(filePath)
  if ((stat.mode & 0o077) !== 0) {
    throw new CredentialStoreError(`credential store is readable beyond its owner: ${filePath}`, 'credential_store_insecure')
  }
  let parsed
  try {
    parsed = JSON.parse(fs.readFileSync(filePath, 'utf8'))
  } catch {
    throw new CredentialStoreError(`credential store is corrupt: ${filePath}`, 'credential_store_corrupt')
  }
  const secrets = parsed && typeof parsed === 'object' && parsed.secrets && typeof parsed.secrets === 'object' ? parsed.secrets : {}
  const clean = {}
  for (const [key, value] of Object.entries(secrets)) if (typeof value === 'string' && value.length > 0) clean[key] = value
  return { version: 1, secrets: clean }
}

let tmpCounter = 0
function writeJsonFileAtomic(filePath, data) {
  const dir = path.dirname(filePath)
  ensureDir0700(dir)
  const tmpPath = path.join(dir, `.${path.basename(filePath)}.${process.pid}.${++tmpCounter}.tmp`)
  const text = JSON.stringify(data, null, 2) + '\n'
  try {
    fs.writeFileSync(tmpPath, text, { mode: 0o600, encoding: 'utf8' })
    try { fs.chmodSync(tmpPath, 0o600) } catch { /* ignore */ }
    fs.renameSync(tmpPath, filePath)
    try { fs.chmodSync(filePath, 0o600) } catch { /* ignore */ }
  } catch (error) {
    try { fs.rmSync(tmpPath, { force: true }) } catch { /* ignore */ }
    throw error
  }
}

function readLegacyToken(legacyTokenFile) {
  if (legacyTokenFile === undefined || legacyTokenFile === null || legacyTokenFile === false || legacyTokenFile === '') return undefined
  const filePath = typeof legacyTokenFile === 'string' ? legacyTokenFile : String(legacyTokenFile)
  try {
    if (!fs.existsSync(filePath)) return undefined
    const stat = fs.statSync(filePath)
    if (!stat.isFile()) return undefined
    const value = fs.readFileSync(filePath, 'utf8').trim()
    return value.length > 0 ? value : undefined
  } catch {
    return undefined
  }
}

export function createCredentialStore({
  backend = 'file',
  filePath,
  legacyTokenFile,
  secretsRegistry,
  allowedKeys = ALLOWED_LOGICAL_KEYS,
  dsh,
} = {}) {
  if (backend !== 'file' && backend !== 'memory' && backend !== 'dsh') {
    throw new CredentialStoreError(`unknown credential backend: ${backend}`, 'invalid_credential_backend')
  }
  const keys = [...allowedKeys]
  const registry = secretsRegistry ?? { register() {}, unregister() {}, clear() {}, list() { return [] }, redact(text) { return text }, has() { return false } }
  const registerSecret = (value) => {
    if (typeof value === 'string' && value.length > 0 && registry && typeof registry.register === 'function') registry.register(value)
  }

  if (backend === 'memory') {
    const values = new Map()
    return {
      backend,
      registry,
      get(key) {
        validateLogicalKey(key, keys)
        const value = values.get(key)
        if (typeof value === 'string' && value.length > 0) {
          registerSecret(value)
          return value
        }
        return undefined
      },
      set(key, value) {
        validateLogicalKey(key, keys)
        if (typeof value !== 'string' || value.length === 0) throw new CredentialStoreError('credential value must be a non-empty string', 'bad_request')
        values.set(key, value)
        registerSecret(value)
        return true
      },
      delete(key) {
        validateLogicalKey(key, keys)
        return values.delete(key)
      },
      has(key) {
        validateLogicalKey(key, keys)
        return values.has(key)
      },
      describe() {
        const out = {}
        for (const key of keys) out[key] = values.has(key) && typeof values.get(key) === 'string' && values.get(key).length > 0
          ? { configured: true, source: 'memory' }
          : { configured: false, source: 'none' }
        return out
      },
    }
  }

  if (backend === 'dsh') {
    const adapter = dsh?.adapter ?? dsh
    if (!adapter || typeof adapter !== 'object') throw new CredentialStoreError('dsh backend requires a credentials adapter', 'dsh_backend_unavailable')
    const mapping = { ...DEFAULT_DSH_MAPPING, ...(dsh ?? {}) }
    if (!isValidDshCredentialKey(mapping.kind, mapping.key)) {
      throw new CredentialStoreError(`invalid DSH credential key mapping for yuque.token: ${mapping.kind}:${mapping.key}`, 'invalid_dsh_credential_key')
    }
    const requireMethod = (name) => {
      if (typeof adapter[name] !== 'function') throw new CredentialStoreError(`dsh adapter missing method ${name}`, 'dsh_backend_unavailable')
      return adapter[name].bind(adapter)
    }
    if (mapping.kind === 'record') {
      requireMethod('modifyRecord')
      requireMethod('readRecord')
      requireMethod('deleteRecord')
      requireMethod('describeRecord')
    } else {
      requireMethod('set')
      requireMethod('resolve')
      requireMethod('unset')
      requireMethod('describe')
    }
    return {
      backend,
      registry,
      mapping,
      async get(key) {
        validateLogicalKey(key, keys)
        let value
        if (mapping.kind === 'record') {
          const record = await adapter.readRecord(mapping.key)
          value = record && record.kind === 'api-key' && typeof record.key === 'string' ? record.key : undefined
        } else {
          const resolved = await adapter.resolve(mapping.key)
          value = resolved && typeof resolved.value === 'string' && resolved.value.length > 0 ? resolved.value : undefined
        }
        if (value !== undefined) registerSecret(value)
        return value
      },
      async set(key, value) {
        validateLogicalKey(key, keys)
        if (typeof value !== 'string' || value.length === 0) throw new CredentialStoreError('credential value must be a non-empty string', 'bad_request')
        if (!isValidDshCredentialKey(mapping.kind, mapping.key)) throw new CredentialStoreError('invalid DSH credential key mapping', 'invalid_dsh_credential_key')
        if (mapping.kind === 'record') await adapter.modifyRecord(mapping.key, () => ({ kind: 'api-key', key: value }))
        else await adapter.set(mapping.key, value)
        registerSecret(value)
        return true
      },
      async delete(key) {
        validateLogicalKey(key, keys)
        if (mapping.kind === 'record') await adapter.deleteRecord(mapping.key)
        else await adapter.unset(mapping.key)
        return true
      },
      async has(key) {
        return (await this.get(key)) !== undefined
      },
      async describe() {
        const out = {}
        for (const key of keys) {
          let configured = false
          if (mapping.kind === 'record') {
            const described = await adapter.describeRecord(mapping.key)
            configured = described?.configured === true
          } else {
            const described = await adapter.describe(mapping.key)
            configured = described?.configured === true
          }
          out[key] = configured ? { configured: true, source: 'dsh' } : { configured: false, source: 'none' }
        }
        return out
      },
    }
  }

  // file backend (default)
  if (typeof filePath !== 'string' || filePath.length === 0) throw new CredentialStoreError('file credential backend requires filePath', 'bad_request')
  const legacyFile = legacyTokenFile === undefined
    ? path.join(os.homedir(), '.dsh', 'secrets', 'yuque-token')
    : legacyTokenFile
  const readSecrets = () => readJsonFile(filePath).secrets
  const legacyFallback = (key) => {
    if (key !== 'yuque.token') return undefined
    const value = readLegacyToken(legacyFile)
    if (value !== undefined) registerSecret(value)
    return value
  }
  // Register any already stored token so redaction works from first use.
  try {
    for (const value of Object.values(readSecrets())) registerSecret(value)
  } catch { /* a malformed store surfaces on access; do not crash creation */ }

  return {
    backend,
    registry,
    get(key) {
      validateLogicalKey(key, keys)
      const stored = readSecrets()[key]
      if (typeof stored === 'string' && stored.length > 0) {
        registerSecret(stored)
        return stored
      }
      return legacyFallback(key)
    },
    set(key, value) {
      validateLogicalKey(key, keys)
      if (typeof value !== 'string' || value.length === 0) throw new CredentialStoreError('credential value must be a non-empty string', 'bad_request')
      const doc = readJsonFile(filePath)
      doc.secrets[key] = value
      writeJsonFileAtomic(filePath, doc)
      registerSecret(value)
      return true
    },
    delete(key) {
      validateLogicalKey(key, keys)
      const doc = readJsonFile(filePath)
      if (!(key in doc.secrets)) return false
      delete doc.secrets[key]
      writeJsonFileAtomic(filePath, doc)
      return true
    },
    has(key) {
      validateLogicalKey(key, keys)
      const stored = readSecrets()[key]
      if (typeof stored === 'string' && stored.length > 0) return true
      return legacyFallback(key) !== undefined
    },
    describe() {
      const stored = (() => { try { return readSecrets() } catch { return {} } })()
      const out = {}
      for (const key of keys) {
        const value = stored[key]
        if (typeof value === 'string' && value.length > 0) out[key] = { configured: true, source: 'file' }
        else if (key === 'yuque.token' && readLegacyToken(legacyFile) !== undefined) out[key] = { configured: true, source: 'legacy-file' }
        else out[key] = { configured: false, source: 'none' }
      }
      return out
    },
  }
}
