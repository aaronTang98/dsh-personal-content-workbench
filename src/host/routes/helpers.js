import { createError } from '../shared/errors.js'
import { DEFAULT_UI_ACTOR, normalizeActor } from '../domain/actors.js'
import { buildGateStatus } from '../channels/shared.js'
import { loadChannels } from '../domain/db.js'

const PRESERVED_CONTRACT_SNAKE_KEYS = new Set(['draft_push'])

export function stripSnakeKeys(value) {
  if (Array.isArray(value)) return value.map(stripSnakeKeys)
  if (value && typeof value === 'object') {
    if (value instanceof Date) return value.toISOString()
    const out = {}
    for (const [key, child] of Object.entries(value)) {
      if (key.includes('_') && !PRESERVED_CONTRACT_SNAKE_KEYS.has(key)) continue
      out[key] = stripSnakeKeys(child)
    }
    return out
  }
  return value
}

export function resolveRouteActor(services, override) {
  if (override && typeof override === 'object') {
    try { return normalizeActor(override) } catch { return normalizeActor(DEFAULT_UI_ACTOR) }
  }
  try {
    const resolved = typeof services.resolveActor === 'function' ? services.resolveActor() : null
    return normalizeActor(resolved ?? DEFAULT_UI_ACTOR)
  } catch {
    return normalizeActor(DEFAULT_UI_ACTOR)
  }
}

export function requireString(value, field, { allowEmpty = false, max } = {}) {
  if (typeof value !== 'string' || (!allowEmpty && value.trim().length === 0)) {
    throw createError('bad_request', `${field} 必填`, { field })
  }
  if (max !== undefined && value.length > max) throw createError('bad_request', `${field} 过长`, { field })
  return allowEmpty ? value : value.trim()
}

export function requireObject(value, field = 'body') {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw createError('bad_request', `${field} 必须是对象`, { field })
  return value
}

export function parsePositiveInt(value, { field = 'limit', min = 1, max = 1000, fallback } = {}) {
  if (value === undefined || value === null || value === '') return fallback
  const n = Number(value)
  if (!Number.isInteger(n) || n < min || n > max) throw createError('bad_request', `${field} 非法`, { field })
  return n
}

export function parseOffset(value) {
  if (value === undefined || value === null || value === '') return 0
  const n = Number(value)
  if (!Number.isInteger(n) || n < 0) throw createError('bad_request', 'offset 非法', { field: 'offset' })
  return n
}

export function validateHttpUrl(value, field = 'url') {
  if (typeof value !== 'string' || value.trim().length === 0) throw createError('bad_request', `${field} 不能为空`, { field })
  let parsed
  try { parsed = new URL(value.trim()) } catch { throw createError('bad_request', `${field} 非法 URL`, { field }) }
  if (!['http:', 'https:'].includes(parsed.protocol)) throw createError('bad_request', `${field} 仅支持 http(s)`, { field })
  return value.trim()
}

export function rawResponse({ status = 200, headers = {}, data, body } = {}) {
  return { __pcwResponse: true, status, headers, data, body }
}

export function fileResponse(file) {
  return { __pcwFile: file }
}

export function currentChannels(services) {
  try { return loadChannels(services.db.connection) } catch { return services.channels ?? [] }
}

export function findChannel(services, channelId) {
  const channel = currentChannels(services).find((item) => item.id === channelId)
  if (!channel) throw createError('not_found', `渠道不存在：${String(channelId)}`, { channelId })
  return channel
}

export function resolveAdapter(services, channel) {
  const adapters = services.adapters ?? {}
  const defaults = services.defaultAdapters ?? {}
  const adapter = adapters[channel.adapterId] ?? adapters[channel.id] ?? defaults[channel.adapterId] ?? defaults[channel.id]
  if (!adapter || typeof adapter !== 'object') {
    throw createError('capability_unavailable', `渠道适配器不可用：${channel.adapterId}`, { adapterId: channel.adapterId })
  }
  return adapter
}

export function channelDto(channel) {
  return {
    id: channel.id,
    adapterId: channel.adapterId,
    name: channel.name,
    enabled: channel.enabled,
    config: channel.config ?? {},
    capabilities: channel.capabilities ?? {},
    capabilitiesVerifiedAt: channel.capabilitiesVerifiedAt ?? null,
    credentials: {},
  }
}

