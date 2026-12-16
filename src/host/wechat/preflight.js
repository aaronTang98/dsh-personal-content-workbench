// T8 WeChat local-baseline preflight (pure function): §5.3 check ids/severity/blocks + gate grading.
// Baseline export/manual blockers: empty title/body, assets unresolved, image size, HTML gate,
// unsupported render, missing cover. API limits only block draft_push (baseline warning).
import { parseGateMeta } from '../domain/hash.js'
import { extractImageRefs } from './assets.js'
import { renderWechatArticle } from './renderer.js'
import { checkHtml } from './gate.js'

export const WECHAT_GATES = Object.freeze(['export', 'manual', 'draft_push'])
export const WECHAT_CHECK_IDS = Object.freeze([
  'meta.title.empty', 'meta.body.empty', 'meta.version.missing',
  'wechat.title.length', 'wechat.short_title.invalid', 'wechat.author.length', 'wechat.digest.length',
  'wechat.content.chars', 'wechat.content.bytes',
  'wechat.assets.unresolved', 'wechat.image.size', 'wechat.html.gate', 'wechat.render.unsupported', 'wechat.cover.missing',
  'wechat.alt.empty', 'wechat.external_links', 'wechat.brand.missing', 'wechat.draft.capability',
])
const BASELINE_BLOCKS = Object.freeze(['export', 'manual', 'draft_push'])
const DRAFT_ONLY_BLOCKS = Object.freeze(['draft_push'])
const IMAGE_LIMIT_BYTES = 1024 * 1024

function makeCheck(id, severity, blocks, message, detail) {
  const check = { id, severity, blocks: Array.isArray(blocks) ? blocks : [], message }
  if (detail !== undefined) check.detail = detail
  return check
}

export function buildGateStatus(checks = []) {
  const out = {}
  for (const gate of WECHAT_GATES) {
    out[gate] = !checks.some((check) => check?.severity === 'block' && Array.isArray(check.blocks) && check.blocks.includes(gate))
  }
  return out
}

export function codepointLength(value) {
  return Array.from(String(value ?? '')).length
}

function firstCodePoints(value, count) {
  return Array.from(String(value ?? '')).slice(0, count).join('')
}

function parseMaybeJson(value) {
  if (typeof value !== 'string') return value
  try { return JSON.parse(value) } catch { return null }
}

function canonicalFromInput(input) {
  const candidates = [
    input?.version?.canonicalJson,
    input?.version?.canonical_json,
    input?.canonicalJson,
    input?.canonical_json,
  ]
  for (const candidate of candidates) {
    const parsed = parseMaybeJson(candidate)
    if (parsed && typeof parsed === 'object') return parsed
  }
  return null
}

function extractMarkdownImageRefs(markdown) {
  return extractImageRefs(markdown).map((item) => ({ alt: item.alt ?? '', src: item.src ?? '' }))
}

function extractHtmlImages(html) {
  const refs = []
  const re = /<img\b([^>]*)>/gi
  let match
  while ((match = re.exec(String(html ?? ''))) !== null) {
    const attrText = match[1] ?? ''
    const altMatch = /\balt\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/i.exec(attrText)
    const srcMatch = /\bsrc\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/i.exec(attrText)
    refs.push({
      alt: altMatch ? (altMatch[1] ?? altMatch[2] ?? altMatch[3] ?? '') : null,
      src: srcMatch ? (srcMatch[1] ?? srcMatch[2] ?? srcMatch[3] ?? '') : null,
    })
  }
  return refs
}

