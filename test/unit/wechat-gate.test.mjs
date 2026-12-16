import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { checkHtml, countHtmlContent } from '../../src/host/wechat/gate.js'
import { renderWechatArticle } from '../../src/host/wechat/renderer.js'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
const FIXTURES = path.join(ROOT, 'test', 'fixtures', 'wechat')
const CLI = path.join(ROOT, 'scripts', 'check-wechat-html.mjs')
const readFixture = (name) => fs.readFileSync(path.join(FIXTURES, name), 'utf8')

test('T8 gate: positive fixture passes (with source counts); every bad fixture triggers its rule', () => {
  const positiveHtml = readFixture('article-positive.html')
  const sourceCounts = countHtmlContent(positiveHtml)
  const positive = checkHtml(positiveHtml, { sourceCounts })
  assert.equal(positive.ok, true, JSON.stringify(positive.violations))
  assert.equal(positive.violations.length, 0)
  assert.ok(positive.counts.headings >= 4 && positive.counts.links >= 1 && positive.counts.images === 1)

  const cases = [
    ['bad-div.html', 'forbidden_tag_div'],
    ['bad-style-tag.html', 'forbidden_tag_style'],
    ['bad-style-attr.html', 'forbidden_style_attr'],
    ['bad-script.html', 'forbidden_tag_script'],
    ['bad-event-attr.html', 'forbidden_event_attr'],
    ['bad-iframe.html', 'forbidden_tag_iframe'],
    ['bad-form.html', 'forbidden_tag_form'],
    ['bad-external-stylesheet.html', 'external_stylesheet'],
    ['bad-fixed-dimension.html', 'fixed_px_dimension'],
    ['bad-root-centered.html', 'root_centered_margin'],
    ['bad-residual-fence.html', 'residual_fence'],
    ['bad-empty.html', 'empty_output'],
    ['bad-internal.html', 'internal_content'],
    ['bad-duplicate-style.html', 'duplicate_style_attr'],
    ['bad-style-injection.html', 'forbidden_style_attr'],
  ]
  for (const [file, ruleId] of cases) {
    const result = checkHtml(readFixture(file))
    assert.equal(result.ok, false, `${file} should fail`)
    assert.ok(result.violations.some((v) => v.id === ruleId), `${file} expected ${ruleId}, got ${result.violations.map((v) => v.id).join(',')}`)
  }
  const reduced = checkHtml(readFixture('bad-counts.html'), { sourceCounts })
  assert.equal(reduced.ok, false)
  assert.ok(reduced.violations.some((v) => v.id === 'content_count_reduced'))
  assert.ok(reduced.violations.some((v) => v.id === 'content_count_reduced' && ['headings', 'links', 'images'].includes(v.detail.kind)))
  // negative source markdown / source html options
  const md = '# 标题\n\n[链接](https://example.com)\n\n![图](https://example.com/a.png)\n'
  const rendered = renderWechatArticle(md)
  assert.equal(checkHtml(rendered.html, { sourceMarkdown: md }).ok, true)
  assert.equal(checkHtml(rendered.html.replace(/<h1\b[^>]*>[\s\S]*?<\/h1>/, ''), { sourceMarkdown: md }).ok, false)
})

