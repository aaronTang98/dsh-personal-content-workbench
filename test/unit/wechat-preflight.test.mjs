import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { preflightWechat, buildGateStatus, WECHAT_CHECK_IDS } from '../../src/host/wechat/preflight.js'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
const POSITIVE_MD = fs.readFileSync(path.join(ROOT, 'test', 'fixtures', 'wechat', 'article-positive.md'), 'utf8')
const baseInput = (overrides = {}) => ({
  title: '基础标题',
  markdown: '# 基础标题\n\n这是正文内容。\n\n![示意图](https://cdn.nlark.com/yuque/example.png)',
  author: '作者',
  digest: '摘要',
  cover: { ok: true, width: 900, height: 383 },
  brandName: '测试品牌',
  ...overrides,
})

test('T8 preflight: positive baseline passes all gates with info/warn checks and full check ids coverage; pure deterministic', () => {
  const input = baseInput({ markdown: POSITIVE_MD, assets: { images: [{ url: 'https://cdn.nlark.com/yuque/example-flow.png', ok: true, sizeBytes: 1200 }] }, externalLinks: [] })
  const first = preflightWechat(input)
  const second = preflightWechat(input)
  assert.deepEqual(first, second, 'pure deterministic output')
  assert.equal(first.gateStatus.export, true)
  assert.equal(first.gateStatus.manual, true)
  assert.equal(first.gateStatus.draft_push, true)
  const ids = first.checks.map((c) => c.id)
  assert.ok(ids.includes('wechat.draft.capability'))
  assert.equal(first.checks.find((c) => c.id === 'wechat.draft.capability').severity, 'info')
  assert.ok(ids.includes('wechat.external_links'))
  assert.ok(ids.includes('wechat.brand.missing') === false)
  for (const id of ['meta.title.empty', 'meta.body.empty', 'wechat.assets.unresolved', 'wechat.image.size', 'wechat.html.gate', 'wechat.render.unsupported', 'wechat.cover.missing']) {
    assert.ok(WECHAT_CHECK_IDS.includes(id), `coverage ${id}`)
  }
  // expected check schema
  for (const check of first.checks) {
    assert.equal(typeof check.id, 'string')
    assert.ok(['block', 'warn', 'info'].includes(check.severity))
    assert.ok(Array.isArray(check.blocks))
    assert.equal(typeof check.message, 'string')
  }
  assert.equal(first.rendered.stats.images, 1)
  assert.equal(first.themeId, 'default')
  assert.equal(first.tokenWarnings.length, 0)
  // explicit empty title/body block baseline
  const empty = preflightWechat(baseInput({ title: '   ', markdown: '' }))
  assert.deepEqual(empty.checks.filter((c) => ['meta.title.empty', 'meta.body.empty'].includes(c.id)).map((c) => [c.id, c.severity, c.blocks]), [
    ['meta.title.empty', 'block', ['export', 'manual', 'draft_push']],
    ['meta.body.empty', 'block', ['export', 'manual', 'draft_push']],
  ])
  assert.equal(empty.gateStatus.export, false)
  const noVersion = preflightWechat({ ...baseInput(), version: null })
  assert.ok(noVersion.checks.some((c) => c.id === 'meta.version.missing' && c.blocks.includes('site')))
  // zero-side-effect-ish: no network used and works with fetch disabled
  const originalFetch = globalThis.fetch
  globalThis.fetch = () => { throw new Error('preflight must not fetch') }
  try {
    assert.equal(preflightWechat(baseInput()).gateStatus.export, true)
  } finally {
    globalThis.fetch = originalFetch
  }
})

