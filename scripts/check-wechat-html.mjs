#!/usr/bin/env node
// T8 HTML gate CLI: node scripts/check-wechat-html.mjs <file.html> [--source <article.md>] [--source-counts '<json>']
// Exit codes: 0 pass, 1 gate violations, 2 usage/read error.
import fs from 'node:fs'
import { checkHtml } from '../src/host/wechat/gate.js'
import { renderWechatArticle } from '../src/host/wechat/renderer.js'

function failUsage(message) {
  console.error(`check-wechat-html: ${message}`)
  console.error('usage: node scripts/check-wechat-html.mjs <file.html> [--source <article.md>] [--source-counts <json>]')
  process.exit(2)
}

const args = process.argv.slice(2)
let file = null
let sourceFile = null
let sourceCounts = null
let sourceHtmlFile = null
for (let i = 0; i < args.length; i += 1) {
  const arg = args[i]
  if (arg === '--source') {
    sourceFile = args[++i]
    if (!sourceFile) failUsage('--source requires a markdown file path')
  } else if (arg === '--source-counts') {
    const raw = args[++i]
    if (!raw) failUsage('--source-counts requires a JSON string')
    try { sourceCounts = JSON.parse(raw) } catch { failUsage('--source-counts is not valid JSON') }
  } else if (arg === '--source-html') {
    sourceHtmlFile = args[++i]
    if (!sourceHtmlFile) failUsage('--source-html requires an HTML file path')
  } else if (arg.startsWith('--')) {
    failUsage(`unknown option ${arg}`)
  } else if (file === null) {
    file = arg
  } else {
    failUsage(`unexpected argument ${arg}`)
  }
}
if (!file) failUsage('missing <file.html>')

let buffer
try {
  buffer = fs.readFileSync(file)
} catch (error) {
  console.error(`check-wechat-html: ${error?.message ?? error}`)
  process.exit(2)
}
let html
let utf8Failed = false
try {
  html = new TextDecoder('utf-8', { fatal: true }).decode(buffer)
} catch {
  utf8Failed = true
  html = buffer.toString('utf8')
}
let options = {}
if (sourceFile) {
  try {
    const markdown = fs.readFileSync(sourceFile, 'utf8')
    const rendered = renderWechatArticle(markdown)
    options = { ...options, sourceCounts: rendered.stats }
  } catch (error) {
    console.error(`check-wechat-html: ${error?.message ?? error}`)
    process.exit(2)
  }
} else if (sourceHtmlFile) {
  try {
    options = { ...options, sourceHtml: fs.readFileSync(sourceHtmlFile, 'utf8') }
  } catch (error) {
    console.error(`check-wechat-html: ${error?.message ?? error}`)
    process.exit(2)
  }
} else if (sourceCounts) {
  options = { ...options, sourceCounts }
}
const result = checkHtml(html, options)
if (utf8Failed && !result.violations.some((v) => v.id === 'invalid_utf8')) {
  result.violations.unshift({ id: 'invalid_utf8', message: '文件不是有效 UTF-8 字节序列' })
  result.ok = false
}
const output = {
  ok: result.ok,
  file,
  violations: result.violations,
  counts: result.counts,
  ...(result.sourceCounts ? { sourceCounts: result.sourceCounts } : {}),
  rulesChecked: result.rulesChecked,
}
console.log(JSON.stringify(output, null, 2))
if (!result.ok) process.exitCode = 1