function sanitizeAssetSummary(entry) {
  if (typeof entry === 'string') return { url: entry }
  if (!entry || typeof entry !== 'object') return { url: '' }
  const out = {}
  const allowed = ['url', 'src', 'href', 'originalUrl', 'reason', 'message', 'status', 'ok', 'resolved', 'missing', 'tooLarge', 'oversized', 'formatSupported', 'supported', 'bytes', 'originalBytes', 'compressedBytes', 'compressedSizeBytes', 'sizeBytes', 'width', 'height', 'mime', 'ext', 'sha256', 'hash8', 'cacheFileName', 'localName', 'name', 'alt', 'error']
  for (const key of allowed) {
    if (entry[key] === undefined) continue
    if (key === 'buffer' || Buffer.isBuffer(entry[key])) continue
    out[key] = entry[key]
  }
  return out
}

function collectAssetStatus(input, markdown, html) {
  const unresolved = []
  const oversized = []
  const seen = new Set()
  const addUnresolved = (entry) => {
    const url = typeof entry === 'string' ? entry : (entry?.url ?? entry?.src ?? entry?.href ?? '')
    const key = `unresolved:${url}:${entry?.reason ?? ''}`
    if (seen.has(key)) return
    seen.add(key)
    const summary = sanitizeAssetSummary(entry)
    unresolved.push({ ...summary, ...(url ? { url } : {}), ...(summary.reason ? {} : { reason: 'unresolved' }) })
  }
  const addOversized = (entry) => {
    const url = typeof entry === 'string' ? entry : (entry?.url ?? entry?.src ?? entry?.name ?? '')
    const key = `oversized:${url}:${entry?.reason ?? ''}`
    if (seen.has(key)) return
    seen.add(key)
    const summary = sanitizeAssetSummary(entry)
    oversized.push({ ...summary, ...(url ? { url } : {}), ...(summary.reason ? {} : { reason: 'image_size' }) })
  }
  const visitEntry = (entry) => {
    if (!entry || typeof entry !== 'object') return
    const failed = entry.ok === false || entry.resolved === false || entry.unresolved === true || entry.missing === true || entry.status === 'failed' || entry.error !== undefined || entry.localPath === null
    if (failed) addUnresolved(entry)
    const compressedCandidates = [entry.compressedSizeBytes, entry.compressedBytes].filter((value) => value !== undefined && value !== null && Number.isFinite(Number(value))).map(Number)
    const rawCandidates = [entry.sizeBytes, entry.bytes, entry.size].filter((value) => value !== undefined && value !== null && Number.isFinite(Number(value))).map(Number)
    const effectiveSize = compressedCandidates.length > 0 ? Math.max(...compressedCandidates) : (rawCandidates.length > 0 ? Math.max(...rawCandidates) : null)
    const tooLarge = entry.tooLarge === true || entry.oversized === true || entry.formatSupported === false || entry.supported === false ||
      (effectiveSize !== null && effectiveSize > IMAGE_LIMIT_BYTES)
    if (tooLarge) addOversized(entry)
  }
  const visitStatus = (status) => {
    if (status === undefined || status === null) return
    if (Array.isArray(status)) {
      for (const entry of status) {
        if (typeof entry === 'string') addUnresolved(entry)
        else visitEntry(entry)
      }
      return
    }
    if (typeof status !== 'object') return
    if (Array.isArray(status.unresolved)) for (const entry of status.unresolved) addUnresolved(entry)
    if (Array.isArray(status.failed)) for (const entry of status.failed) addUnresolved(entry)
    if (Array.isArray(status.errors)) for (const entry of status.errors) addUnresolved(entry)
    if (Array.isArray(status.oversized)) for (const entry of status.oversized) addOversized(entry)
    if (Array.isArray(status.sizeErrors)) for (const entry of status.sizeErrors) addOversized(entry)
    if (Array.isArray(status.imageSizeErrors)) for (const entry of status.imageSizeErrors) addOversized(entry)
    if (Array.isArray(status.images)) for (const entry of status.images) visitEntry(entry)
    if (Array.isArray(status.assets)) for (const entry of status.assets) visitEntry(entry)
    if (status.ok === false && !Array.isArray(status.unresolved) && !Array.isArray(status.errors) && !Array.isArray(status.failed) && !Array.isArray(status.images) && !Array.isArray(status.assets)) {
      addUnresolved({ url: '', reason: 'assets_failed' })
    }
  }
  visitStatus(input.assets)
  visitStatus(input.assetResult)
  visitStatus(input.assetResults)
  visitStatus(input.imageResults)
  visitStatus(input.images)
  if (Array.isArray(input.assetsUnresolved)) for (const entry of input.assetsUnresolved) addUnresolved(entry)
  if (input.assetsUnresolvedCount > 0 && unresolved.length === 0) addUnresolved({ url: '', reason: 'assets_unresolved' })
  if (Array.isArray(input.assetsOversized)) for (const entry of input.assetsOversized) addOversized(entry)
  if (Array.isArray(input.unresolvedImages)) for (const entry of input.unresolvedImages) addUnresolved(entry)
  if (Array.isArray(input.oversizedImages)) for (const entry of input.oversizedImages) addOversized(entry)
  if (Array.isArray(input.imageSizeErrors)) for (const entry of input.imageSizeErrors) addOversized(entry)
  // Pure syntax-level bad image refs: empty src / dangerous scheme.
  for (const ref of extractMarkdownImageRefs(markdown)) {
    const src = String(ref.src ?? '').trim()
    if (src === '' || /^(?:javascript|vbscript|data:text|file):/i.test(src)) {
      addUnresolved({ url: src, reason: 'invalid_image_reference', alt: ref.alt })
    }
  }
  for (const ref of extractHtmlImages(html)) {
    const src = String(ref.src ?? '').trim()
    if (src === '' || /^(?:javascript|vbscript|data:text|file):/i.test(src)) {
      addUnresolved({ url: src, reason: 'invalid_image_reference', alt: ref.alt ?? '' })
    }
  }
  return { unresolved, oversized }
}