test('T8 preflight: 53-char title only blocks draft_push baseline export/manual true; boundaries 32/33, short title valid/invalid, author 16/17, digest 120/121', () => {
  const title53 = '一个人指挥一群 Agent，一个团队与一群 Agent 共事：Orca 和 Multica 差的不只是人数'
  assert.ok(Array.from(title53).length >= 50)
  const r53 = preflightWechat(baseInput({ title: title53, markdown: `# ${title53}\n\n正文`, cover: { ok: true } }))
  const titleCheck = r53.checks.find((c) => c.id === 'wechat.title.length')
  assert.ok(titleCheck)
  assert.equal(titleCheck.severity, 'block')
  assert.deepEqual(titleCheck.blocks, ['draft_push'])
  assert.equal(titleCheck.message.includes('标题超 32 字'), true)
  assert.equal(titleCheck.message.includes('不影响导出/人工粘贴'), true)
  assert.equal(titleCheck.detail.currentLength, Array.from(title53).length)
  assert.equal(titleCheck.detail.limit, 32)
  assert.equal(titleCheck.detail.suggestedShortTitle, Array.from(title53).slice(0, 32).join(''))
  assert.equal(Array.from(titleCheck.detail.suggestedShortTitle).length, 32)
  assert.equal(r53.gateStatus.export, true)
  assert.equal(r53.gateStatus.manual, true)
  assert.equal(r53.gateStatus.draft_push, false)

  const title32 = 'a'.repeat(32)
  const r32 = preflightWechat(baseInput({ title: title32, markdown: '# ok\n\n正文', cover: { ok: true } }))
  assert.equal(r32.checks.some((c) => c.id === 'wechat.title.length'), false)
  assert.equal(r32.gateStatus.draft_push, true)
  const r33 = preflightWechat(baseInput({ title: 'a'.repeat(33), markdown: '# ok\n\n正文', cover: { ok: true } }))
  assert.equal(r33.checks.find((c) => c.id === 'wechat.title.length').detail.currentLength, 33)
  assert.equal(r33.gateStatus.export, true)
  assert.equal(r33.gateStatus.draft_push, false)

  // valid saved short title (1-32 codepoints) unlocks draft_push; baseline still true
  const saved = preflightWechat(baseInput({ title: title53, channelOverrides: { wechat: { title: 'Orca 与 Multica：人数之外' } }, markdown: '# ok\n\n正文', cover: { ok: true } }))
  assert.equal(saved.checks.some((c) => c.id === 'wechat.short_title.invalid'), false)
  assert.equal(saved.checks.some((c) => c.id === 'wechat.title.length'), false)
  assert.equal(saved.gateStatus.export, true)
  assert.equal(saved.gateStatus.draft_push, true)
  // alias channelTitleOverrides
  const alias = preflightWechat(baseInput({ title: 'a'.repeat(40), channelTitleOverrides: { wechat: { title: '短标题' } }, markdown: '# ok\n\n正文', cover: { ok: true } }))
  assert.equal(alias.gateStatus.draft_push, true)
  // invalid saved short title: empty/whitespace/33 codepoints -> short_title.invalid + title.length (if original >32)
  for (const badShort of ['', '   ', 'x'.repeat(33)]) {
    const bad = preflightWechat(baseInput({ title: title53, channelOverrides: { wechat: { title: badShort } }, markdown: '# ok\n\n正文', cover: { ok: true } }))
    assert.ok(bad.checks.some((c) => c.id === 'wechat.short_title.invalid' && c.severity === 'block' && c.blocks.join() === 'draft_push'))
    assert.equal(bad.gateStatus.export, true)
    assert.equal(bad.gateStatus.manual, true)
    assert.equal(bad.gateStatus.draft_push, false)
  }
  const shortOnlyBad = preflightWechat(baseInput({ title: '短题', channelOverrides: { wechat: { title: 'x'.repeat(33) } }, markdown: '# ok\n\n正文', cover: { ok: true } }))
  assert.ok(shortOnlyBad.checks.some((c) => c.id === 'wechat.short_title.invalid'))
  assert.equal(shortOnlyBad.checks.some((c) => c.id === 'wechat.title.length'), false)
  assert.equal(shortOnlyBad.gateStatus.export, true)
  assert.equal(shortOnlyBad.gateStatus.draft_push, false)

  // author 16/17
  assert.equal(preflightWechat(baseInput({ markdown: '# ok\n\n正文', cover: { ok: true }, author: 'a'.repeat(16) })).checks.some((c) => c.id === 'wechat.author.length'), false)
  const author17 = preflightWechat(baseInput({ markdown: '# ok\n\n正文', cover: { ok: true }, author: 'a'.repeat(17) }))
  assert.equal(author17.checks.find((c) => c.id === 'wechat.author.length').severity, 'block')
  assert.equal(author17.gateStatus.export, true)
  assert.equal(author17.gateStatus.draft_push, false)
  // digest 120/121
  assert.equal(preflightWechat(baseInput({ markdown: '# ok\n\n正文', cover: { ok: true }, digest: 'a'.repeat(120) })).checks.some((c) => c.id === 'wechat.digest.length'), false)
  const digest121 = preflightWechat(baseInput({ markdown: '# ok\n\n正文', cover: { ok: true }, digest: 'a'.repeat(121) }))
  assert.equal(digest121.checks.find((c) => c.id === 'wechat.digest.length').severity, 'block')
  assert.equal(digest121.gateStatus.export, true)
  assert.equal(digest121.gateStatus.draft_push, false)
})

