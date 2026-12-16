// T9 WeChat local baseline cover generator: 1 deterministic SVG template -> two PNG sizes.
import fs from 'node:fs'
import crypto from 'node:crypto'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { Resvg } from '@resvg/resvg-js'
import { createError } from '../shared/errors.js'
import { validateTokens } from './design-tokens.js'

export const COVER_TEMPLATE_ID = 'default'
export const COVER_SIZES = Object.freeze({
  cover235: Object.freeze({ width: 900, height: 383, ratio: '2.35:1' }),
  cover11: Object.freeze({ width: 900, height: 900, ratio: '1:1' }),
})

const MODULE_DIR = path.dirname(fileURLToPath(import.meta.url))
const TEMPLATE_PATH = path.join(MODULE_DIR, 'templates', 'cover', 'default.svg')
const DEFAULT_FONT_CANDIDATES = [
  '/System/Library/Fonts/PingFang.ttc',
  '/System/Library/Fonts/STHeiti Medium.ttc',
  '/System/Library/Fonts/STHeiti Light.ttc',
  '/System/Library/Fonts/Supplemental/Songti.ttc',
  '/Library/Fonts/Noto Sans CJK SC.otf',
  '/usr/share/fonts/opentype/noto/NotoSansCJK-Regular.ttc',
  '/usr/share/fonts/truetype/noto/NotoSansCJK-Regular.ttc',
  '/usr/share/fonts/truetype/wqy/wqy-zenhei.ttc',
]

function escapeXml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;')
}

function codepoints(value) {
  return Array.from(String(value ?? ''))
}

function truncateCodepoints(value, limit) {
  const chars = codepoints(value)
  if (chars.length <= limit) return { text: chars.join(''), truncated: false }
  return { text: chars.slice(0, Math.max(0, limit - 1)).join('') + '…', truncated: true }
}

export function resolveFontFiles({ fontPath, fontPaths, config } = {}) {
  const injected = fontPaths ?? fontPath ?? config?.wechat?.fontPaths ?? config?.wechat?.fontPath
  const check = (candidate) => {
    if (typeof candidate !== 'string' || candidate.trim() === '') return null
    const resolved = candidate.startsWith('~') ? path.join(process.env.HOME ?? '', candidate.slice(1)) : candidate
    try {
      if (fs.existsSync(resolved) && fs.statSync(resolved).isFile()) return resolved
    } catch { /* ignore */ }
    return null
  }
  if (injected !== undefined && injected !== null) {
    const list = Array.isArray(injected) ? injected : [injected]
    const found = list.map(check).filter(Boolean)
    if (found.length === 0) {
      throw createError('internal', '中文字体缺失：注入的字体文件不存在，请检查 wechat.fontPath/fontPaths 配置', { fontPaths: list })
    }
    return found
  }
  for (const candidate of DEFAULT_FONT_CANDIDATES) {
    const ok = check(candidate)
    if (ok) return [ok]
  }
  throw createError('internal', '中文字体缺失：未找到可用中文字体文件（PingFang/Noto/STHeiti/Songti 等），请配置 wechat.fontPath', { candidates: DEFAULT_FONT_CANDIDATES })
}

function approximateWidth(char) {
  if (/[\u1100-\u11ff\u2e80-\u9fff\ua960-\ua97f\uac00-\ud7ff\uf900-\ufaff\ufe30-\ufe4f\uff00-\uffef]/u.test(char)) return 1
  if (char === ' ') return 0.32
  return 0.56
}

function wrapText(text, { maxWidth, fontSize, maxLines, ellipsis = true }) {
  const chars = codepoints(String(text ?? '').replace(/\s+/g, ' ').trim())
  if (chars.length === 0) return ['']
  const limit = maxWidth / fontSize
  const lines = []
  let current = ''
  let width = 0
  let index = 0
  let truncated = false
  for (; index < chars.length; index += 1) {
    const char = chars[index]
    const w = approximateWidth(char)
    if (width + w > limit && current.length > 0) {
      lines.push(current)
      current = ''
      width = 0
      if (lines.length >= maxLines) { truncated = true; break }
    }
    current += char
    width += w
  }
  if (lines.length < maxLines && current.length > 0) lines.push(current)
  if (ellipsis && (truncated || index < chars.length || (lines.length === maxLines && current.length > 0 && !lines.includes(current)))) {
    const last = codepoints(lines[lines.length - 1] ?? '')
    const trimmed = last.length > 1 ? last.slice(0, last.length - 1).join('') : ''
    lines[lines.length - 1] = trimmed + '…'
  }
  return lines
}