function resolveCoverStatus(input) {
  const hasKey = ['cover', 'coverResult', 'hasCover', 'hasValidCover', 'coverPresent', 'coverOk', 'coverMissing', 'coverAvailable'].some((key) => Object.hasOwn(input ?? {}, key))
  if (!hasKey) return { ok: false, reason: 'missing' }
  if (input.hasCover === false || input.hasValidCover === false || input.coverPresent === false || input.coverOk === false || input.coverMissing === true || input.coverAvailable === false) return { ok: false, reason: 'missing' }
  if (input.hasCover === true || input.hasValidCover === true || input.coverPresent === true || input.coverOk === true || input.coverAvailable === true || input.coverMissing === false) {
    const candidate = input.coverResult ?? input.cover
    if (candidate === undefined) return { ok: true }
  }
  const cover = input.coverResult ?? input.cover
  if (cover === true) return { ok: true }
  if (cover === false || cover === null || cover === undefined) return { ok: false, reason: 'missing' }
  if (typeof cover === 'object') {
    if (cover.missing === true || cover.present === false) return { ok: false, reason: 'missing' }
    if (cover.invalid === true || cover.ok === false) return { ok: false, reason: 'invalid' }
    if (Array.isArray(cover.errors) && cover.errors.length > 0) return { ok: false, reason: 'invalid', errors: cover.errors }
    if (cover.width !== undefined || cover.height !== undefined) {
      const valid = cover.width === 900 && (cover.height === 383 || cover.height === 900)
      return valid ? { ok: true } : { ok: false, reason: 'invalid_size' }
    }
    if (cover.present === true || cover.ok === true || cover.valid === true) return { ok: true }
  }
  return { ok: false, reason: 'missing' }
}

function resolveBrandName(input) {
  const raw = input.brandName ?? input.config?.brandName ?? input.brand?.name ?? ''
  return typeof raw === 'string' ? raw.trim() : ''
}

