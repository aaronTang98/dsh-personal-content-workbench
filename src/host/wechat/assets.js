// T9 WeChat local baseline assets: 4 source kinds (cdn.nlark.com, jsDelivr/image_store,
// blog-root /images/... under blogRepoDir, local relative), memory resolve/compress via sharp,
// deterministic cache naming <sha256>.<ext>, unresolved/oversized reporting. No WeChat API.
import fs from 'node:fs'
import path from 'node:path'
import crypto from 'node:crypto'
import { fileURLToPath } from 'node:url'
import sharp from 'sharp'
import { createError } from '../shared/errors.js'

export const IMAGE_MAX_BYTES = 1024 * 1024
const SUPPORTED_REMOTE_HOSTS = [/^cdn\.nlark\.com$/i, /^[\w-]+\.nlark\.com$/i, /^cdn\.jsdelivr\.net$/i, /^fastly\.jsdelivr\.net$/i, /^gcore\.jsdelivr\.net$/i]
const OUTPUT_EXT = { jpeg: 'jpg', jpg: 'jpg', png: 'png', webp: 'png', gif: 'png', tiff: 'png', avif: 'png', heif: 'png', svg: null }

function mimeOf(ext) {
  if (ext === 'png') return 'image/png'
  if (ext === 'jpg' || ext === 'jpeg') return 'image/jpeg'
  return 'application/octet-stream'
}