export function normalizeCoverSubtitle({ digest, subtitle, title } = {}) {
  let source = typeof subtitle === 'string' && subtitle.trim().length > 0 ? subtitle : (typeof digest === 'string' ? digest : '')
  source = source
    .replace(/^\s*(?:[#>*\-]+|\d+\.)\s+/gm, '')
    .replace(/[*_`~]/g, '')
    .replace(/!\[[^\]]*\]\([^)]*\)/g, '')
    .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/\s+/g, ' ')
    .trim()
  if (title && source === String(title).trim()) source = ''
  const { text } = truncateCodepoints(source, 60)
  return text
}

export function formatBrandLine(brandName, template, { yearMonth } = {}) {
  const brandRaw = typeof brandName === 'string' ? brandName.trim() : ''
  const missingBrand = brandRaw.length === 0 || brandRaw === '账号名'
  const brand = missingBrand ? '公众号' : brandRaw
  const ym = String(yearMonth ?? currentYearMonth())
  const tpl = typeof template === 'string' && template.trim().length > 0 ? template : '{brand} · {YYYY.MM}'
  return { brand, brandLine: tpl.replaceAll('{brand}', brand).replaceAll('{YYYY.MM}', ym), missingBrand }
}

function currentYearMonth(now = Date.now()) {
  const date = new Date(now)
  return `${date.getUTCFullYear()}.${String(date.getUTCMonth() + 1).padStart(2, '0')}`
}

function getYearMonth(options = {}) {
  if (typeof options.yearMonth === 'string' && options.yearMonth.trim().length > 0) return options.yearMonth.trim()
  const ms = options.now !== undefined ? Number(options.now) : (options.clock?.now ? options.clock.now() : Date.now())
  return currentYearMonth(ms)
}

export function buildCoverSvg({ width, height, title, subtitle, brandLine, tokens, footer }) {
  let template
  try { template = fs.readFileSync(TEMPLATE_PATH, 'utf8') } catch (error) {
    throw createError('internal', `封面模板读取失败：${error?.message ?? error}`, { templatePath: TEMPLATE_PATH })
  }
  const isSquare = height >= width
  const pad = isSquare ? 72 : 48
  const contentWidth = width - pad * 2
  const titleSize = isSquare ? 54 : 38
  const subtitleSize = isSquare ? 26 : 20
  const brandSize = isSquare ? 24 : 20
  const footerSize = isSquare ? 20 : 16
  const titleText = String(title ?? '').trim().length > 0 ? String(title).trim() : '（无标题）'
  const titleLines = wrapText(titleText, { maxWidth: contentWidth, fontSize: titleSize, maxLines: 3 })
  const subtitleLines = wrapText(subtitle || '', { maxWidth: contentWidth, fontSize: subtitleSize, maxLines: 2 })
  const brandY = isSquare ? 112 : 76
  const titleY1 = isSquare ? 320 : 176
  const titleLineHeight = Math.round(titleSize * 1.28)
  const subtitleBaseY = isSquare ? 760 : 314
  const subtitleLineHeight = Math.round(subtitleSize * 1.4)
  const footerLineY = height - (isSquare ? 62 : 44)
  const footerY = height - (isSquare ? 28 : 18)
  const colors = tokens.colors
  const replacements = {
    __WIDTH__: String(width),
    __HEIGHT__: String(height),
    __PAD__: String(pad),
    __CONTENT_WIDTH__: String(contentWidth),
    __BAR_WIDTH__: String(isSquare ? 120 : 96),
    __BG__: escapeXml(colors.background),
    __ACCENT__: escapeXml(colors.primary),
    __BORDER__: escapeXml(colors.border),
    __HEADING__: escapeXml(colors.heading),
    __TEXT__: escapeXml(colors.text),
    __MUTED__: escapeXml(colors.muted),
    __FONT_FAMILY__: escapeXml("'PingFang SC', 'Noto Sans CJK SC', 'STHeiti', sans-serif"),
    __BRAND_SIZE__: String(brandSize),
    __BRAND_Y__: String(brandY),
    __BRAND_LINE__: escapeXml(brandLine),
    __TITLE_SIZE__: String(titleSize),
    __TITLE_Y1__: String(titleY1),
    __TITLE_Y2__: String(titleY1 + titleLineHeight),
    __TITLE_Y3__: String(titleY1 + titleLineHeight * 2),
    __TITLE_1__: escapeXml(titleLines[0] ?? ''),
    __TITLE_2__: escapeXml(titleLines[1] ?? ''),
    __TITLE_3__: escapeXml(titleLines[2] ?? ''),
    __SUBTITLE_SIZE__: String(subtitleSize),
    __SUBTITLE_Y1__: String(subtitleBaseY),
    __SUBTITLE_Y2__: String(subtitleBaseY + subtitleLineHeight),
    __SUBTITLE_1__: escapeXml(subtitleLines[0] ?? ''),
    __SUBTITLE_2__: escapeXml(subtitleLines[1] ?? ''),
    __FOOTER_SIZE__: String(footerSize),
    __FOOTER_LINE_Y__: String(footerLineY),
    __FOOTER_Y__: String(footerY),
    __FOOTER__: escapeXml(footer ?? ''),
  }
  let svg = template
  for (const [key, value] of Object.entries(replacements)) svg = svg.replaceAll(key, value)
  return { svg, titleLines, subtitleLines, templateId: COVER_TEMPLATE_ID }
}

export function generateWechatCovers(input = {}) {
  const options = input.options ?? {}
  const tokensInput = input.tokens !== undefined ? input.tokens : (options.tokens !== undefined ? options.tokens : {})
  const validation = validateTokens(tokensInput)
  const tokens = validation.tokens
  const title = String(input.title ?? '')
  const subtitle = normalizeCoverSubtitle({ digest: input.digest, subtitle: input.subtitle ?? input.channelOverrides?.wechat?.subtitle, title })
  const yearMonth = getYearMonth({ ...options, now: input.now, clock: input.clock })
  const brand = formatBrandLine(input.brandName ?? input.config?.wechat?.brandName ?? input.config?.brandName, input.brandLineTemplate ?? input.config?.wechat?.brandLineTemplate, { yearMonth })
  const generatedAt = input.generatedAt ?? options.generatedAt ?? new Date(input.now ?? options.now ?? (input.clock?.now ? input.clock.now() : Date.now())).toISOString()
  const fontFiles = resolveFontFiles({
    fontPath: input.fontPath ?? options.fontPath,
    fontPaths: input.fontPaths ?? options.fontPaths,
    config: input.config,
  })
  const footer = input.author ? `${brand.brandLine} · ${String(input.author).trim()}` : brand.brandLine
  const ResvgImpl = input.ResvgImpl ?? options.ResvgImpl ?? Resvg
  const renderOne = (width, height) => {
    const { svg } = buildCoverSvg({ width, height, title, subtitle, brandLine: brand.brandLine, tokens, footer })
    let png
    try {
      const resvg = new ResvgImpl(svg, {
        fitTo: { mode: 'original' },
        font: { fontFiles, loadSystemFonts: false, defaultFontFamily: "'PingFang SC', 'Noto Sans CJK SC', 'STHeiti', sans-serif" },
      })
      png = resvg.render().asPng()
    } catch (error) {
      throw createError('internal', `封面渲染失败：${error?.message ?? error}`)
    }
    const sha256 = crypto.createHash('sha256').update(png).digest('hex')
    return { buffer: png, bytes: png.length, width, height, mime: 'image/png', sha256, templateId: COVER_TEMPLATE_ID }
  }
  const cover235 = renderOne(COVER_SIZES.cover235.width, COVER_SIZES.cover235.height)
  const cover11 = renderOne(COVER_SIZES.cover11.width, COVER_SIZES.cover11.height)
  return {
    templateId: COVER_TEMPLATE_ID,
    themeId: validation.themeId,
    tokensVersion: validation.version,
    tokens,
    title,
    subtitle,
    brandName: brand.brand,
    brandLine: brand.brandLine,
    footer,
    yearMonth,
    generatedAt,
    fontFiles,
    cover235,
    cover11,
    covers: { cover235, cover11 },
    warnings: [
      ...validation.warnings,
      ...(brand.missingBrand ? [{ id: 'wechat.brand.missing', field: 'brandName', message: '封面品牌名未配置，使用占位“公众号”' }] : []),
    ],
  }
}

export const generateCovers = generateWechatCovers
export const renderWechatCovers = generateWechatCovers
