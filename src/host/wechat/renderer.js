// T8 WeChat local baseline renderer: deterministic Markdown -> inline-styled HTML.
// No class dependency, no raw/dangerous HTML, Mermaid/ECharts fences are blocked and reported.
import MarkdownIt from 'markdown-it'
import { validateTokens } from './design-tokens.js'

function escapeHtml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
}

function escapeAttr(value) {
  return escapeHtml(value).replace(/"/g, '&quot;')
}

const DANGEROUS_BLOCKS = /<(script|style|iframe|form|object|embed|noscript|template|svg|math)\b[^>]*>[\s\S]*?<\/\1\s*>/gi
const DANGEROUS_TAGS = /<\/?(?:script|style|iframe|form|object|embed|noscript|template|svg|math|div|span|link|meta|base|input|button|textarea|select|option|p|a|img|h[1-6]|ul|ol|li|table|thead|tbody|tr|th|td|pre|code|blockquote|hr|br|strong|em|b|i|u|del|s|sub|sup)(?:\s[^>]*)?\/?>/gi
const HTML_COMMENT = /<!--[\s\S]*?-->/g

function stripDangerousHtmlInSegment(segment) {
  let out = segment.replace(HTML_COMMENT, '')
  out = out.replace(DANGEROUS_BLOCKS, '')
  out = out.replace(DANGEROUS_TAGS, '')
  // Any remaining raw tag-like constructs are escaped later by markdown-it (html:false).
  return out
}

function stripDangerousHtml(markdown) {
  const lines = String(markdown ?? '').replace(/\r\n?/g, '\n').split('\n')
  const segments = []
  let current = []
  let fence = null
  const flushText = () => {
    if (current.length === 0) return
    const text = current.join('\n')
    current = []
    // Preserve inline code spans while stripping raw HTML outside them.
    const parts = text.split(/(`+[^`]*`+)/g)
    segments.push(parts.map((part, index) => (index % 2 === 1 ? part : stripDangerousHtmlInSegment(part))).join(''))
  }
  for (const line of lines) {
    const fenceMatch = /^\s{0,3}(`{3,}|~{3,})/.exec(line)
    if (fence) {
      segments.push(line)
      if (fenceMatch && fenceMatch[1][0] === fence[0] && fenceMatch[1].length >= fence.length) fence = null
      continue
    }
    if (fenceMatch) {
      flushText()
      fence = fenceMatch[1]
      segments.push(line)
      continue
    }
    current.push(line)
  }
  flushText()
  return segments.join('\n')
}

function stripDangerousHtmlFromInline(text) {
  const parts = String(text ?? '').split(/(`+[^`]*`+)/g)
  return parts.map((part, index) => (index % 2 === 1 ? part : stripDangerousHtmlInSegment(part))).join('')
}

function isSafeUrl(url, { image = false } = {}) {
  if (typeof url !== 'string') return false
  const value = url.trim()
  if (value.length === 0) return false
  if (/^(javascript|vbscript|file|data):/i.test(value)) return false
  if (image && /^data:image\//i.test(value)) return true
  if (/^(https?:)?\/\//i.test(value)) return true
  if (/^mailto:/i.test(value)) return !image
  if (/^(\/(?!\/)|\.\/|\.\.\/|#)/.test(value)) return true
  // relative paths without scheme (e.g. images/001-x.png)
  if (!/^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(value)) return true
  return false
}

function preprocessFootnotes(markdown) {
  const lines = markdown.split('\n')
  const definitions = new Map()
  const kept = []
  let fence = null
  for (const line of lines) {
    const fenceMatch = /^\s{0,3}(`{3,}|~{3,})/.exec(line)
    if (fence) {
      kept.push(line)
      if (fenceMatch && fenceMatch[1][0] === fence[0] && fenceMatch[1].length >= fence.length) fence = null
      continue
    }
    if (fenceMatch) {
      fence = fenceMatch[1]
      kept.push(line)
      continue
    }
    const defMatch = /^\[\^([^\]\s]+)\]:\s*(.*)$/.exec(line)
    if (defMatch) {
      definitions.set(defMatch[1], defMatch[2].trim())
      continue
    }
    kept.push(line)
  }
  if (definitions.size === 0) return { markdown, definitions, order: [] }
  const order = []
  const indexById = new Map()
  const replaceRefs = (text) => {
    const parts = text.split(/(`+[^`]*`+)/g)
    return parts.map((part, partIndex) => {
      if (partIndex % 2 === 1) return part
      return part.replace(/\[\^([^\]\s]+)\]/g, (full, id) => {
        if (!definitions.has(id)) return full
        if (!indexById.has(id)) {
          order.push(id)
          indexById.set(id, order.length)
        }
        return `PCWFOOTNOTEREF${indexById.get(id)}END`
      })
    }).join('')
  }
  // Also replace refs inside fenced code? No: only outside fences; iterate lines preserving fence state.
  const out = []
  fence = null
  for (const line of kept) {
    const fenceMatch = /^\s{0,3}(`{3,}|~{3,})/.exec(line)
    if (fence) {
      out.push(line)
      if (fenceMatch && fenceMatch[1][0] === fence[0] && fenceMatch[1].length >= fence.length) fence = null
      continue
    }
    if (fenceMatch) {
      fence = fenceMatch[1]
      out.push(line)
      continue
    }
    out.push(replaceRefs(line))
  }
  return { markdown: out.join('\n'), definitions, order }
}

