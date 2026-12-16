// T8 WeChat local baseline: design tokens (single theme `default`, schema_version:1).
// Pure, deterministic validation with safe per-field fallback + warnings; no writes/network.
import fs from 'node:fs'

export const THEME_ID = 'default'
export const TOKENS_SCHEMA_VERSION = 1
export const TOKENS_VERSION = 1
export const THEME_IDS = Object.freeze(['default'])

const DEFAULT_THEME_FILE = new URL('./themes/default.json', import.meta.url)
const rawDefaultTheme = JSON.parse(fs.readFileSync(DEFAULT_THEME_FILE, 'utf8'))

function deepFreeze(value) {
  if (value && typeof value === 'object') {
    for (const key of Object.keys(value)) deepFreeze(value[key])
    Object.freeze(value)
  }
  return value
}

export const DEFAULT_THEME = deepFreeze(rawDefaultTheme)

const COLOR_KEYS = ['primary', 'accent', 'text', 'heading', 'muted', 'border', 'background', 'codeBg', 'quoteBg', 'link']
const FONT_SIZE_KEYS = ['body', 'h1', 'h2', 'h3', 'small', 'code']
const LINE_HEIGHT_KEYS = ['body', 'heading', 'code']
const SPACING_KEYS = ['paragraph', 'section', 'list', 'blockquote', 'image', 'code']
const HEX6 = /^#[0-9a-fA-F]{6}$/
// Strict allowlist: letters/digits/space/comma/single-quote/underscore/dot/hyphen only.
// Rejects double quotes, backslash, newlines/control chars, colon, semicolon, parentheses, equals, angle brackets, backtick.
const SAFE_FONT_FAMILY = /^[\p{L}\p{N} ,'_.-]{1,300}$/u

function warning(id, field, message, fallback) {
  return { id, field, message, fallback }
}

function isFiniteNumber(value) {
  return typeof value === 'number' && Number.isFinite(value)
}

function normalizeImageWidthToken(value) {
  if (isFiniteNumber(value) && value >= 1 && value <= 100) return { ok: true, value }
  if (typeof value === 'string') {
    const match = /^(\d{1,3})%$/.exec(value.trim())
    if (match) {
      const num = Number(match[1])
      if (num >= 1 && num <= 100) return { ok: true, value: num }
    }
  }
  return { ok: false }
}

function defaultTokens() {
  const d = DEFAULT_THEME
  return {
    schemaVersion: TOKENS_SCHEMA_VERSION,
    themeId: THEME_ID,
    version: TOKENS_VERSION,
    colors: Object.fromEntries(COLOR_KEYS.map((key) => [key, d.colors[key]])),
    fontFamily: d.fontFamily,
    fontSize: Object.fromEntries(FONT_SIZE_KEYS.map((key) => [key, d.fontSize[key]])),
    lineHeight: Object.fromEntries(LINE_HEIGHT_KEYS.map((key) => [key, d.lineHeight[key]])),
    spacing: Object.fromEntries(SPACING_KEYS.map((key) => [key, d.spacing[key]])),
    imageWidth: d.imageWidth,
    imageRadius: d.imageRadius,
  }
}

/**
 * Validate/resolve a theme object or partial token overrides.
 * Invalid values never throw: each falls back to the default theme value and emits a warning.
 * Returns { ok, themeId, schemaVersion, version, tokens, warnings }.
 */
export function validateTokens(input, options = {}) {
  const defaults = defaultTokens()
  const warnings = []
  let source = input
  const requestedThemeId = typeof input === 'string'
    ? input
    : (input && typeof input === 'object' ? (input.themeId ?? input.theme_id ?? options.themeId) : options.themeId) ?? THEME_ID
  const requestedId = String(requestedThemeId ?? THEME_ID)
  const themeId = requestedId !== THEME_ID ? THEME_ID : requestedId
  if (requestedId !== THEME_ID) {
    warnings.push(warning('tokens.theme.unknown', 'themeId', `未知主题 ${requestedId}，已安全回退到默认主题 default`, THEME_ID))
    source = {}
  }
  const tokens = defaults
  let schemaOk = true
  if (source !== undefined && source !== null && source !== '') {
    if (typeof source === 'string') {
      source = {}
    } else if (typeof source !== 'object' || Array.isArray(source)) {
      warnings.push(warning('tokens.invalid', '', '设计 tokens 不是对象，已安全回退到默认主题', THEME_ID))
      source = {}
    }
  } else {
    source = {}
  }
  const rawSchema = source.schema_version ?? source.schemaVersion
  if (rawSchema !== undefined && rawSchema !== TOKENS_SCHEMA_VERSION) {
    schemaOk = false
    warnings.push(warning('tokens.schema_version.unsupported', 'schema_version', `不支持的 tokens schema_version=${String(rawSchema)}，已安全回退到默认主题`, TOKENS_SCHEMA_VERSION))
    return { ok: false, themeId: THEME_ID, schemaVersion: TOKENS_SCHEMA_VERSION, version: TOKENS_VERSION, tokens: deepFreeze(defaults), warnings }
  }
  // colors
  const colorsInput = source.colors !== undefined && source.colors !== null && typeof source.colors === 'object' ? source.colors : null
  if (source.colors !== undefined && (!colorsInput || Array.isArray(colorsInput))) {
    warnings.push(warning('tokens.invalid', 'colors', 'colors 必须是对象，已使用默认颜色', 'default.colors'))
  }
  for (const key of COLOR_KEYS) {
    const value = colorsInput ? colorsInput[key] : undefined
    if (value === undefined) continue
    if (typeof value !== 'string' || !HEX6.test(value)) {
      warnings.push(warning('tokens.color.invalid', `colors.${key}`, `颜色 ${key} 必须是 6 位 hex，已回退为 ${defaults.colors[key]}`, defaults.colors[key]))
    } else {
      tokens.colors[key] = value
    }
  }
  if (source.fontFamily !== undefined) {
    if (typeof source.fontFamily !== 'string' || source.fontFamily.trim().length === 0 || !SAFE_FONT_FAMILY.test(source.fontFamily)) {
      warnings.push(warning('tokens.font_family.invalid', 'fontFamily', '字体族无效或包含不安全字符，已回退默认字体族', defaults.fontFamily))
    } else {
      tokens.fontFamily = source.fontFamily
    }
  }
  // font sizes
  if (source.fontSize !== undefined && (!source.fontSize || typeof source.fontSize !== 'object' || Array.isArray(source.fontSize))) {
    warnings.push(warning('tokens.invalid', 'fontSize', 'fontSize 必须是对象，已使用默认字号', 'default.fontSize'))
  }
  const fontSizeInput = source.fontSize && typeof source.fontSize === 'object' && !Array.isArray(source.fontSize) ? source.fontSize : null
  for (const key of FONT_SIZE_KEYS) {
    const value = fontSizeInput ? fontSizeInput[key] : undefined
    if (value === undefined) continue
    const min = key === 'body' ? 15 : 10
    if (!isFiniteNumber(value) || value < min || value > 72) {
      warnings.push(warning('tokens.font_size.invalid', `fontSize.${key}`, `${key} 字号必须在 ${min}–72px 之间，已回退为 ${defaults.fontSize[key]}px`, defaults.fontSize[key]))
    } else {
      tokens.fontSize[key] = value
    }
  }
  // line heights
  if (source.lineHeight !== undefined && (!source.lineHeight || typeof source.lineHeight !== 'object' || Array.isArray(source.lineHeight))) {
    warnings.push(warning('tokens.invalid', 'lineHeight', 'lineHeight 必须是对象，已使用默认行高', 'default.lineHeight'))
  }
  const lineHeightInput = source.lineHeight && typeof source.lineHeight === 'object' && !Array.isArray(source.lineHeight) ? source.lineHeight : null
  for (const key of LINE_HEIGHT_KEYS) {
    const value = lineHeightInput ? lineHeightInput[key] : undefined
    if (value === undefined) continue
    if (!isFiniteNumber(value) || value < 1 || value > 3) {
      warnings.push(warning('tokens.line_height.invalid', `lineHeight.${key}`, `${key} 行高必须在 1–3 之间，已回退为 ${defaults.lineHeight[key]}`, defaults.lineHeight[key]))
    } else {
      tokens.lineHeight[key] = value
    }
  }
  // spacing
  if (source.spacing !== undefined && (!source.spacing || typeof source.spacing !== 'object' || Array.isArray(source.spacing))) {
    warnings.push(warning('tokens.invalid', 'spacing', 'spacing 必须是对象，已使用默认间距', 'default.spacing'))
  }
  const spacingInput = source.spacing && typeof source.spacing === 'object' && !Array.isArray(source.spacing) ? source.spacing : null
  for (const key of SPACING_KEYS) {
    const value = spacingInput ? spacingInput[key] : undefined
    if (value === undefined) continue
    if (!isFiniteNumber(value) || value < 0 || value > 200) {
      warnings.push(warning('tokens.spacing.invalid', `spacing.${key}`, `${key} 间距必须在 0–200px 之间，已回退为 ${defaults.spacing[key]}px`, defaults.spacing[key]))
    } else {
      tokens.spacing[key] = value
    }
  }
  if (source.imageWidth !== undefined) {
    const normalized = normalizeImageWidthToken(source.imageWidth)
    if (!normalized.ok) {
      warnings.push(warning('tokens.image_width.invalid', 'imageWidth', `图片宽度必须为 1–100 的数字或百分比，已回退为 ${defaults.imageWidth}%`, defaults.imageWidth))
    } else {
      tokens.imageWidth = normalized.value
    }
  }
  if (source.imageRadius !== undefined) {
    if (!isFiniteNumber(source.imageRadius) || source.imageRadius < 0 || source.imageRadius > 32) {
      warnings.push(warning('tokens.image_radius.invalid', 'imageRadius', `图片圆角必须在 0–32px 之间，已回退为 ${defaults.imageRadius}px`, defaults.imageRadius))
    } else {
      tokens.imageRadius = source.imageRadius
    }
  }
  const result = deepFreeze(tokens)
  return {
    ok: schemaOk && warnings.length === 0,
    themeId,
    schemaVersion: TOKENS_SCHEMA_VERSION,
    version: TOKENS_VERSION,
    tokens: result,
    warnings,
  }
}

export function resolveDesignTokens(input, options = {}) {
  return validateTokens(input, options)
}

export function loadTheme(themeId = THEME_ID) {
  const resolved = validateTokens({ themeId }, { themeId })
  return { id: resolved.themeId, themeId: resolved.themeId, schemaVersion: resolved.schemaVersion, version: resolved.version, tokens: resolved.tokens, warnings: resolved.warnings }
}

export function listThemes() {
  return Object.freeze([{ id: THEME_ID, name: THEME_ID, file: 'themes/default.json' }])
}

export const THEMES = deepFreeze({ default: DEFAULT_THEME })
export const validateDesignTokens = validateTokens
export const resolveTokens = resolveDesignTokens