test('T8 gate: UTF-8 risk detection, styles safe/unsafe, fixed px only on flow elements, root centered only on root, non-UTF-8 CLI exit 1', () => {
  assert.ok(checkHtml('<section><p>abc\uFFFD</p></section>').violations.some((v) => v.id === 'invalid_utf8'))
  assert.ok(checkHtml('<section><p>abc\u0000</p></section>').violations.some((v) => v.id === 'invalid_utf8'))
  assert.ok(checkHtml('<section><p>abc\uD800</p></section>').violations.some((v) => v.id === 'invalid_utf8'))
  // safe inline style passes; img max-width percentage/px is not a flow element
  assert.equal(checkHtml('<section style="font-size:16px;"><p style="font-size:16px;line-height:1.75;">正文</p><img src="https://e.com/a.png" alt="图" style="max-width:100%;height:auto;"></section>').ok, true)
  // fixed px on flow elements caught
  for (const tag of ['p', 'h1', 'blockquote', 'ul', 'li', 'section']) {
    assert.ok(checkHtml(`<section><${tag} style="width:500px">正文</${tag}></section>`).violations.some((v) => v.id === 'fixed_px_dimension'), tag)
  }
  assert.ok(checkHtml('<section><p style="height:100px">正文</p></section>').violations.some((v) => v.id === 'fixed_px_dimension'))
  // centered root margin detected, nested not treated as root
  assert.ok(checkHtml('<section style="margin: 12px auto;">正文</section>').violations.some((v) => v.id === 'root_centered_margin'))
  assert.ok(checkHtml('<section style="margin-left:auto;">正文</section>').violations.some((v) => v.id === 'root_centered_margin'))
  assert.equal(checkHtml('<section style="margin:0 auto;"><p style="margin:0;">正文</p></section>').violations.some((v) => v.id === 'fixed_px_dimension'), false)
  // dangerous URL schemes
  assert.ok(checkHtml('<section><a href="javascript:alert(1)">x</a></section>').violations.some((v) => v.id === 'unsafe_url'))
  assert.ok(checkHtml('<section><p style="@import url(https://e.com/a.css)">正文</p></section>').violations.some((v) => ['forbidden_style_attr', 'external_stylesheet'].includes(v.id)))
  // duplicate style attrs always flagged; every style attr (not only first) validated
  const dup = checkHtml('<section style="color:red" style="background:url(javascript:alert(1))">正文</section>')
  assert.equal(dup.ok, false)
  assert.ok(dup.violations.some((v) => v.id === 'duplicate_style_attr'))
  assert.ok(dup.violations.some((v) => v.id === 'forbidden_style_attr'))
  assert.ok(checkHtml(readFixture('bad-duplicate-style.html')).violations.some((v) => v.id === 'duplicate_style_attr'))
  // malicious fontFamily rendered/hand-written result: raw quote injection in single-quoted style, encoded quote, duplicate style + url(javascript)
  const rawQuote = checkHtml('<section style=\'font-family:x" onmouseover="alert(1)\'>正文</section>')
  assert.equal(rawQuote.ok, false)
  assert.ok(rawQuote.violations.some((v) => v.id === 'forbidden_style_attr'))
  const encodedQuote = checkHtml('<section style="font-family:x&quot; onmouseover=&quot;alert(1)">正文</section>')
  assert.equal(encodedQuote.ok, false)
  assert.ok(encodedQuote.violations.some((v) => v.id === 'forbidden_style_attr'))
  const oldVulnRendered = '<section data-pcw-root="1" style="font-family:x" style="background:url(javascript:alert(1));font-size:16px;color:#222222;">正文</section>'
  const oldVulnGate = checkHtml(oldVulnRendered)
  assert.equal(oldVulnGate.ok, false)
  assert.ok(oldVulnGate.violations.some((v) => ['duplicate_style_attr', 'forbidden_style_attr'].includes(v.id)))
  const secondStyle = checkHtml('<section><p style="color:#222">甲</p><p style="background:url(https://evil.test/x.png)">乙</p></section>')
  assert.ok(secondStyle.violations.some((v) => v.id === 'forbidden_style_attr'))
  assert.equal(checkHtml('<section style="color:#222222;font-size:16px;"><p style="line-height:1.75;">正文</p></section>').ok, true)
  // CLI exit codes: 0 positive, 1 bad, 2 usage/missing; non-UTF8 bytes -> exit 1 invalid_utf8
  const okRun = spawnSync(process.execPath, [CLI, path.join(FIXTURES, 'article-positive.html')], { encoding: 'utf8' })
  assert.equal(okRun.status, 0)
  assert.equal(JSON.parse(okRun.stdout).ok, true)
  const badRun = spawnSync(process.execPath, [CLI, path.join(FIXTURES, 'bad-div.html')], { encoding: 'utf8' })
  assert.equal(badRun.status, 1)
  const badJson = JSON.parse(badRun.stdout)
  assert.equal(badJson.ok, false)
  assert.ok(badJson.violations.some((v) => v.id === 'forbidden_tag_div'))
  const sourceRun = spawnSync(process.execPath, [CLI, path.join(FIXTURES, 'bad-counts.html'), '--source', path.join(FIXTURES, 'article-positive.md')], { encoding: 'utf8' })
  assert.equal(sourceRun.status, 1)
  assert.ok(JSON.parse(sourceRun.stdout).violations.some((v) => v.id === 'content_count_reduced'))
  const usageRun = spawnSync(process.execPath, [CLI], { encoding: 'utf8' })
  assert.equal(usageRun.status, 2)
  const missingRun = spawnSync(process.execPath, [CLI, path.join(FIXTURES, 'does-not-exist.html')], { encoding: 'utf8' })
  assert.equal(missingRun.status, 2)
  const tmpDir = fs.mkdtempSync(path.join('/tmp', 'pcw-t8-gate-'))
  try {
    const badUtf8 = path.join(tmpDir, 'bad-utf8.html')
    fs.writeFileSync(badUtf8, Buffer.from([0x3c, 0x70, 0x3e, 0xff, 0xfe, 0x3c, 0x2f, 0x70, 0x3e]))
    const utf8Run = spawnSync(process.execPath, [CLI, badUtf8], { encoding: 'utf8' })
    assert.equal(utf8Run.status, 1)
    assert.ok(JSON.parse(utf8Run.stdout).violations.some((v) => v.id === 'invalid_utf8'))
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true })
  }
})