function unwrapParagraphsInFootnote(html) {
  // Notes are rendered inline; strip the outer <p> wrapper if present.
  return html.replace(/^<p\b[^>]*>([\s\S]*)<\/p>$/, '$1')
}

function buildStyles(tokens) {
  const c = tokens.colors
  const fs = tokens.fontSize
  const lh = tokens.lineHeight
  const sp = tokens.spacing
  const font = tokens.fontFamily
  const root = `font-family:${font};font-size:${fs.body}px;line-height:${lh.body};color:${c.text};word-wrap:break-word;overflow-wrap:break-word;`
  const headingBase = `font-family:${font};font-weight:bold;color:${c.heading};line-height:${lh.heading};`
  const heading = {
    h1: `${headingBase}font-size:${fs.h1}px;margin:0 0 ${sp.paragraph}px;`,
    h2: `${headingBase}font-size:${fs.h2}px;margin:${sp.section}px 0 ${sp.paragraph - 4}px;padding-left:10px;border-left:4px solid ${c.primary};`,
    h3: `${headingBase}font-size:${fs.h3}px;margin:${sp.paragraph + 4}px 0 ${sp.list + 2}px;`,
    h4: `${headingBase}font-size:${fs.body + 1}px;margin:${sp.paragraph}px 0 ${sp.list}px;`,
    h5: `${headingBase}font-size:${fs.body}px;margin:${sp.paragraph}px 0 ${sp.list}px;`,
    h6: `${headingBase}font-size:${fs.small}px;margin:${sp.paragraph}px 0 ${sp.list}px;color:${c.muted};`,
  }
  const p = `margin:0 0 ${sp.paragraph}px;font-size:${fs.body}px;line-height:${lh.body};color:${c.text};`
  const blockquote = `margin:${sp.blockquote}px 0;padding:12px 14px;border-left:3px solid ${c.primary};background:${c.quoteBg};color:${c.muted};font-size:${fs.body}px;line-height:${lh.body};`
  const list = `margin:0 0 ${sp.paragraph}px;padding-left:24px;color:${c.text};font-size:${fs.body}px;line-height:${lh.body};`
  const listItem = `margin:0 0 ${sp.list}px;line-height:${lh.body};`
  const pre = `margin:${sp.code}px 0;padding:12px 14px;background:${c.codeBg};border-radius:6px;overflow-x:auto;font-size:${fs.code}px;line-height:${lh.code};color:${c.text};`
  const code = `font-family:Menlo,Consolas,'Courier New',monospace;font-size:${fs.code}px;color:${c.text};`
  const codeInline = `padding:2px 4px;background:${c.codeBg};border-radius:3px;font-family:Menlo,Consolas,'Courier New',monospace;font-size:${fs.code}px;color:${c.text};`
  const table = `border-collapse:collapse;width:100%;margin:${sp.paragraph}px 0;font-size:${fs.small}px;line-height:1.5;`
  const th = `border:1px solid ${c.border};padding:8px 10px;background:${c.quoteBg};color:${c.heading};font-weight:bold;text-align:left;`
  const td = `border:1px solid ${c.border};padding:8px 10px;color:${c.text};text-align:left;vertical-align:top;`
  return {
    root,
    heading,
    p,
    blockquote,
    list,
    listItem,
    pre,
    code,
    codeInline,
    table,
    th,
    td,
    img: `display:block;max-width:${tokens.imageWidth}%;height:auto;margin:${sp.image}px 0;border-radius:${tokens.imageRadius}px;`,
    hr: `border:0;border-top:1px solid ${c.border};margin:${sp.section}px 0;`,
    link: `color:${c.link};text-decoration:underline;word-break:break-all;`,
    strong: `font-weight:bold;color:${c.heading};`,
    em: `font-style:italic;`,
    del: `text-decoration:line-through;color:${c.muted};`,
    sup: `font-size:${fs.small}px;line-height:0;vertical-align:super;`,
    footnoteRef: `color:${c.link};text-decoration:none;`,
    footnoteSection: `margin-top:${sp.section}px;padding-top:${sp.blockquote}px;border-top:1px solid ${c.border};`,
    footnoteTitle: `font-size:${fs.body}px;font-weight:bold;color:${c.heading};margin:0 0 ${sp.list}px;`,
    footnoteList: `margin:0;padding-left:22px;color:${c.muted};font-size:${fs.small}px;line-height:1.6;`,
    footnoteItem: `margin:0 0 ${sp.list}px;`,
    footnoteBack: `color:${c.link};text-decoration:none;`,
    blocked: `margin:${sp.paragraph}px 0;padding:10px 12px;border:1px dashed ${c.border};border-radius:6px;color:${c.muted};font-size:${fs.small}px;line-height:1.6;`,
    tableWrap: `overflow-x:auto;margin:${sp.paragraph}px 0;`,
  }
}

