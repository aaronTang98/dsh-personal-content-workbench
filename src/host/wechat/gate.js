// T8 WeChat final-HTML gate: no div/style/script/event attrs/iframe/form/external stylesheet,
// no fixed px width/height on body-flow elements, no centered root margin, counts not reduced,
// no residual fences/internal content, non-empty valid UTF-8 text.
import { renderWechatArticle } from './renderer.js'

const FORBIDDEN_TAGS = new Set(['div', 'style', 'script', 'iframe', 'form', 'object', 'embed', 'applet', 'base', 'noscript', 'template'])
const FLOW_TAGS = new Set(['main', 'article', 'section', 'p', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'blockquote', 'ol', 'ul', 'li'])
const ROOT_SKIP_TAGS = new Set(['html', 'head', 'body', 'meta', 'title', 'link'])
const DANGEROUS_URL = /^(?:javascript|vbscript|data:text\/html|data:application\/xhtml)/i
const SURROGATE = /[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/

function decodeEntities(value) {
  return String(value ?? '')
    .replace(/&quot;/gi, '"')
    .replace(/&#0*39;|&apos;/gi, "'")
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&amp;/gi, '&')
    .replace(/&nbsp;/gi, ' ')
}

function parseAttributes(attrText) {
  const attrs = []
  const re = /([^\s=/>]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+)))?/g
  let match
  while ((match = re.exec(attrText)) !== null) {
    const name = match[1].toLowerCase()
    if (!name || name === '/') continue
    const raw = match[2] ?? match[3] ?? match[4] ?? ''
    attrs.push({ name, value: decodeEntities(raw), raw: raw })
  }
  return attrs
}

function parseStyle(styleText) {
  const declarations = []
  for (const part of String(styleText ?? '').split(';')) {
    const idx = part.indexOf(':')
    if (idx < 0) continue
    const prop = part.slice(0, idx).trim().toLowerCase()
    const value = part.slice(idx + 1).trim()
    if (!prop) continue
    declarations.push({ prop, value, lower: value.toLowerCase() })
  }
  return declarations
}

function hasFixedPxSize(styleText) {
  for (const decl of parseStyle(styleText)) {
    if (['width', 'height', 'min-width', 'min-height', 'max-width', 'max-height'].includes(decl.prop) && /^-?\d+(?:\.\d+)?px\b/i.test(decl.value)) return decl
  }
  return null
}