test('T8 preflight: content chars/bytes boundaries + baseline blockers (assets/image size/cover/html gate/unsupported render) + warnings', () => {
  const zeroCounts = { headings: 0, sections: 0, links: 0, images: 0 }
  const withHtml = (html) => preflightWechat(baseInput({ markdown: '正文', html, renderedHtml: html, sourceCounts: zeroCounts, cover: { ok: true } }))
  const chars19999 = withHtml('a'.repeat(19999))
  assert.equal(chars19999.checks.some((c) => c.id === 'wechat.content.chars'), false)
  assert.equal(chars19999.gateStatus.export, true)
  const chars20000 = withHtml('a'.repeat(20000))
  assert.equal(chars20000.checks.find((c) => c.id === 'wechat.content.chars').severity, 'block')
  assert.deepEqual(chars20000.checks.find((c) => c.id === 'wechat.content.chars').blocks, ['draft_push'])
  assert.equal(chars20000.gateStatus.export, true)
  assert.equal(chars20000.gateStatus.manual, true)
  assert.equal(chars20000.gateStatus.draft_push, false)
  const bytes1048575 = withHtml('a'.repeat(1048575))
  assert.equal(bytes1048575.checks.some((c) => c.id === 'wechat.content.bytes'), false)
  const bytes1048576 = withHtml('a'.repeat(1048576))
  const bytesCheck = bytes1048576.checks.find((c) => c.id === 'wechat.content.bytes')
  assert.ok(bytesCheck)
  assert.equal(bytesCheck.detail.limit, 1048576)
  assert.equal(bytesCheck.severity, 'block')
  assert.deepEqual(bytesCheck.blocks, ['draft_push'])
  assert.equal(bytes1048576.gateStatus.export, true)
  assert.equal(bytes1048576.gateStatus.draft_push, false)

  // baseline blockers: assets unresolved, image >1MB / unsupported, cover missing/invalid, html gate, render unsupported
  const unresolved = preflightWechat(baseInput({ markdown: '# ok\n\n![图]()', cover: { ok: true } }))
  assert.ok(unresolved.checks.some((c) => c.id === 'wechat.assets.unresolved' && c.blocks.includes('export') && c.blocks.includes('manual')))
  assert.equal(unresolved.gateStatus.export, false)
  assert.equal(unresolved.gateStatus.manual, false)
  const assetFail = preflightWechat(baseInput({ markdown: '# ok\n\n![图](https://e.com/a.png)', cover: { ok: true }, assets: { unresolved: ['https://e.com/a.png'] } }))
  assert.ok(assetFail.checks.some((c) => c.id === 'wechat.assets.unresolved'))
  assert.equal(assetFail.gateStatus.export, false)
  const tooLarge = preflightWechat(baseInput({ markdown: POSITIVE_MD, cover: { ok: true }, assets: { images: [{ url: 'https://cdn.nlark.com/yuque/example-flow.png', ok: true, compressedSizeBytes: 1048577 }] } }))
  assert.ok(tooLarge.checks.some((c) => c.id === 'wechat.image.size' && c.blocks.includes('export')))
  assert.equal(tooLarge.gateStatus.export, false)
  for (const cover of [undefined, false, { ok: false }, { present: false }, { width: 100, height: 100 }, { errors: ['missing'] }]) {
    const input = baseInput({ markdown: '# ok\n\n正文' })
    if (cover === undefined) delete input.cover
    else input.cover = cover
    const missing = preflightWechat(input)
    assert.ok(missing.checks.some((c) => c.id === 'wechat.cover.missing' && c.blocks.includes('export') && c.blocks.includes('manual') && c.blocks.includes('draft_push')), JSON.stringify(cover))
    assert.equal(missing.gateStatus.export, false)
  }
  const coverInvalid = preflightWechat(baseInput({ markdown: '# ok\n\n正文', cover: { width: 900, height: 383 } }))
  assert.equal(coverInvalid.checks.some((c) => c.id === 'wechat.cover.missing'), false)
  assert.equal(coverInvalid.gateStatus.export, true)
  const htmlGate = preflightWechat(baseInput({ markdown: '正文', html: '<section><div>bad</div><p>正文</p></section>', sourceCounts: zeroCounts, cover: { ok: true } }))
  assert.ok(htmlGate.checks.some((c) => c.id === 'wechat.html.gate' && c.blocks.includes('export')))
  assert.equal(htmlGate.gateStatus.export, false)
  const unsupported = preflightWechat(baseInput({ markdown: '# ok\n\n```mermaid\ngraph TD\nA-->B\n```\n', cover: { ok: true } }))
  assert.ok(unsupported.checks.some((c) => c.id === 'wechat.render.unsupported' && c.blocks.includes('export')))
  assert.equal(unsupported.gateStatus.export, false)
  assert.equal(unsupported.rendered.blocked, true)

  // warn checks: empty alt, external links, brand missing; info draft capability
  const warns = preflightWechat(baseInput({ markdown: '# ok\n\n![](https://e.com/a.png)\n\n[链接](https://example.com/x)', cover: { ok: true }, assets: { images: [{ url: 'https://e.com/a.png', ok: true }] }, brandName: '' }))
  assert.ok(warns.checks.some((c) => c.id === 'wechat.alt.empty' && c.severity === 'warn' && c.blocks.length === 0))
  assert.ok(warns.checks.some((c) => c.id === 'wechat.external_links' && c.severity === 'warn' && c.blocks.length === 0))
  assert.ok(warns.checks.some((c) => c.id === 'wechat.brand.missing' && c.severity === 'warn' && c.blocks.length === 0))
  assert.ok(warns.checks.some((c) => c.id === 'wechat.draft.capability' && c.severity === 'info' && c.blocks.length === 0))
  assert.equal(warns.gateStatus.export, true)
  assert.equal(warns.gateStatus.draft_push, true)
  assert.equal(buildGateStatus(warns.checks).export, true)
  // malformed tokens do not crash preflight; token warnings surfaced
  const badTokens = preflightWechat(baseInput({ tokens: { schema_version: 1, colors: { primary: 'nope' }, fontSize: { body: 9 } }, markdown: '# ok\n\n正文', cover: { ok: true } }))
  assert.ok(badTokens.tokenWarnings.length > 0)
  assert.equal(badTokens.gateStatus.export, true)
})