function countStats(html, footnotes = 0) {
  const count = (re) => (html.match(re) ?? []).length
  return {
    headings: count(/<h[1-6]\b/gi),
    sections: count(/<section\b/gi),
    links: count(/<a\b/gi),
    images: count(/<img\b/gi),
    paragraphs: count(/<p\b/gi),
    footnotes,
  }
}

function stripLeadingFrontmatter(value) {
  const text = String(value ?? '').replace(/\r\n?/g, '\n')
  const match = /^---\n[\s\S]*?\n---(?:\n|$)/.exec(text)
  return match ? text.slice(match[0].length) : text
}

export function renderWechatArticle(markdown, options = {}) {
  const tokenKeys = ['schema_version', 'schemaVersion', 'themeId', 'colors', 'fontFamily', 'fontSize', 'lineHeight', 'spacing', 'imageWidth', 'imageRadius']
  const optionsLookLikeTokens = options && typeof options === 'object' && !Array.isArray(options) && !Object.hasOwn(options, 'tokens') && tokenKeys.some((key) => Object.hasOwn(options, key))
  const validationInput = options?.tokens !== undefined ? options.tokens : (optionsLookLikeTokens ? options : (options?.themeId !== undefined ? { themeId: options.themeId } : {}))
  const resolved = validateTokens(validationInput, { themeId: options.themeId })
  const tokens = resolved.tokens
  const styles = buildStyles(tokens)
  const source = typeof markdown === 'string' ? stripLeadingFrontmatter(markdown) : ''
  const cleaned = stripDangerousHtml(source).replace(/\]\(\s*(?:javascript|vbscript|data:text|file):[^\n]*\)/gi, ']')
  const prepared = preprocessFootnotes(cleaned)
  if (!prepared.markdown.trim()) {
    return {
      html: '',
      themeId: resolved.themeId,
      tokens,
      warnings: resolved.warnings,
      tokenWarnings: resolved.warnings,
      blocked: false,
      unsupported: [],
      stats: { headings: 0, sections: 0, links: 0, images: 0, paragraphs: 0, footnotes: 0 },
    }
  }
  const unsupported = []
  const md = new MarkdownIt({ html: false, linkify: false, breaks: false, typographer: false, xhtmlOut: false })
  md.validateLink = (url) => isSafeUrl(url)
  const defaultRender = md.renderer.rules.text ?? ((tokensArr, idx) => escapeHtml(tokensArr[idx].content))
  md.renderer.rules.text = (tokensArr, idx) => {
    let out = defaultRender(tokensArr, idx)
    out = out.replace(/PCWFOOTNOTEREF(\d+)END/g, (full, number) => {
      const id = prepared.order[Number(number) - 1]
      const safeId = encodeURIComponent(id ?? '')
      return `<sup style="${escapeAttr(styles.sup)}"><a href="#fn-${safeId}" id="fnref-${safeId}" style="${escapeAttr(styles.footnoteRef)}">[${number}]</a></sup>`
    })
    return out
  }
  const wrapBlocked = () => `<section data-pcw-render-blocked="chart" style="${escapeAttr(styles.blocked)}">图表围栏已阻断，请在源 Markdown 中移除或改为图片。</section>`
  const blockedLanguage = (lang) => lang === 'mermaid' || lang === 'echarts'
  md.renderer.rules.fence = (tokensArr, idx) => {
    const token = tokensArr[idx]
    const info = String(token.info ?? '').trim()
    const language = info.split(/\s+/)[0].toLowerCase()
    if (blockedLanguage(language)) {
      unsupported.push({ language, line: token.map ? token.map[0] + 1 : null })
      return wrapBlocked()
    }
    const content = token.content ?? ''
    return `<pre style="${escapeAttr(styles.pre)}"><code style="${escapeAttr(styles.code)}">${escapeHtml(content)}</code></pre>\n`
  }
  md.renderer.rules.code_block = (tokensArr, idx) => `<pre style="${escapeAttr(styles.pre)}"><code style="${escapeAttr(styles.code)}">${escapeHtml(tokensArr[idx].content ?? '')}</code></pre>\n`
  md.renderer.rules.code_inline = (tokensArr, idx) => `<code style="${escapeAttr(styles.codeInline)}">${escapeHtml(tokensArr[idx].content ?? '')}</code>`
  // headings
  for (const tag of ['h1', 'h2', 'h3', 'h4', 'h5', 'h6']) {
    md.renderer.rules[`${tag}_open`] = () => `<${tag} style="${escapeAttr(styles.heading[tag])}">`
  }
  md.renderer.rules.paragraph_open = () => `<p style="${escapeAttr(styles.p)}">`
  md.renderer.rules.paragraph_close = () => '</p>\n'
  md.renderer.rules.blockquote_open = () => `<blockquote style="${escapeAttr(styles.blockquote)}">`
  md.renderer.rules.blockquote_close = () => '</blockquote>\n'
  md.renderer.rules.bullet_list_open = () => `<ul style="${escapeAttr(styles.list)}">`
  md.renderer.rules.ordered_list_open = () => `<ol style="${escapeAttr(styles.list)}">`
  md.renderer.rules.list_item_open = () => `<li style="${escapeAttr(styles.listItem)}">`
  md.renderer.rules.table_open = () => `<table style="${escapeAttr(styles.table)}">`
  md.renderer.rules.thead_open = () => '<thead>'
  md.renderer.rules.tbody_open = () => '<tbody>'
  md.renderer.rules.tr_open = () => '<tr>'
  md.renderer.rules.th_open = () => `<th style="${escapeAttr(styles.th)}">`
  md.renderer.rules.td_open = () => `<td style="${escapeAttr(styles.td)}">`
  md.renderer.rules.hr = () => `<hr style="${escapeAttr(styles.hr)}">\n`
  md.renderer.rules.strong_open = () => `<strong style="${escapeAttr(styles.strong)}">`
  md.renderer.rules.em_open = () => `<em style="${escapeAttr(styles.em)}">`
  md.renderer.rules.s_open = () => `<del style="${escapeAttr(styles.del)}">`
  md.renderer.rules.link_open = (tokensArr, idx) => {
    const token = tokensArr[idx]
    const href = token.attrGet('href') ?? ''
    if (!isSafeUrl(href)) return '<span style="color:inherit;text-decoration:none;">'
    const title = token.attrGet('title')
    return `<a href="${escapeAttr(href)}"${title ? ` title="${escapeAttr(title)}"` : ''} style="${escapeAttr(styles.link)}">`
  }
  md.renderer.rules.link_close = () => '</a>'
  md.renderer.rules.image = (tokensArr, idx) => {
    const token = tokensArr[idx]
    const src = token.attrGet('src') ?? ''
    const alt = token.content ?? ''
    if (!isSafeUrl(src, { image: true })) return `<span style="color:${escapeAttr(tokens.colors.muted)};">${escapeHtml(alt || '图片')}</span>`
    const title = token.attrGet('title')
    return `<img src="${escapeAttr(src)}" alt="${escapeAttr(alt)}"${title ? ` title="${escapeAttr(title)}"` : ''} style="${escapeAttr(styles.img)}">`
  }
  md.renderer.rules.br = () => '<br>'
  const inlineHtml = md.render(prepared.markdown)
  let bodyHtml = inlineHtml
  // footnote definitions are rendered inline with the same inline styles
  if (prepared.order.length > 0) {
    const items = prepared.order.map((id, index) => {
      const note = prepared.definitions.get(id) ?? ''
      const noteHtml = unwrapParagraphsInFootnote(md.renderInline(stripDangerousHtmlFromInline(note)))
      const safeId = encodeURIComponent(id)
      return `<li id="fn-${safeId}" style="${escapeAttr(styles.footnoteItem)}">${noteHtml} <a href="#fnref-${safeId}" style="${escapeAttr(styles.footnoteBack)}">↩</a></li>`
    }).join('')
    bodyHtml += `<section data-pcw-footnotes="1" style="${escapeAttr(styles.footnoteSection)}"><h4 style="${escapeAttr(styles.footnoteTitle)}">脚注</h4><ol style="${escapeAttr(styles.footnoteList)}">${items}</ol></section>\n`
  }
  const html = `<section data-pcw-root="1" style="${escapeAttr(styles.root)}">${bodyHtml}</section>`
  return {
    html,
    themeId: resolved.themeId,
    tokens,
    warnings: resolved.warnings,
    tokenWarnings: resolved.warnings,
    blocked: unsupported.length > 0,
    unsupported,
    stats: countStats(html, prepared.order.length),
  }
}

export function renderMarkdown(markdown, options = {}) {
  return renderWechatArticle(markdown, options).html
}

export const render = renderWechatArticle
