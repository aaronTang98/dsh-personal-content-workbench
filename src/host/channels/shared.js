import { createError } from '../shared/errors.js'
import { parseGateMeta } from '../domain/hash.js'

export const GATES = ['site', 'export', 'manual', 'draft_push']

export function buildGateStatus(checks = []) {
  const out = {}
  for (const gate of GATES) {
    out[gate] = !checks.some((check) => check?.severity === 'block' && Array.isArray(check.blocks) && check.blocks.includes(gate))
  }
  return out
}

export function makeCheck(id, severity, blocks, message, detail) {
  const check = { id, severity, blocks: Array.isArray(blocks) ? blocks : [], message }
  if (detail !== undefined) check.detail = detail
  return check
}

export function canonicalOfVersion(version) {
  if (!version) return null
  try {
    if (typeof version.canonicalJson === 'string') return JSON.parse(version.canonicalJson)
    if (version.canonicalJson && typeof version.canonicalJson === 'object') return version.canonicalJson
  } catch { /* ignore */ }
  return null
}

export function codepointLength(value) {
  return Array.from(String(value ?? '')).length
}

export function validShortTitle(article) {
  const raw = article?.channelOverrides?.wechat?.title
  if (typeof raw !== 'string') return null
  const trimmed = raw.trim()
  if (trimmed.length === 0) return null
  return codepointLength(trimmed) <= 32 ? trimmed : null
}

export function contentChecks(article, version) {
  const checks = []
  const canonical = canonicalOfVersion(version)
  const title = canonical?.title ?? article?.title ?? ''
  const body = typeof canonical?.body === 'string' ? canonical.body : ''
  if (String(title).trim().length === 0) {
    checks.push(makeCheck('meta.title.empty', 'block', [...GATES], '标题为空'))
  }
  if (body.trim().length === 0) {
    checks.push(makeCheck('meta.body.empty', 'block', [...GATES], '正文为空'))
  }
  return { checks, canonical, title, body, meta: canonical?.meta ?? parseGateMeta(body) }
}

export function requireAdapterMethod(adapter, name) {
  if (!adapter || typeof adapter[name] !== 'function') {
    throw createError('capability_unavailable', `渠道适配器暂不支持 ${name}`)
  }
}

export function createBaseAdapter({ id, name, tier, capabilities, configSchema = {} }) {
  return {
    id,
    name,
    tier,
    secretKeys: [],
    capabilities,
    configSchema,
    async detectCapabilities() { return { ...capabilities } },
    async detectDrift() { return { drifted: false } },
    async healthCheck() { return { ok: true, checks: [], stub: true } },
    async verify() { return { ok: true, stub: true } },
  }
}