test('T8 preflight security: malicious fontFamily token falls back with tokenWarnings invalid, all gates remain true, rendered HTML clean', () => {
  const evil = 'x" style="background:url(javascript:alert(1))'
  const result = preflightWechat(baseInput({
    title: '标题',
    markdown: '# 标题\n\n正文',
    cover: { width: 900, height: 383 },
    brandName: '品牌',
    tokens: { schema_version: 1, fontFamily: evil },
  }))
  assert.ok(result.tokenWarnings.some((w) => w.id === 'tokens.font_family.invalid'))
  assert.equal(result.gateStatus.export, true)
  assert.equal(result.gateStatus.manual, true)
  assert.equal(result.gateStatus.draft_push, true)
  assert.equal(/onmouseover=|javascript:|url\(/i.test(result.html), false)
  assert.equal(/<[^>]*\sstyle="[^"]*"[^>]*\sstyle=/.test(result.html), false)
  assert.equal(result.rendered.warnings.some((w) => w.id === 'tokens.font_family.invalid'), true)
  const onmouseover = preflightWechat(baseInput({ markdown: '# 标题\n\n正文', tokens: { schema_version: 1, fontFamily: 'x" onmouseover="alert(1)' } }))
  assert.ok(onmouseover.tokenWarnings.some((w) => w.id === 'tokens.font_family.invalid'))
  assert.equal(/onmouseover/i.test(onmouseover.html), false)
  assert.deepEqual(onmouseover.gateStatus, { export: true, manual: true, draft_push: true })
})


test('T8 preflight security: malicious inline style injection HTML is rejected by HTML gate -> baseline gates false', () => {
  const evilHtml = '<section style=\'font-family:x" onmouseover="alert(1)\'>正文</section>'
  const r = preflightWechat(baseInput({ markdown: '正文', html: evilHtml, sourceCounts: { headings: 0, sections: 0, links: 0, images: 0 }, cover: { ok: true } }))
  assert.ok(r.checks.some((c) => c.id === 'wechat.html.gate' && c.blocks.includes('export')))
  assert.equal(r.gateStatus.export, false)
  assert.equal(r.gateStatus.manual, false)
  assert.equal(r.gateStatus.draft_push, false)
  const dup = preflightWechat(baseInput({ markdown: '正文', html: '<section style="color:red" style="background:url(javascript:alert(1))">正文</section>', sourceCounts: { headings: 0, sections: 0, links: 0, images: 0 }, cover: { ok: true } }))
  assert.equal(dup.gateStatus.export, false)
  assert.ok(dup.checks.some((c) => c.id === 'wechat.html.gate'))
})

test('T8 preflight BUG-20261217-06: prose Mermaid/ECharts/审稿意见/SEO 报告 and escaped code sample pass baseline gates (no html.gate block)', () => {
  const positives = [
    '# 工具选型\n\nMermaid 适合画流程图，ECharts 适合交互图表。',
    '# 流程\n\n审稿意见、审稿记录、内部审稿和 SEO 报告都只是普通正文说明。',
    '# 代码样例\n\n~~~text\n```mermaid\ngraph TD\nA-->B\n```\n~~~\n',
  ]
  for (const markdown of positives) {
    const r = preflightWechat(baseInput({ title: '标题', markdown, cover: { ok: true }, brandName: '品牌' }))
    assert.equal(r.checks.some((c) => c.id === 'wechat.html.gate'), false, `unexpected html.gate for: ${markdown}`)
    assert.equal(r.gateStatus.export, true, markdown)
    assert.equal(r.gateStatus.manual, true, markdown)
    assert.equal(r.gateStatus.draft_push, true, markdown)
    assert.equal(r.gateResult.ok, true, markdown)
    assert.equal(r.gateResult.violations.some((v) => ['residual_fence', 'internal_content'].includes(v.id)), false)
  }
  // real residual/internal markers still block baseline export/manual/draft_push
  const residual = preflightWechat(baseInput({ markdown: '正文', html: '<section><p>```mermaid</p></section>', sourceCounts: { headings: 0, sections: 0, links: 0, images: 0 }, cover: { ok: true } }))
  assert.ok(residual.checks.some((c) => c.id === 'wechat.html.gate' && c.blocks.includes('export')))
  assert.equal(residual.gateStatus.export, false)
  const internal = preflightWechat(baseInput({ markdown: '正文', html: '<section data-pcw-internal="1"><p>正文</p></section>', sourceCounts: { headings: 0, sections: 0, links: 0, images: 0 }, cover: { ok: true } }))
  assert.ok(internal.checks.some((c) => c.id === 'wechat.html.gate' && c.blocks.includes('export')))
  assert.equal(internal.gateStatus.export, false)
})

test('T9 preflight BUG-20261217-07/08: compressed bytes used for image size (raw >1MB compressible passes); oversized still blocks; asset buffer stripped from checks/result JSON', () => {
  // compressible >1MB original (raw bytes > 1MB) with compressedBytes <=1MB must pass; buffer must not leak
  const compressible = preflightWechat(baseInput({
    title: '可压缩大图',
    markdown: '# 可压缩大图\n\n![大图](/images/t9-large.png)',
    cover: { ok: true },
    assets: { images: [{ url: '/images/t9-large.png', ok: true, bytes: 1558502, compressedBytes: 234624, originalBytes: 1558502, compressedSizeBytes: 234624, buffer: Buffer.alloc(65536, 7), mime: 'image/jpeg', ext: 'jpg', width: 720, height: 720, sha256: 'a'.repeat(64) }] },
  }))
  assert.equal(compressible.checks.some((c) => c.id === 'wechat.image.size'), false)
  assert.equal(compressible.gateStatus.export, true)
  assert.equal(compressible.gateStatus.manual, true)
  assert.equal(compressible.gateStatus.draft_push, true)
  const json = JSON.stringify(compressible)
  assert.equal(json.includes('"buffer"'), false)
  assert.equal(json.includes('data:'), false)
  assert.equal(compressible.assets.images[0].buffer, undefined)
  assert.equal(compressible.assets.images[0].compressedBytes, 234624)
  assert.ok(json.length < 20000, `preflight result should stay small, got ${json.length}`)
  // compressedSizeBytes alone >1MB blocks all baseline gates
  const oversized = preflightWechat(baseInput({
    title: '不可压缩大图',
    markdown: '# 不可压缩大图\n\n![大图](/images/t9-large.png)',
    cover: { ok: true },
    assets: { images: [{ url: '/images/t9-large.png', ok: true, bytes: 2000000, compressedSizeBytes: 1048577, buffer: Buffer.alloc(65536, 9), reason: 'too_large' }] },
  }))
  const sizeCheck = oversized.checks.find((c) => c.id === 'wechat.image.size')
  assert.ok(sizeCheck)
  assert.equal(sizeCheck.severity, 'block')
  assert.deepEqual(sizeCheck.blocks, ['export', 'manual', 'draft_push'])
  assert.equal(oversized.gateStatus.export, false)
  assert.equal(JSON.stringify(oversized).includes('"buffer"'), false)
  assert.equal(JSON.stringify(sizeCheck).length < 2000, true)
  // unresolved entry with buffer also sanitized
  const unresolved = preflightWechat(baseInput({
    title: '坏图',
    markdown: '# 坏图\n\n![坏图](/images/missing.png)',
    cover: { ok: true },
    assets: { unresolved: [{ url: '/images/missing.png', reason: 'file_missing', buffer: Buffer.alloc(4096, 1) }], images: [{ url: '/images/missing.png', ok: false, buffer: Buffer.alloc(4096, 2) }] },
  }))
  assert.ok(unresolved.checks.some((c) => c.id === 'wechat.assets.unresolved' && c.blocks.includes('export')))
  assert.equal(JSON.stringify(unresolved).includes('"buffer"'), false)
  assert.equal(JSON.stringify(unresolved).length < 20000, true)
})
