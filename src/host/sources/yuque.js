// T7 Yuque read-only source connector (contract §4.2/§2.6): GET-only document fetch,
// token resolution (CredentialStore → legacy read-only file → credential_missing),
// error mapping and secret redaction.
import fs from 'node:fs'
import { createError } from '../shared/errors.js'
import { redactText } from '../domain/redact.js'
import { parseGateMeta } from '../domain/hash.js'

export const YUQUE_USER_AGENT = 'dsh-personal-content-workbench/0.1'

export function extractYuqueSlugFromUrl(url) {
  if (typeof url !== 'string' || url.trim() === '') return null
  try {
    const parsed = new URL(url.trim())
    const parts = parsed.pathname.split('/').filter(Boolean)
    if (parts.length >= 1) return decodeURIComponent(parts[parts.length - 1])
    return null
  } catch {
    return null
  }
}

export function resolveYuqueDocTarget(article) {
  const docId = article?.yuqueDocId ?? article?.yuque_doc_id
  if (docId !== undefined && docId !== null && String(docId).trim() !== '') return String(docId).trim()
  const fromUrl = extractYuqueSlugFromUrl(article?.yuqueUrl ?? article?.yuque_url)
  if (fromUrl) return fromUrl
  if (typeof article?.slug === 'string' && article.slug.trim() !== '') return article.slug.trim()
  return null
}

function headerGet(headers, name) {
  if (!headers) return null
  if (typeof headers.get === 'function') return headers.get(name)
  const lower = name.toLowerCase()
  for (const key of Object.keys(headers)) if (key.toLowerCase() === lower) return headers[key]
  return null
}

