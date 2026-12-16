import crypto from 'node:crypto'

export const META_KEYS = ['blog', 'status', 'topic', 'date', 'slug', 'description']

export function sha256Hex(value) {
  return crypto.createHash('sha256').update(String(value), 'utf8').digest('hex')
}

export function normalizeBody(body) {
  if (typeof body !== 'string') return ''
  const text = body.replace(/\r\n/g, '\n').replace(/\r/g, '\n')
  const lines = text.split('\n')
  while (lines.length > 0 && lines[lines.length - 1].trim() === '') lines.pop()
  return lines.join('\n')
}

function parseScalar(raw) {
  const value = raw.trim()
  if (value === '') return ''
  if (/^".*"$/.test(value)) return value.slice(1, -1).replace(/\\"/g, '"').replace(/\\n/g, '\n')
  if (/^'.*'$/.test(value)) return value.slice(1, -1).replace(/''/g, "'")
  if (/^(true|false)$/i.test(value)) return value.toLowerCase() === 'true'
  if (/^(null|~)$/i.test(value)) return null
  return value
}

export function parseGateMeta(body) {
  const meta = Object.fromEntries(META_KEYS.map((key) => [key, null]))
  if (typeof body !== 'string') return meta
  let text = body.replace(/^\uFEFF/, '').replace(/\r\n/g, '\n').replace(/\r/g, '\n')
  let block = null
  if (text.startsWith('---\n')) {
    const end = text.indexOf('\n---', 4)
    if (end !== -1) block = text.slice(4, end)
  } else {
    const match = /^```ya?ml[ \t]*\n([\s\S]*?)\n```[ \t]*(?:\n|$)/.exec(text)
    if (match) block = match[1]
  }
  if (!block) return meta
  for (const line of block.split('\n')) {
    const trimmed = line.trim()
    if (!trimmed || trimmed.startsWith('#')) continue
    const colon = trimmed.indexOf(':')
    if (colon <= 0) continue
    const key = trimmed.slice(0, colon).trim()
    if (!META_KEYS.includes(key)) continue
    meta[key] = parseScalar(trimmed.slice(colon + 1))
  }
  return meta
}

export function normalizeMeta(meta = {}) {
  const out = {}
  for (const key of META_KEYS) {
    const value = meta?.[key]
    out[key] = value === undefined ? null : value
  }
  return out
}

export function buildCanonical({ title = '', body = '', meta = {} } = {}) {
  return {
    v: 1,
    title: String(title ?? ''),
    body: normalizeBody(body),
    meta: normalizeMeta(meta),
  }
}

export function serializeCanonical(canonical) {
  const safe = {
    v: 1,
    title: String(canonical?.title ?? ''),
    body: normalizeBody(canonical?.body ?? ''),
    meta: normalizeMeta(canonical?.meta ?? {}),
  }
  return JSON.stringify(safe)
}

export function computeContentHash({ title = '', body = '', meta = {} } = {}) {
  const canonical = buildCanonical({ title, body, meta })
  return sha256Hex(serializeCanonical(canonical))
}

export function extractImageUrls(body) {
  if (typeof body !== 'string') return []
  const found = []
  const markdown = /!\[([^\]]*)\]\(\s*([^)\s]+)(?:\s+["'][^"']*["'])?\s*\)/g
  let match
  while ((match = markdown.exec(body)) !== null) found.push({ index: match.index, url: match[2], alt: match[1] ?? '', source: 'markdown' })
  const html = /<img\b[^>]*\bsrc\s*=\s*["']([^"']+)["'][^>]*>/gi
  while ((match = html.exec(body)) !== null) found.push({ index: match.index, url: match[1], alt: '', source: 'html' })
  found.sort((a, b) => a.index - b.index)
  const seen = new Set()
  const out = []
  for (const item of found) {
    if (!item.url || seen.has(item.url)) continue
    seen.add(item.url)
    out.push({ url: item.url, alt: item.alt, source: item.source })
  }
  return out
}

export function countWords(body) {
  if (typeof body !== 'string' || body.length === 0) return 0
  const cjk = (body.match(/[\u3400-\u9fff]/g) ?? []).length
  const words = (body.replace(/[\u3400-\u9fff]/g, ' ').match(/[A-Za-z0-9_'-]+/g) ?? []).length
  return cjk + words
}

export function canonicalJson(value) {
  const normalize = (input) => {
    if (input === null || typeof input !== 'object') return input
    if (Array.isArray(input)) return input.map(normalize)
    const out = {}
    for (const key of Object.keys(input).sort()) {
      if (input[key] !== undefined) out[key] = normalize(input[key])
    }
    return out
  }
  return JSON.stringify(normalize(value))
}
