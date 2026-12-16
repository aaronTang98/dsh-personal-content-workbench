// Minimal HTML gate CLI (extended with full T8 rules later); exit 0 pass / 1 violation.
import fs from 'node:fs'

const file = process.argv[2]
if (!file) {
  console.error('usage: node scripts/check-wechat-html.mjs <file.html>')
  process.exit(2)
}
let html
try {
  html = fs.readFileSync(file, 'utf8')
} catch (error) {
  console.error(`check-wechat-html: ${error?.message ?? error}`)
  process.exit(2)
}
const rules = [
  ['forbidden_tag_script', /<script\b/i],
  ['forbidden_tag_style', /<style\b/i],
  ['forbidden_tag_iframe', /<iframe\b/i],
  ['forbidden_tag_form', /<form\b/i],
  ['forbidden_tag_div', /<div\b/i],
  ['forbidden_style_attr', /\sstyle\s*=/i],
  ['forbidden_event_attr', /\son[a-z]+\s*=/i],
]
const violations = []
for (const [id, pattern] of rules) if (pattern.test(html)) violations.push(id)
console.log(JSON.stringify({ ok: violations.length === 0, file, violations }, null, 2))
if (violations.length > 0) process.exitCode = 1