export function extractImageUrls(markdown) {
  const refs = []
  const seen = new Set()
  const re = /!\[[^\]]*\]\(\s*<?([^)\s>]*)>?(?:\s+["'][^)]*["'])?\s*\)/g
  let match
  while ((match = re.exec(String(markdown ?? ''))) !== null) {
    const url = (match[1] ?? '').trim()
    if (!seen.has(url)) { seen.add(url); refs.push(url) }
  }
  return refs
}

export function rewriteMarkdownImages(markdown, mapping) {
  const map = mapping instanceof Map ? mapping : new Map(Object.entries(mapping ?? {}))
  return String(markdown ?? '').replace(/!\[([^\]]*)\]\(\s*<?([^)\s>]+)>?((?:\s+["'][^)]*["'])?)\s*\)/g, (full, alt, url, titlePart) => {
    const local = map.get(url.trim())
    if (!local) return full
    return `![${alt}](${local}${titlePart ?? ''})`
  })
}

export function rewriteHtmlImages(html, mapping) {
  const map = mapping instanceof Map ? mapping : new Map(Object.entries(mapping ?? {}))
  return String(html ?? '').replace(/<img\b([^>]*?)\bsrc=(["'])([^"']+)\2([^>]*)>/gi, (full, pre, quote, url, post) => {
    const local = map.get(String(url).trim())
    if (!local) return full
    return `<img${pre}src=${quote}${local}${quote}${post}>`
  })
}

function isInside(root, candidate) {
  const r = path.resolve(root)
  const c = path.resolve(candidate)
  return c === r || c.startsWith(r + path.sep)
}

function resolveLocalPath(url, { blogRepoDir, imageStoreDir } = {}) {
  const blog = typeof blogRepoDir === 'string' && blogRepoDir.trim() !== '' ? path.resolve(blogRepoDir) : null
  const imageStore = typeof imageStoreDir === 'string' && imageStoreDir.trim() !== '' ? path.resolve(imageStoreDir) : null
  const raw = String(url ?? '').split(/[?#]/)[0]
  if (raw.length === 0) return { ok: false, reason: 'empty_url' }
  if (/^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(raw) && !/^file:/i.test(raw)) return { ok: false, reason: 'unsupported_source' }
  const localPath = raw.replace(/^file:\/\//i, '')
  const roots = []
  if (localPath.startsWith('/')) {
    if (!blog) return { ok: false, reason: 'blog_repo_missing' }
    roots.push({ root: path.join(blog, 'public'), rel: localPath.replace(/^\/+/, '') })
    roots.push({ root: blog, rel: localPath.replace(/^\/+/, '') })
  } else if (localPath.startsWith('image_store/') || localPath.startsWith('./image_store/') || localPath.startsWith('../image_store/')) {
    const rel = localPath.replace(/^(?:\.\.?\/)+/, '').replace(/^image_store\/?/, '')
    if (imageStore) roots.push({ root: imageStore, rel })
    if (blog) {
      roots.push({ root: path.join(blog, 'image_store'), rel })
      roots.push({ root: path.join(blog, '..', 'image_store'), rel })
      roots.push({ root: blog, rel: localPath.replace(/^\.\//, '') })
    }
  } else {
    if (!blog) return { ok: false, reason: 'blog_repo_missing' }
    roots.push({ root: blog, rel: localPath })
    roots.push({ root: path.join(blog, 'public'), rel: localPath })
    roots.push({ root: path.join(blog, '..'), rel: localPath })
  }
  for (const { root, rel } of roots) {
    if (!rel || rel.includes('\0')) continue
    const candidate = path.resolve(root, rel)
    if (!isInside(root, candidate)) continue
    try {
      if (fs.existsSync(candidate) && fs.statSync(candidate).isFile()) return { ok: true, path: candidate }
    } catch { /* try next */ }
  }
  return { ok: false, reason: 'file_missing' }
}

function classifyUrl(url) {
  const value = String(url ?? '').trim()
  if (value === '') return { kind: 'invalid', reason: 'empty_url' }
  if (/^(javascript|vbscript|data:text|file):/i.test(value)) return { kind: 'invalid', reason: 'unsupported_scheme' }
  if (/^https?:\/\//i.test(value)) {
    let parsed
    try { parsed = new URL(value) } catch { return { kind: 'invalid', reason: 'invalid_url' } }
    if (!SUPPORTED_REMOTE_HOSTS.some((re) => re.test(parsed.hostname))) return { kind: 'invalid', reason: 'unsupported_source' }
    return { kind: 'remote', hostname: parsed.hostname }
  }
  if (value.startsWith('/')) return { kind: 'blog-root' }
  if (/^image_store\//i.test(value) || /^\.\.?\/image_store\//i.test(value)) return { kind: 'image-store' }
  return { kind: 'local-relative' }
}

async function fetchRemoteImage(url, { fetchImpl, timeoutMs = 15000 } = {}) {
  const controller = new AbortController()
  let timer = null
  const timeoutPromise = new Promise((_, reject) => {
    timer = globalThis.setTimeout(() => {
      try { controller.abort() } catch { /* ignore */ }
      reject(createError('external_timeout', '图片下载超时', { url }))
    }, timeoutMs)
  })
  try {
    const response = await Promise.race([
      (fetchImpl ?? fetch)(url, { method: 'GET', headers: { Accept: 'image/*' }, signal: controller.signal }),
      timeoutPromise,
    ])
    const status = Number(response?.status ?? 0)
    if (!response || response.ok === false || status < 200 || status >= 300) {
      return { ok: false, reason: 'fetch_failed', status }
    }
    let buffer
    if (typeof response.arrayBuffer === 'function') buffer = Buffer.from(await response.arrayBuffer())
    else if (typeof response.buffer === 'function') buffer = await response.buffer()
    else return { ok: false, reason: 'fetch_failed', status, message: 'response body unavailable' }
    if (!buffer || buffer.length === 0) return { ok: false, reason: 'empty_response', status }
    return { ok: true, buffer }
  } catch (error) {
    if (error?.code === 'external_timeout') return { ok: false, reason: 'timeout' }
    return { ok: false, reason: 'fetch_failed', message: String(error?.message ?? error) }
  } finally {
    if (timer !== null) { try { globalThis.clearTimeout(timer) } catch { /* ignore */ } }
  }
}

async function compressImage(buffer, { sharpImpl = sharp, maxBytes = IMAGE_MAX_BYTES } = {}) {
  let meta
  try {
    meta = await sharpImpl(buffer).metadata()
  } catch {
    return { ok: false, reason: 'invalid_image' }
  }
  if (!meta || !meta.format || !(meta.format in OUTPUT_EXT)) {
    return { ok: false, reason: 'unconvertible' }
  }
  if (OUTPUT_EXT[meta.format] === null) return { ok: false, reason: 'unconvertible' }
  let ext = OUTPUT_EXT[meta.format]
  let output = buffer
  const originalBytes = buffer.length
  const needsReencode = originalBytes > maxBytes || !['jpeg', 'jpg', 'png'].includes(meta.format)
  if (!needsReencode) {
    // Validate decodable; keep original bytes when already within limit and png/jpg.
    try { await sharpImpl(buffer).stats() } catch { return { ok: false, reason: 'invalid_image' } }
  } else {
    const hasAlpha = Boolean(meta.hasAlpha)
    let encoded = null
    const tryEncode = async (attemptExt, transform) => {
      try {
        const out = await transform().toBuffer()
        return { buffer: out, ext: attemptExt }
      } catch { return null }
    }
    const attempts = []
    if (hasAlpha) {
      attempts.push(() => tryEncode('png', () => sharpImpl(buffer).png({ compressionLevel: 9 })))
      attempts.push(() => tryEncode('jpg', () => sharpImpl(buffer).flatten({ background: '#ffffff' }).jpeg({ quality: 82, mozjpeg: true })))
    } else {
      attempts.push(() => tryEncode('jpg', () => sharpImpl(buffer).jpeg({ quality: 84, mozjpeg: true })))
      attempts.push(() => tryEncode('png', () => sharpImpl(buffer).png({ compressionLevel: 9 })))
    }
    for (const quality of [70, 55, 40]) {
      attempts.push(() => tryEncode('jpg', () => sharpImpl(buffer).flatten({ background: '#ffffff' }).jpeg({ quality, mozjpeg: true })))
    }
    for (const scale of [0.85, 0.7, 0.55, 0.4]) {
      const width = Math.max(1, Math.round((meta.width ?? 1) * scale))
      attempts.push(() => tryEncode('jpg', () => sharpImpl(buffer).flatten({ background: '#ffffff' }).resize({ width, withoutEnlargement: true }).jpeg({ quality: 78, mozjpeg: true })))
      attempts.push(() => tryEncode('png', () => sharpImpl(buffer).resize({ width, withoutEnlargement: true }).png({ compressionLevel: 9 })))
    }
    for (const attempt of attempts) {
      const candidate = await attempt()
      if (candidate && candidate.buffer.length <= maxBytes) { encoded = candidate; break }
      if (candidate && (!encoded || candidate.buffer.length < encoded.buffer.length)) encoded = candidate
    }
    if (!encoded) return { ok: false, reason: 'unconvertible' }
    if (encoded.buffer.length > maxBytes) {
      return { ok: false, reason: 'too_large', originalBytes, compressedBytes: encoded.buffer.length }
    }
    output = encoded.buffer
    ext = encoded.ext
  }
  let outMeta
  try { outMeta = await sharpImpl(output).metadata() } catch { outMeta = meta }
  return {
    ok: true,
    buffer: output,
    ext,
    mime: mimeOf(ext),
    originalBytes,
    compressedBytes: output.length,
    width: outMeta?.width ?? meta.width ?? null,
    height: outMeta?.height ?? meta.height ?? null,
    format: outMeta?.format ?? meta.format,
  }
}

/**
 * Resolve and compress WeChat images.
 * options: {markdown, blogRepoDir, imageStoreDir, fetchImpl, sharpImpl, allowNetwork=true, localOnly=false}
 * Returns {entries, unresolved, oversized, byUrl, skippedRemote}.
 */
export async function resolveWechatAssets(options = {}) {
  const urls = extractImageUrls(options.markdown)
  const entries = []
  const unresolved = []
  const oversized = []
  const skippedRemote = []
  const localOnly = options.localOnly === true || options.allowNetwork === false
  for (const url of urls) {
    const classified = classifyUrl(url)
    if (classified.kind === 'invalid') {
      unresolved.push({ url, reason: classified.reason })
      continue
    }
    if (classified.kind === 'remote' && localOnly) {
      skippedRemote.push(url)
      continue
    }
    let input
    if (classified.kind === 'remote') {
      const fetched = await fetchRemoteImage(url, { fetchImpl: options.fetchImpl, timeoutMs: options.timeoutMs ?? 15000 })
      if (!fetched.ok) { unresolved.push({ url, reason: fetched.reason, ...(fetched.status ? { status: fetched.status } : {}) }); continue }
      input = fetched.buffer
    } else {
      const local = resolveLocalPath(url, { blogRepoDir: options.blogRepoDir, imageStoreDir: options.imageStoreDir })
      if (!local.ok) { unresolved.push({ url, reason: local.reason }); continue }
      try { input = fs.readFileSync(local.path) } catch { unresolved.push({ url, reason: 'file_unreadable' }); continue }
    }
    const processed = await compressImage(input, { sharpImpl: options.sharpImpl ?? sharp, maxBytes: options.maxBytes ?? IMAGE_MAX_BYTES })
    if (!processed.ok) {
      if (processed.reason === 'too_large' || processed.reason === 'unconvertible') {
        oversized.push({ url, reason: processed.reason, ...(processed.originalBytes !== undefined ? { originalBytes: processed.originalBytes } : {}), ...(processed.compressedBytes !== undefined ? { compressedBytes: processed.compressedBytes } : {}) })
      } else {
        unresolved.push({ url, reason: processed.reason })
      }
      continue
    }
    const sha256 = crypto.createHash('sha256').update(processed.buffer).digest('hex')
    entries.push({
      ok: true,
      originalUrl: url,
      url,
      source: classified.kind,
      bytes: processed.originalBytes,
      compressedBytes: processed.compressedBytes,
      ext: processed.ext,
      mime: processed.mime,
      width: processed.width,
      height: processed.height,
      sha256,
      hash8: sha256.slice(0, 8),
      cacheFileName: `${sha256}.${processed.ext}`,
      buffer: processed.buffer,
    })
  }
  const byUrl = new Map(entries.map((entry) => [entry.originalUrl, entry]))
  return { entries, unresolved, oversized, byUrl, skippedRemote }
}

export async function inspectWechatAssets(options = {}) {
  const full = options.allowNetwork === true
  if (full) {
    const resolved = await resolveWechatAssets(options)
    return {
      images: resolved.entries,
      entries: resolved.entries,
      unresolved: resolved.unresolved,
      oversized: resolved.oversized,
      byUrl: resolved.byUrl,
    }
  }
  const resolved = await resolveWechatAssets({ ...options, localOnly: true })
  const unresolved = [...resolved.unresolved]
  const oversized = [...resolved.oversized]
  for (const url of resolved.skippedRemote) {
    const classified = classifyUrl(url)
    if (classified.kind === 'invalid') unresolved.push({ url, reason: classified.reason })
  }
  return {
    images: resolved.entries,
    entries: resolved.entries,
    unresolved,
    oversized,
    byUrl: resolved.byUrl,
    skippedRemote: resolved.skippedRemote,
  }
}

export function writeAssetCache(entries, { cacheDir } = {}) {
  if (typeof cacheDir !== 'string' || cacheDir.trim() === '') return []
  fs.mkdirSync(cacheDir, { recursive: true, mode: 0o700 })
  const written = []
  for (const entry of entries ?? []) {
    if (!entry || !entry.buffer || !entry.cacheFileName) continue
    const target = path.join(cacheDir, entry.cacheFileName)
    if (!isInside(cacheDir, target)) continue
    try {
      if (!fs.existsSync(target)) {
        const tmp = `${target}.${process.pid}.${Date.now()}.tmp`
        fs.writeFileSync(tmp, entry.buffer)
        fs.renameSync(tmp, target)
      } else if (fs.statSync(target).size === entry.buffer.length) {
        // reuse deterministic cache file
      } else {
        fs.writeFileSync(target, entry.buffer)
      }
      written.push(target)
    } catch { /* cache failure is non-fatal to export; list still reports cache attempt */ }
  }
  return written
}

export function nameExportImages(entries) {
  return (entries ?? []).map((entry, index) => ({
    ...entry,
    index: index + 1,
    order: index + 1,
    localName: `${String(index + 1).padStart(3, '0')}-${entry.hash8}.${entry.ext}`,
    localPath: `images/${String(index + 1).padStart(3, '0')}-${entry.hash8}.${entry.ext}`,
  }))
}

export function defaultCacheDir(dataDir) {
  return path.join(String(dataDir), 'cache', 'wechat-images')
}