test('T8 gate BUG-20261217-06: prose Mermaid/ECharts/审稿意见/SEO 报告 and escaped code-block fence sample pass; real residual fence/internal markers still fail', () => {
  // Positive 1: ordinary prose words Mermaid/ECharts (not a fence) must pass
  const proseCharts = renderWechatArticle('# 工具选型\n\nMermaid 适合画流程图，ECharts 适合交互图表。')
  const gateCharts = checkHtml(proseCharts.html, { sourceCounts: proseCharts.stats })
  assert.equal(gateCharts.ok, true, JSON.stringify(gateCharts.violations))
  assert.equal(gateCharts.violations.some((v) => v.id === 'residual_fence'), false)
  assert.equal(checkHtml('<section><p>Mermaid 和 ECharts 只是普通正文。</p></section>').ok, true)

  // Positive 2: ordinary prose 审稿意见/审稿记录/内部审稿/SEO 报告 must pass
  const proseInternal = renderWechatArticle('# 流程\n\n审稿意见、审稿记录、内部审稿和 SEO 报告都只是普通正文说明。')
  const gateInternal = checkHtml(proseInternal.html, { sourceCounts: proseInternal.stats })
  assert.equal(gateInternal.ok, true, JSON.stringify(gateInternal.violations))
  assert.equal(gateInternal.violations.some((v) => v.id === 'internal_content'), false)
  assert.equal(checkHtml('<section><p>审稿意见和 SEO 报告只是正常内容。</p></section>').ok, true)

  // Positive 3: Markdown code block showing a ```mermaid fence sample (escaped inside pre/code) must pass
  const codeSampleMd = '# 代码样例\n\n~~~text\n```mermaid\ngraph TD\nA-->B\n```\n~~~\n'
  const codeSample = renderWechatArticle(codeSampleMd)
  assert.equal(/<pre\b[^>]*>[\s\S]*?```mermaid[\s\S]*?<\/pre>/i.test(codeSample.html), true, 'code sample fence is escaped inside pre')
  const gateCode = checkHtml(codeSample.html, { sourceCounts: codeSample.stats })
  assert.equal(gateCode.ok, true, JSON.stringify(gateCode.violations))
  assert.equal(gateCode.violations.some((v) => v.id === 'residual_fence'), false)

  // Negative: real residual fences outside pre/code (raw ``` / ~~~ and language markers) still fail
  assert.ok(checkHtml('<section><p>```mermaid</p><p>graph TD</p></section>').violations.some((v) => v.id === 'residual_fence'))
  assert.ok(checkHtml('<section><p>~~~echarts</p></section>').violations.some((v) => v.id === 'residual_fence'))
  assert.ok(checkHtml('<section><p>```js</p></section>').violations.some((v) => v.id === 'residual_fence'))
  assert.ok(checkHtml('<section data-language="mermaid"><p>正文</p></section>').violations.some((v) => v.id === 'residual_fence'))
  const residualFixture = checkHtml(readFixture('bad-residual-fence.html'))
  assert.equal(residualFixture.ok, false)
  assert.ok(residualFixture.violations.some((v) => v.id === 'residual_fence'))
  // literal triple backticks outside pre/code in an otherwise valid positive fixture must fail
  const positiveHtml = readFixture('article-positive.html')
  assert.ok(checkHtml(positiveHtml.replace('<h1', '<p>```mermaid</p><h1')).violations.some((v) => v.id === 'residual_fence'))

  // Negative: explicit internal markers (HTML comments / data-pcw-internal) still fail
  assert.ok(checkHtml('<section><!-- internal report --><p>正文</p></section>').violations.some((v) => v.id === 'internal_content'))
  assert.ok(checkHtml('<section data-pcw-internal="1"><p>正文</p></section>').violations.some((v) => v.id === 'internal_content'))
  assert.ok(checkHtml('<section data-internal="true"><p>正文</p></section>').violations.some((v) => v.id === 'internal_content'))
  const internalFixture = checkHtml(readFixture('bad-internal.html'))
  assert.equal(internalFixture.ok, false)
  assert.ok(internalFixture.violations.some((v) => v.id === 'internal_content'))
})