export function createYuqueSource({ config = {}, credentials, secretsRegistry, fetchImpl, timeoutMs } = {}) {
  const yuqueCfg = config?.yuque ?? config ?? {}
  const baseUrl = String(yuqueCfg.baseUrl ?? 'https://www.yuque.com').replace(/\/+$/, '')
  const repo = String(yuqueCfg.repo ?? 'baitangcoffee/blog').replace(/^\/+|\/+$/g, '')
  const timeout = Number(yuqueCfg.timeoutMs ?? timeoutMs ?? 30000)
  const doFetch = fetchImpl ?? ((...args) => globalThis.fetch(...args))
  const legacyTokenFile = yuqueCfg.legacyTokenFile

  const registerSecret = (value) => {
    try {
      if (typeof value === 'string' && value.length > 0 && typeof secretsRegistry?.register === 'function') secretsRegistry.register(value)
    } catch { /* redaction registration must not fail request */ }
  }

  function readLegacyToken() {
    if (legacyTokenFile === undefined || legacyTokenFile === null || legacyTokenFile === false || legacyTokenFile === '') return undefined
    try {
      const file = String(legacyTokenFile)
      if (!fs.existsSync(file)) return undefined
      const stat = fs.statSync(file)
      if (!stat.isFile()) return undefined
      const value = fs.readFileSync(file, 'utf8').trim()
      return value.length > 0 ? value : undefined
    } catch {
      return undefined
    }
  }

  async function resolveToken() {
    let token
    if (credentials && typeof credentials.get === 'function') {
      try {
        token = await credentials.get('yuque.token')
      } catch (error) {
        if (error?.code) throw error
        throw createError('credential_missing', '读取语雀凭证失败', { key: 'yuque.token' })
      }
    }
    if (typeof token === 'string' && token.length > 0) {
      registerSecret(token)
      return token
    }
    const legacy = readLegacyToken()
    if (legacy !== undefined) {
      registerSecret(legacy)
      return legacy
    }
    throw createError('credential_missing', '尚未配置语雀凭证（yuque.token）', { key: 'yuque.token' })
  }

  async function fetchDocument({ article, docIdOrSlug, docId, slug } = {}) {
    const targetRaw = docIdOrSlug ?? docId ?? slug ?? resolveYuqueDocTarget(article)
    if (targetRaw === undefined || targetRaw === null || String(targetRaw).trim() === '') {
      throw createError('bad_request', '文章缺少语雀 doc_id 或 yuque_url，无法刷新', { articleId: article?.id ?? null })
    }
    const target = String(targetRaw).trim()
    const token = await resolveToken()
    const repoPath = repo.split('/').filter(Boolean).map((segment) => encodeURIComponent(segment)).join('/')
    const url = `${baseUrl}/api/v2/repos/${repoPath}/docs/${encodeURIComponent(target)}`
    const controller = new AbortController()
    let timeoutHandle = null
    const timeoutPromise = new Promise((_, reject) => {
      if (!(timeout > 0)) return
      timeoutHandle = globalThis.setTimeout(() => {
        try { controller.abort() } catch { /* ignore */ }
        reject(createError('external_timeout', '语雀请求超时', { timeoutMs: timeout }))
      }, timeout)
    })
    let response
    try {
      response = await Promise.race([
        doFetch(url, {
          method: 'GET',
          headers: {
            'X-Auth-Token': token,
            Accept: 'application/json',
            'User-Agent': YUQUE_USER_AGENT,
          },
          signal: controller.signal,
        }),
        timeoutPromise,
      ])
    } catch (error) {
      if (timeoutHandle !== null) { try { globalThis.clearTimeout(timeoutHandle) } catch { /* ignore */ } }
      if (error?.code === 'external_timeout') throw error
      if (error?.name === 'AbortError' || error?.code === 'ABORT_ERR') throw createError('external_timeout', '语雀请求超时', { timeoutMs: timeout })
      throw createError('external_http', redactText(`语雀请求失败：${String(error?.message ?? error)}`, secretsRegistry))
    } finally {
      if (timeoutHandle !== null) { try { globalThis.clearTimeout(timeoutHandle) } catch { /* ignore */ } }
    }
    if (!response || typeof response.status !== 'number') throw createError('external_http', '语雀响应无效')
    if (!response.ok) {
      if (response.status === 401 || response.status === 403) {
        throw createError('external_auth', `语雀授权失败（HTTP ${response.status}），请检查 token 是否有效或 scope 是否足够`)
      }
      if (response.status === 404) throw createError('not_found', '语雀文档不存在（HTTP 404）', { docIdOrSlug: target })
      if (response.status === 429) {
        const retryAfter = headerGet(response.headers, 'retry-after')
        throw createError('busy', '语雀请求过于频繁，请稍后重试', { status: 429, ...(retryAfter ? { retryAfter } : {}) })
      }
      if (response.status >= 500) throw createError('external_http', `语雀服务暂时不可用（HTTP ${response.status}）`)
      throw createError('external_http', `语雀请求失败（HTTP ${response.status}）`)
    }
    let json = null
    if (typeof response.text === 'function') {
      let rawText
      try { rawText = await response.text() } catch { rawText = '' }
      if (typeof rawText !== 'string' || rawText.trim().length === 0) throw createError('external_http', '语雀响应为空')
      try { json = JSON.parse(rawText) } catch { throw createError('external_http', '语雀响应不是合法 JSON') }
    } else if (typeof response.json === 'function') {
      try { json = await response.json() } catch { throw createError('external_http', '语雀响应不是合法 JSON') }
      if (json === null || json === undefined) throw createError('external_http', '语雀响应为空')
    } else {
      throw createError('external_http', '语雀响应无效')
    }
    const data = json && typeof json === 'object' ? (json.data && typeof json.data === 'object' ? json.data : json) : null
    if (!data || typeof data !== 'object' || Array.isArray(data)) throw createError('external_http', '语雀响应缺少文档数据')
    const body = typeof data.body === 'string' ? data.body : ''
    if (body.trim().length === 0) throw createError('unsupported_document', '语雀文档正文为空或不受支持（Lake/画板/表格不支持）')
    return {
      id: data.id ?? null,
      slug: data.slug ?? null,
      title: typeof data.title === 'string' ? data.title : '',
      body,
      updated_at: data.updated_at ?? data.updatedAt ?? null,
      word_count: data.word_count ?? data.wordCount ?? null,
      url: data.url ?? null,
      namespace: data.book?.namespace ?? data.namespace ?? null,
      meta: parseGateMeta(body),
    }
  }

  return { baseUrl, repo, timeoutMs: timeout, resolveToken, fetchDocument }
}
