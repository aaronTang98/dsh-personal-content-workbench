import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { renderWechatArticle, renderMarkdown } from '../../src/host/wechat/renderer.js'
import { validateTokens } from '../../src/host/wechat/design-tokens.js'
import { checkHtml } from '../../src/host/wechat/gate.js'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
const POSITIVE_MD = fs.readFileSync(path.join(ROOT, 'test', 'fixtures', 'wechat', 'article-positive.md'), 'utf8')

test('T8 renderer: covers headings/quote/lists/code/table/image/hr/emphasis/link/footnote with inline styles, no class, deterministic', () => {
  const first = renderWechatArticle(POSITIVE_MD)
  const second = renderWechatArticle(POSITIVE_MD)
  assert.equal(first.html, second.html, 'same input + same tokens must be byte-identical')
  assert.equal(first.blocked, false)
  assert.deepEqual(first.unsupported, [])
  assert.equal(first.stats.headings >= 4, true)
  assert.equal(first.stats.images, 1)
  assert.equal(first.stats.footnotes, 1)
  assert.equal(/<h1\b/i.test(first.html), true)
  assert.equal(/<h2\b/i.test(first.html), true)
  assert.equal(/<h3\b/i.test(first.html), true)
  assert.equal(/<blockquote\b/i.test(first.html), true)
  assert.equal(/<ul\b/i.test(first.html), true)
  assert.equal(/<ol\b/i.test(first.html), true)
  assert.equal(/<li\b/i.test(first.html), true)
  assert.equal(/<pre\b/i.test(first.html), true)
  assert.equal(/<code\b/i.test(first.html), true)
  assert.equal(/<table\b/i.test(first.html), true)
  assert.equal(/<thead\b/i.test(first.html), true)
  assert.equal(/<tbody\b/i.test(first.html), true)
  assert.equal(/<th\b/i.test(first.html), true)
  assert.equal(/<td\b/i.test(first.html), true)
  assert.equal(/<img\b/i.test(first.html), true)
  assert.equal(/<hr\b/i.test(first.html), true)
  assert.equal(/<strong\b/i.test(first.html), true)
  assert.equal(/<em\b/i.test(first.html), true)
  assert.equal(/<a\b[^>]*href="https:\/\/example\.com\/read"/i.test(first.html), true)
  assert.equal(/<section\b[^>]*data-pcw-footnotes="1"/i.test(first.html), true)
  assert.equal(/fn-note/.test(first.html), true)
  assert.equal(/PCWFOOTNOTEREF/.test(first.html), false)
  assert.equal(/\sclass\s*=/.test(first.html), false, 'no class dependency')
  assert.equal(/\sstyle\s*=/.test(first.html), true, 'visible styles must be inline')
  assert.equal(first.html.includes('font-size:16px'), true)
  assert.equal(first.html.includes('max-width:100%'), true)
  assert.equal(first.html.includes('#07C160'), true)
  assert.equal(renderMarkdown(POSITIVE_MD), first.html)
  const gate = checkHtml(first.html, { sourceCounts: first.stats })
  assert.equal(gate.ok, true, JSON.stringify(gate.violations))
  for (const bad of ['<div', '<style', '<script', '<iframe', '<form', 'onclick=', 'onerror=', 'javascript:']) {
    assert.equal(first.html.includes(bad), false, `renderer must not output ${bad}`)
  }
})

test('T8 renderer: dangerous raw HTML/attrs/URLs cleaned; raw HTML inside code fence stays escaped; invalid tokens still render safely with warnings', () => {
  const dangerous = [
    '# 危险输入',
    '',
    '<div onclick="alert(1)">原文 div</div>',
    '<script>alert("xss")</script>',
    '<img src=x onerror="alert(1)">',
    '<iframe src="https://evil.test"></iframe>',
    '<style>p{display:none}</style>',
    '[危险链接](javascript:alert(1))',
    '![危险图](javascript:alert(2))',
    '',
    '```html',
    '<div>code sample</div>',
    '```',
  ].join('\n')
  const result = renderWechatArticle(dangerous)
  assert.equal(/\sclass\s*=/.test(result.html), false)
  for (const bad of ['<script', '<div', '<iframe', '<style', 'onerror=', 'onclick=', 'javascript:']) {
    assert.equal(result.html.includes(bad), false, `must sanitize ${bad}`)
  }
  assert.equal(result.html.includes('&lt;div&gt;code sample&lt;/div&gt;'), true, 'code fence content is escaped text')
  const invalidTokens = renderWechatArticle('# 标题\n\n## 二级\n\n> 引用\n\n正文', { tokens: { schema_version: 1, colors: { primary: 'bad' }, fontSize: { body: 10 }, imageWidth: 500 } })
  assert.ok(invalidTokens.warnings.length >= 3)
  assert.equal(invalidTokens.html.includes('#07C160'), true)
  assert.equal(invalidTokens.html.includes('font-size:16px'), true)
  assert.equal(validateTokens(invalidTokens.tokens).ok, true)
})