export function preflightWechat(input = {}, options = {}) {
  const safeInput = input && typeof input === 'object' ? input : {}
  const canonical = canonicalFromInput(safeInput)
  const title = String(safeInput.title ?? canonical?.title ?? safeInput.article?.title ?? '')
  const markdown = typeof (safeInput.markdown ?? safeInput.body ?? canonical?.body ?? safeInput.article?.body) === 'string'
    ? String(safeInput.markdown ?? safeInput.body ?? canonical?.body ?? safeInput.article?.body)
    : ''
  const meta = safeInput.meta && typeof safeInput.meta === 'object' ? safeInput.meta : (canonical?.meta ?? parseGateMeta(markdown))
  const frontmatterAuthor = /^---\r?\n([\s\S]*?)\r?\n---/.exec(markdown)?.[1]?.match(/^author:\s*["']?([^\n"']+)["']?\s*$/m)?.[1]?.trim()
  const author = String(safeInput.author ?? safeInput.article?.author ?? safeInput.frontmatter?.author ?? meta?.author ?? safeInput.config?.defaultAuthor ?? frontmatterAuthor ?? '')
  const digest = String(safeInput.digest ?? safeInput.article?.description ?? safeInput.description ?? safeInput.frontmatter?.description ?? meta?.description ?? '')
  const overrides = safeInput.channelOverrides ?? safeInput.channelTitleOverrides ?? safeInput.article?.channelOverrides ?? safeInput.article?.channelTitleOverrides ?? {}
  const htmlOverride = typeof safeInput.html === 'string' ? safeInput.html : (typeof safeInput.renderedHtml === 'string' ? safeInput.renderedHtml : null)
  const providedRender = safeInput.rendered && typeof safeInput.rendered === 'object' && typeof safeInput.rendered.html === 'string' ? safeInput.rendered : null
  const renderOptions = safeInput.tokens !== undefined ? { tokens: safeInput.tokens, themeId: safeInput.themeId } : { themeId: safeInput.themeId ?? 'default' }
  const rendered = providedRender ?? renderWechatArticle(markdown, renderOptions)
  const html = htmlOverride ?? rendered.html ?? ''
  const sourceCounts = htmlOverride ? (safeInput.sourceCounts ?? rendered.stats ?? null) : (rendered.stats ?? safeInput.sourceCounts ?? null)
  const checks = []
  const titleTrim = title.trim()
  const bodySource = markdown
  const bodyMarkdown = /^---\r?\n[\s\S]*?\r?\n---(?:\r?\n|$)/.test(bodySource) ? bodySource.replace(/^---\r?\n[\s\S]*?\r?\n---(?:\r?\n|$)/, '') : bodySource
  const bodyEmpty = bodyMarkdown.trim().length === 0
  if (titleTrim.length === 0) {
    checks.push(makeCheck('meta.title.empty', 'block', [...BASELINE_BLOCKS], '标题为空'))
  }
  if (bodyEmpty) {
    checks.push(makeCheck('meta.body.empty', 'block', [...BASELINE_BLOCKS], '正文为空'))
  }
  if (safeInput.versionMissing === true || (Object.hasOwn(safeInput, 'version') && safeInput.version === null)) {
    checks.push(makeCheck('meta.version.missing', 'block', ['site', ...BASELINE_BLOCKS], '缺少当前版本'))
  }
  // render unsupported
  const unsupportedList = []
  const unsupportedSeen = new Set()
  for (const entry of [...(Array.isArray(safeInput.unsupported) ? safeInput.unsupported : []), ...(Array.isArray(rendered.unsupported) ? rendered.unsupported : [])]) {
    const key = typeof entry === 'string' ? entry : JSON.stringify(entry)
    if (unsupportedSeen.has(key)) continue
    unsupportedSeen.add(key)
    unsupportedList.push(entry)
  }
  if (unsupportedList.length > 0) {
    const labels = unsupportedList.map((entry) => (typeof entry === 'string' ? entry : entry.language ?? 'unknown'))
    checks.push(makeCheck('wechat.render.unsupported', 'block', [...BASELINE_BLOCKS], `不支持渲染的内容：${labels.join(', ')}`, { unsupported: unsupportedList }))
  }
  // HTML gate
  const gateResult = checkHtml(html, { sourceCounts })
  if (!gateResult.ok) {
    checks.push(makeCheck('wechat.html.gate', 'block', [...BASELINE_BLOCKS], `HTML 门禁未通过：${gateResult.violations.map((v) => v.id).join(', ')}`, { violations: gateResult.violations }))
  }
  // assets + image size
  const assetStatus = collectAssetStatus(safeInput, bodySource, html)
  if (assetStatus.unresolved.length > 0) {
    checks.push(makeCheck('wechat.assets.unresolved', 'block', [...BASELINE_BLOCKS], `图片资产无法解析（${assetStatus.unresolved.length} 项）`, { unresolved: assetStatus.unresolved }))
  }
  if (assetStatus.oversized.length > 0) {
    checks.push(makeCheck('wechat.image.size', 'block', [...BASELINE_BLOCKS], `单图超过 1MB 或格式不可转（${assetStatus.oversized.length} 项）`, { images: assetStatus.oversized }))
  }
  // cover
  const cover = resolveCoverStatus(safeInput)
  if (!cover.ok) {
    checks.push(makeCheck('wechat.cover.missing', 'block', [...BASELINE_BLOCKS], '缺少封面或封面尺寸无效（需要 900×383 与 900×900）', { reason: cover.reason, ...(cover.errors ? { errors: cover.errors } : {}) }))
  }
  // short title validation + title length (draft_push only)
  const wechatOverrides = overrides && typeof overrides === 'object' ? overrides.wechat : null
  const hasOwnShort = Boolean(wechatOverrides && typeof wechatOverrides === 'object' && Object.hasOwn(wechatOverrides, 'title'))
  const rawShort = hasOwnShort ? wechatOverrides.title : undefined
  const trimmedShort = typeof rawShort === 'string' ? rawShort.trim() : ''
  const shortValid = hasOwnShort && typeof rawShort === 'string' && trimmedShort.length > 0 && codepointLength(trimmedShort) <= 32
  const savedShortTitle = shortValid ? trimmedShort : null
  if (hasOwnShort && !shortValid) {
    const reason = typeof rawShort !== 'string' ? 'type' : trimmedShort.length === 0 ? 'empty' : 'too_long'
    checks.push(makeCheck('wechat.short_title.invalid', 'block', [...DRAFT_ONLY_BLOCKS], '已保存短标题无效（必须为 1–32 个 Unicode 码点的非空字符串）', {
      reason,
      currentLength: typeof rawShort === 'string' ? codepointLength(rawShort) : null,
      limit: 32,
    }))
  }
  const effectiveDraftTitle = savedShortTitle ?? titleTrim
  const draftLength = codepointLength(effectiveDraftTitle)
  const suggestedShortTitle = firstCodePoints(titleTrim, 32)
  if (draftLength > 32) {
    checks.push(makeCheck('wechat.title.length', 'block', [...DRAFT_ONLY_BLOCKS], `标题超 32 字（当前 ${draftLength} 字；微信草稿 API 限制，草稿推送后置，不影响导出/人工粘贴）`, {
      currentLength: draftLength,
      limit: 32,
      suggestedShortTitle,
    }))
  }
  if (codepointLength(author) > 16) {
    checks.push(makeCheck('wechat.author.length', 'block', [...DRAFT_ONLY_BLOCKS], '作者超 16 字（草稿推送后置）', { currentLength: codepointLength(author), limit: 16 }))
  }
  if (codepointLength(digest) > 120) {
    checks.push(makeCheck('wechat.digest.length', 'block', [...DRAFT_ONLY_BLOCKS], '摘要超 120 字（草稿推送后置）', { currentLength: codepointLength(digest), limit: 120 }))
  }
  const htmlChars = codepointLength(html)
  if (htmlChars >= 20000) {
    checks.push(makeCheck('wechat.content.chars', 'block', [...DRAFT_ONLY_BLOCKS], '正文 HTML 达到 20000 字符上限（草稿推送后置）', { currentLength: htmlChars, limit: 20000 }))
  }
  const htmlBytes = Buffer.byteLength(html, 'utf8')
  if (htmlBytes >= IMAGE_LIMIT_BYTES) {
    checks.push(makeCheck('wechat.content.bytes', 'block', [...DRAFT_ONLY_BLOCKS], '正文 HTML 达到 1MB 字节上限（草稿推送后置）', { currentBytes: htmlBytes, limit: IMAGE_LIMIT_BYTES }))
  }
  // warnings
  const markdownRefs = extractMarkdownImageRefs(bodySource)
  const htmlRefs = extractHtmlImages(html)
  const emptyAltRefs = []
  for (const ref of markdownRefs) if (String(ref.alt ?? '').trim().length === 0) emptyAltRefs.push({ src: ref.src, alt: '' })
  if (emptyAltRefs.length === 0) {
    for (const ref of htmlRefs) if (ref.alt !== null && String(ref.alt).trim().length === 0) emptyAltRefs.push({ src: ref.src, alt: '' })
  }
  if (emptyAltRefs.length > 0) {
    checks.push(makeCheck('wechat.alt.empty', 'warn', [], `图片缺少 alt 文本（${emptyAltRefs.length} 张）`, { images: emptyAltRefs }))
  }
  const externalLinks = []
  const linkSeen = new Set()
  const linkRe = /<a\b[^>]*\bhref\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/gi
  let linkMatch
  while ((linkMatch = linkRe.exec(html)) !== null) {
    const href = linkMatch[1] ?? linkMatch[2] ?? linkMatch[3] ?? ''
    if (/^https?:\/\//i.test(href) && !/^https?:\/\/mp\.weixin\.qq\.com\//i.test(href) && !linkSeen.has(href)) {
      linkSeen.add(href)
      externalLinks.push(href)
    }
  }
  if (externalLinks.length > 0) {
    checks.push(makeCheck('wechat.external_links', 'warn', [], `正文含外链（微信不可点击）：${externalLinks.length} 个`, { count: externalLinks.length, urls: externalLinks }))
  }
  const brandName = resolveBrandName(safeInput)
  if (brandName.length === 0 || brandName === '账号名') {
    checks.push(makeCheck('wechat.brand.missing', 'warn', [], '封面品牌名未配置（将使用占位“公众号”）'))
  }
  checks.push(makeCheck('wechat.draft.capability', 'info', [], '草稿推送能力未启用（仅导出（草稿推送后置））'))
  const gateStatus = buildGateStatus(checks)
  return {
    checks,
    gateStatus,
    rendered: {
      html,
      blocked: Boolean(rendered.blocked) || unsupportedList.length > 0,
      unsupported: unsupportedList,
      stats: rendered.stats ?? null,
      themeId: rendered.themeId ?? 'default',
      tokens: rendered.tokens,
      warnings: rendered.warnings ?? [],
    },
    html,
    unsupported: unsupportedList,
    tokenWarnings: rendered.warnings ?? [],
    themeId: rendered.themeId ?? 'default',
    sourceCounts,
    gateResult,
    assets: {
      unresolved: assetStatus.unresolved,
      oversized: assetStatus.oversized,
      images: Array.isArray(safeInput.assets?.images) ? safeInput.assets.images.map(sanitizeAssetSummary) : [],
      ordered: Array.isArray(safeInput.assets?.ordered) ? safeInput.assets.ordered.map(sanitizeAssetSummary) : [],
    },
    cover,
  }
}

export const runWechatPreflight = preflightWechat
export const runPreflight = preflightWechat
export const preflight = preflightWechat
export const createWechatPreflight = () => preflightWechat
