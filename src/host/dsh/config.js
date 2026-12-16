// Plugin config persistence helper: prefer DSH configEditor; on unavailable/EACCES
// fall back cleanly to <dataDir>/config.json (contract §7.1/§13.2.4).
import fs from 'node:fs'
import path from 'node:path'

function atomicWriteJson(filePath, data) {
  const dir = path.dirname(filePath)
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 })
  const tmp = path.join(dir, `.${path.basename(filePath)}.${process.pid}.tmp`)
  try {
    fs.writeFileSync(tmp, JSON.stringify(data, null, 2) + '\n', { mode: 0o600, encoding: 'utf8' })
    fs.renameSync(tmp, filePath)
  } catch (error) {
    try { fs.rmSync(tmp, { force: true }) } catch { /* ignore */ }
    throw error
  }
}

export function readConfigFallback(dataDir) {
  const filePath = path.join(path.resolve(String(dataDir)), 'config.json')
  if (!fs.existsSync(filePath)) return { filePath, config: null }
  let parsed
  try {
    parsed = JSON.parse(fs.readFileSync(filePath, 'utf8'))
  } catch (error) {
    const wrapped = new Error(`invalid config.json at ${filePath}: ${error?.message ?? error}`)
    wrapped.code = 'config_invalid'
    throw wrapped
  }
  if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) {
    const error = new Error(`config.json at ${filePath} must contain an object`)
    error.code = 'config_invalid'
    throw error
  }
  return { filePath, config: parsed }
}

export function writeConfigFallback({ dataDir, patch = {} }) {
  const dir = path.resolve(String(dataDir))
  const filePath = path.join(dir, 'config.json')
  let current = {}
  try {
    const existing = readConfigFallback(dir).config
    if (existing) current = existing
  } catch { /* overwrite corrupt fallback with the requested patch */ }
  const next = { ...current, ...patch }
  atomicWriteJson(filePath, next)
  return { path: filePath, config: next }
}

function isConfigEditorFallbackError(error) {
  const code = error?.code
  const message = String(error?.message ?? error)
  return code === 'EACCES' || code === 'EPERM' || /EACCES|permission denied|read-only|Configuration entry is no longer available/i.test(message)
}

export async function savePluginConfig({ configEditor, entry, patch = {}, dataDir } = {}) {
  if (configEditor && entry && typeof configEditor.edit === 'function') {
    try {
      await configEditor.edit(entry, (current) => ({ ...(current ?? {}), ...patch }))
      return { ok: true, savedTo: 'configEditor' }
    } catch (error) {
      if (!isConfigEditorFallbackError(error)) throw error
      const fallback = writeConfigFallback({ dataDir, patch })
      return { ok: true, savedTo: 'config.json', fallback: true, warning: String(error?.message ?? error), path: fallback.path }
    }
  }
  const fallback = writeConfigFallback({ dataDir, patch })
  return { ok: true, savedTo: 'config.json', path: fallback.path }
}