export async function credentialsPresence(services) {
  let desc = {}
  try { desc = await services.credentials.describe() } catch { desc = {} }
  return desc['yuque.token'] ?? { configured: false, source: 'none' }
}

export function normalizeChecks(checks) {
  if (!Array.isArray(checks)) return []
  return checks.map((check) => {
    if (!check || typeof check !== 'object') return null
    const normalized = {
      id: typeof check.id === 'string' && check.id.length > 0 ? check.id : 'check',
      severity: ['block', 'warn', 'info'].includes(check.severity) ? check.severity : 'info',
      blocks: Array.isArray(check.blocks) ? check.blocks.filter((block) => ['site', 'export', 'manual', 'draft_push'].includes(block)) : [],
      message: typeof check.message === 'string' ? check.message : String(check.message ?? ''),
    }
    if (check.detail !== undefined) normalized.detail = check.detail
    return normalized
  }).filter(Boolean)
}

export async function preflightForChannel(services, { article, version, channel, target, options } = {}) {
  const adapter = resolveAdapter(services, channel)
  if (typeof adapter.preflight !== 'function') throw createError('capability_unavailable', `渠道适配器不支持 preflight：${channel.adapterId}`)
  let raw
  try {
    raw = await adapter.preflight({ article, version, target: target ?? { channelId: channel.id, gate: null }, options: options ?? {} })
  } catch (error) {
    if (error?.code) throw error
    throw createError('internal', `预检失败：${error?.message ?? error}`)
  }
  let checks = normalizeChecks(raw?.checks)
  if (!version && !checks.some((check) => check.id === 'meta.version.missing')) {
    checks = [{
      id: 'meta.version.missing', severity: 'block', blocks: ['site', 'export', 'manual', 'draft_push'], message: '缺少当前版本',
    }, ...checks]
  }
  return {
    channelId: channel.id,
    adapterId: channel.adapterId ?? adapter.id ?? channel.id,
    checks,
    gateStatus: buildGateStatus(checks),
  }
}

export function versionSummary(version) {
  if (!version) return null
  return {
    id: version.id,
    articleId: version.articleId,
    versionNo: version.versionNo,
    contentHash: version.contentHash,
    source: version.source,
    yuqueUpdatedAt: version.yuqueUpdatedAt,
    wordCount: version.wordCount,
    imageManifest: version.imageManifest ?? [],
    fetchedAt: version.fetchedAt,
    summary: version.summary ?? null,
    createdReason: version.createdReason,
  }
}

export function versionDetail(version, services) {
  if (!version) return null
  let canonical = null
  try { canonical = typeof version.canonicalJson === 'string' ? JSON.parse(version.canonicalJson) : null } catch { canonical = null }
  return { ...version, canonical, article: undefined }
}

export function publicSettings(services) {
  const rows = services.db.query('SELECT key, value_json FROM settings ORDER BY key')
  const out = {}
  for (const row of rows) {
    if (/(token|secret|password|credential)/i.test(row.key)) continue
    try { out[row.key] = JSON.parse(row.value_json) } catch { out[row.key] = null }
  }
  return out
}

export function backupList(services) {
  return (services.snapshot?.list?.() ?? []).map((item) => ({
    id: item.id,
    reason: item.reason,
    createdAt: item.createdAt ?? item.created_at ?? null,
    bytes: item.bytes ?? null,
    fileName: item.fileName ?? null,
  }))
}

export function actorDisplay(actor) {
  return actor?.id ?? 'ui:local'
}

export function loadActiveArticle(services, id) {
  return services.articles.get(id)
}

export function loadArticleVersion(services, articleId, versionId) {
  const version = services.versions.get(versionId)
  if (version.articleId !== articleId) throw createError('not_found', `版本不属于文章：${versionId}`, { versionId })
  return version
}

export function preparePreflightOptionsForChannel(channel, options) {
  const isManualExport = channel?.id === 'wechat' || channel?.id === 'jianshu' || channel?.id === 'generic' || channel?.adapterId === 'manual-export'
  return isManualExport ? { ...(options && typeof options === 'object' ? options : {}), resolveAssets: true } : options
}