function hasUnsafeStyle(styleText) {
  const text = String(styleText ?? '')
  // Raw quotes/angle brackets/control chars or event-like text inside a style value (decoded entities included) are unsafe.
  if (/[\u0000-\u001F\u007F"<>]/.test(text)) return 'forbidden_style_attr'
  if (/\bon[a-z]+\s*=/i.test(text)) return 'forbidden_style_attr'
  if (/@import/i.test(text)) return 'external_stylesheet'
  if (/(?:url\s*\(|expression\s*\(|javascript\s*:|behavior\s*:|-moz-binding)/i.test(text)) return 'forbidden_style_attr'
  for (const decl of parseStyle(text)) {
    if (decl.prop === 'position' && /fixed/i.test(decl.value)) return 'forbidden_style_attr'
  }
  return null
}

function isCenteredMargin(styleText) {
  for (const decl of parseStyle(styleText)) {
    if (decl.prop === 'margin-inline' && /\bauto\b/i.test(decl.value)) return true
    if ((decl.prop === 'margin-left' || decl.prop === 'margin-right') && /\bauto\b/i.test(decl.value)) return true
    if (decl.prop === 'margin') {
      const parts = decl.value.split(/\s+/).filter(Boolean)
      if (parts.length === 1 && /^auto$/i.test(parts[0])) return true
      if (parts.length === 2 && /^auto$/i.test(parts[1])) return true
      if (parts.length === 3 && /^auto$/i.test(parts[1])) return true
      if (parts.length === 4 && (/^auto$/i.test(parts[1]) || /^auto$/i.test(parts[3]))) return true
    }
  }
  return false
}

export function countHtmlContent(html) {
  const source = typeof html === 'string' ? html : ''
  const count = (re) => (source.match(re) ?? []).length
  return {
    headings: count(/<h[1-6]\b/gi),
    sections: count(/<section\b/gi),
    links: count(/<a\b/gi),
    images: count(/<img\b/gi),
    paragraphs: count(/<p\b/gi),
  }
}

function normalizeCounts(input, key) {
  if (!input) return null
  const value = input[key] ?? (key === 'headings' ? input.titles : undefined)
  return Number.isFinite(Number(value)) ? Number(value) : null
}

function resolveSourceCounts(options = {}) {
  if (options.sourceHtml) {
    const counts = countHtmlContent(options.sourceHtml)
    return counts
  }
  if (typeof options.sourceMarkdown === 'string') {
    return renderWechatArticle(options.sourceMarkdown).stats
  }
  const raw = options.sourceCounts ?? options.expectedCounts ?? options.source ?? options.counts
  if (!raw || typeof raw !== 'object') return null
  if (typeof raw.html === 'string') return countHtmlContent(raw.html)
  if (typeof raw.markdown === 'string') return renderWechatArticle(raw.markdown).stats
  return {
    headings: normalizeCounts(raw, 'headings'),
    sections: normalizeCounts(raw, 'sections'),
    links: normalizeCounts(raw, 'links'),
    images: normalizeCounts(raw, 'images'),
  }
}

function stripCodeAndPre(html) {
  return String(html)
    .replace(/<pre\b[^>]*>[\s\S]*?<\/pre>/gi, ' ')
    .replace(/<code\b[^>]*>[\s\S]*?<\/code>/gi, ' ')
}

export function checkHtml(html, options = {}) {
  if (typeof options === 'string') options = { sourceHtml: options }
  if (!options || typeof options !== 'object') options = {}
  const violations = []
  const add = (id, message, detail) => {
    const item = { id, ruleId: id, message }
    if (detail !== undefined) item.detail = detail
    violations.push(item)
  }
  if (typeof html !== 'string') {
    add('empty_output', 'HTML 必须是字符串且非空')
    return { ok: false, violations, counts: countHtmlContent(''), sourceCounts: resolveSourceCounts(options), rulesChecked: GATE_RULES }
  }
  if (html.trim() === '') {
    add('empty_output', 'HTML 输出为空')
    return { ok: false, violations, counts: countHtmlContent(html), sourceCounts: resolveSourceCounts(options), rulesChecked: GATE_RULES }
  }
  if (html.includes('\uFFFD') || html.includes('\u0000') || SURROGATE.test(html)) {
    add('invalid_utf8', 'HTML 含非 UTF-8 风险字符（替换符/NUL/孤立代理项）')
  }
  // BUG-20261217-06: only real unescaped residual fences/language markers OUTSIDE <pre>/<code>.
  // Code samples rendered escaped inside <pre>/<code>, and ordinary prose words like Mermaid/ECharts are allowed.
  const outsideCode = stripCodeAndPre(html)
  if (/```|~~~/i.test(outsideCode) || /(?:language|lang)-(?:mermaid|echarts)\b/i.test(outsideCode) || /\bdata-(?:language|lang)\s*=\s*["']?(?:mermaid|echarts)\b/i.test(outsideCode)) {
    add('residual_fence', 'HTML 含未转义的残留 Markdown 围栏/围栏语言标记')
  }
  // internal_content: only explicit internal markers (HTML comments / data-pcw-internal), not ordinary prose words.
  if (/<!--[\s\S]*?-->/.test(html)) {
    add('internal_content', 'HTML 含注释/内部内容')
  }
  if (/\bdata-(?:pcw-)?internal\b/i.test(html)) {
    add('internal_content', 'HTML 含明确内部标记 data-pcw-internal')
  }
  const visibleText = html.replace(/<[^>]*>/g, ' ').replace(/&[a-z#0-9]+;/gi, ' ')
  if (visibleText.replace(/\s+/g, '').length === 0 && !/<img\b/i.test(html)) {
    add('empty_output', 'HTML 无可见文本内容')
  }
  // tokenize tags
  const tagRe = /<\/?([a-zA-Z][a-zA-Z0-9-]*)((?:\s+[^<>]*?)?)\s*\/?>/g
  const elements = []
  let match
  while ((match = tagRe.exec(html)) !== null) {
    const full = match[0]
    const tag = match[1].toLowerCase()
    const isClose = full.startsWith('</')
    const attrText = match[2] ?? ''
    if (isClose) continue
    const attrs = parseAttributes(attrText)
    elements.push({ tag, attrs, index: match.index })
  }
  // root candidates for centered margin: html/body plus first non-skip element
  let firstRootSeen = false
  for (const el of elements) {
    if (FORBIDDEN_TAGS.has(el.tag)) {
      add(`forbidden_tag_${el.tag}`, `禁止标签 <${el.tag}>`)
    }
    if (el.tag === 'link') {
      add('external_stylesheet', '禁止外部 stylesheet/link 标签')
    }
    const styleAttrs = el.attrs.filter((a) => a.name === 'style')
    if (styleAttrs.length > 1) {
      add('duplicate_style_attr', `禁止重复 style 属性（<\${el.tag}> 发现 ${styleAttrs.length} 个）`, { tag: el.tag, count: styleAttrs.length })
    }
    for (const styleAttr of styleAttrs) {
      const styleText = styleAttr.value ?? ''
      if (!styleText) continue
      const unsafe = hasUnsafeStyle(styleText)
      if (unsafe) add(unsafe, `style 属性含不安全或外部样式：${unsafe}`)
      if (FLOW_TAGS.has(el.tag)) {
        const fixed = hasFixedPxSize(styleText)
        if (fixed) add('fixed_px_dimension', `正文流元素 <${el.tag}> 禁止 px 固定宽高：${fixed.prop}:${fixed.value}`, { tag: el.tag, prop: fixed.prop, value: fixed.value })
      }
      if (ROOT_SKIP_TAGS.has(el.tag) || (!firstRootSeen && !ROOT_SKIP_TAGS.has(el.tag))) {
        if (isCenteredMargin(styleText)) add('root_centered_margin', '根容器禁止固定水平居中 margin', { tag: el.tag })
      }
    }
    if (!ROOT_SKIP_TAGS.has(el.tag)) firstRootSeen = true
    for (const attr of el.attrs) {
      if (/^on/i.test(attr.name)) add('forbidden_event_attr', `禁止事件属性 ${attr.name}`, { tag: el.tag, attr: attr.name })
      if (attr.name === 'width' || attr.name === 'height') {
        if (FLOW_TAGS.has(el.tag) && /^\d+(?:px)?$/i.test(attr.value.trim())) {
          add('fixed_px_dimension', `<${el.tag}> 禁止 width/height 固定尺寸属性`, { tag: el.tag, attr: attr.name, value: attr.value })
        }
      }
      if ((attr.name === 'href' || attr.name === 'src') && DANGEROUS_URL.test(attr.value.trim())) {
        add('unsafe_url', `危险 URL scheme: ${attr.name}`, { tag: el.tag, attr: attr.name })
      }
      if (attr.name === 'style') {
        for (const decl of parseStyle(attr.value)) {
          if ((decl.prop === 'width' || decl.prop === 'height') && /^-?\d+(?:\.\d+)?px\b/i.test(decl.value) && !FLOW_TAGS.has(el.tag)) {
            add('fixed_px_dimension', `<${el.tag}> 禁止 px 固定宽高：${decl.prop}:${decl.value}`, { tag: el.tag, prop: decl.prop, value: decl.value })
          }
        }
      }
    }
  }
  const counts = countHtmlContent(html)
  const sourceCounts = resolveSourceCounts(options)
  if (sourceCounts) {
    for (const kind of ['headings', 'sections', 'links', 'images']) {
      const sourceValue = Number(sourceCounts[kind])
      if (Number.isFinite(sourceValue) && counts[kind] < sourceValue) {
        add('content_count_reduced', `内容数量减少：${kind} 当前 ${counts[kind]} < 源 ${sourceValue}`, { kind, current: counts[kind], source: sourceValue })
      }
    }
  }
  // dedupe exact duplicate rule+detail
  const seen = new Set()
  const deduped = []
  for (const v of violations) {
    const key = `${v.id}|${v.message}|${JSON.stringify(v.detail ?? null)}`
    if (seen.has(key)) continue
    seen.add(key)
    deduped.push(v)
  }
  return { ok: deduped.length === 0, violations: deduped, counts, sourceCounts, rulesChecked: GATE_RULES }
}

export const GATE_RULES = Object.freeze([
  'empty_output', 'invalid_utf8', 'residual_fence', 'internal_content',
  'forbidden_tag_div', 'forbidden_tag_style', 'forbidden_tag_script', 'forbidden_tag_iframe', 'forbidden_tag_form',
  'forbidden_event_attr', 'forbidden_style_attr', 'external_stylesheet', 'fixed_px_dimension',
  'root_centered_margin', 'content_count_reduced', 'duplicate_style_attr', 'unsafe_url',
])

export const checkWechatHtml = checkHtml
export const validateHtml = checkHtml
export const analyzeHtml = countHtmlContent
export const validateWechatHtml = checkHtml