test('T8 renderer: Mermaid/ECharts fences are marked blocked/unsupported, omitted as fences, and HTML gate still passes on placeholder', () => {
  const md = '# 图表\n\n```mermaid\ngraph TD\nA-->B\n```\n\n正文\n\n```echarts\n{"series":[]}\n```\n'
  const result = renderWechatArticle(md)
  assert.equal(result.blocked, true)
  assert.deepEqual(result.unsupported.map((item) => item.language), ['mermaid', 'echarts'])
  assert.equal(result.html.includes('data-pcw-render-blocked="chart"'), true)
  assert.equal(/mermaid|echarts/i.test(result.html), false)
  assert.equal(result.html.includes('```'), false)
  assert.equal(checkHtml(result.html, { sourceCounts: result.stats }).ok, true)
})

test('T8 renderer security: malicious fontFamily falls back with warnings; rendered HTML has no on*/duplicate style/url(javascript); style interpolation escaped; fixture parity', () => {
  const variants = [
    'x" style="background:url(javascript:alert(1))',
    'x" onmouseover="alert(1)',
    'Arial\\\nfoo',
    'Arial;color:red',
    'Arial(url)',
    'x`y',
  ]
  for (const fontFamily of variants) {
    const tokens = { schema_version: 1, fontFamily }
    const validation = validateTokens(tokens)
    assert.equal(validation.ok, false)
    assert.ok(validation.warnings.some((w) => w.id === 'tokens.font_family.invalid'))
    assert.equal(validation.tokens.fontFamily, validateTokens({}).tokens.fontFamily)
    const r = renderWechatArticle('# Hi\n\nbody', { tokens })
    assert.ok(r.warnings.some((w) => w.id === 'tokens.font_family.invalid'))
    assert.equal(/onmouseover=|onerror=|javascript:|url\(/i.test(r.html), false, fontFamily)
    assert.equal(r.html.includes('style="x"'), false)
    assert.equal(/<[^>]*\sstyle="[^"]*"[^>]*\sstyle=/.test(r.html), false, 'no element may carry duplicate style attributes')
    assert.equal(checkHtml(r.html, { sourceCounts: r.stats }).ok, true)
    assert.equal(r.html, renderWechatArticle('# Hi\n\nbody').html, 'invalid tokens must fall back to deterministic default output')
  }
  // defense-in-depth: every dynamic style attribute in renderer source is passed through escapeAttr
  const rendererSource = fs.readFileSync(path.join(ROOT, 'src', 'host', 'wechat', 'renderer.js'), 'utf8')
  assert.equal(/style="\$\{styles\./.test(rendererSource), false, 'dynamic styles must be escaped')
  assert.ok(rendererSource.includes('escapeAttr(styles.root)'))
  assert.ok(rendererSource.includes('escapeAttr(styles.heading[tag])'))
  // default fixture remains byte-identical to renderer output
  const fixtureHtml = fs.readFileSync(path.join(ROOT, 'test', 'fixtures', 'wechat', 'article-positive.html'), 'utf8')
  assert.equal(renderWechatArticle(POSITIVE_MD).html + '\n', fixtureHtml)
})

test('T8 renderer OBS-08: quoted alt/title/link title values are dynamically HTML-attribute-escaped (no attribute escape/unclosed attrs)', () => {
  const md = '# 引号\n\n![图 "带引号"](https://e.com/a.png "图片标题 \\"引号\\"")\n\n![图 " onerror=alert](https://e.com/b.png "标题 \\"x\\" <b>")\n\n[链接](https://e.com/x "链接标题 \\"引号\\"")\n'
  const r = renderWechatArticle(md)
  assert.ok(r.html.includes('alt="图 &quot;带引号&quot;"'), 'alt double quotes escaped as &quot;')
  assert.ok(r.html.includes('title="图片标题 &quot;引号&quot;"'), 'image title escaped')
  assert.ok(r.html.includes('title="链接标题 &quot;引号&quot;"'), 'link title escaped')
  assert.equal(r.html.includes('alt="图 "'), false, 'no raw quote closing alt attribute')
  assert.equal(r.html.includes('title="图片标题 "'), false, 'no raw quote closing title attribute')
  assert.equal(/alt="[^"]*"\s+onerror=/i.test(r.html), false, 'escaped alt must not create new onerror attribute')
  assert.equal(r.html.includes('onerror="alert'), false)
  for (const tag of r.html.match(/<[^>]+>/g) ?? []) {
    assert.equal((tag.match(/"/g) ?? []).length % 2, 0, `unbalanced attribute quotes in ${tag}`)
  }
  assert.equal(checkHtml(r.html, { sourceCounts: r.stats }).ok, true)
})
