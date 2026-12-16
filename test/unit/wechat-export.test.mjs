import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { prepareWechatExport, buildCopyPageData } from '../../src/host/wechat/export.js'
import { resolveFontFiles } from '../../src/host/wechat/cover.js'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
const SMALL = fs.readFileSync(path.join(ROOT, 'test', 'fixtures', 'wechat', 'images', 'small.png'))
const LONG_TITLE = '一个人指挥一群 Agent，一个团队与一群 Agent 共事：Orca 和 Multica 差的不只是人数'

function makeEnv() {
  const root = fs.mkdtempSync(path.join('/tmp', 'pcw-t9-export-'))
  const dataDir = path.join(root, 'data')
  const exportDir = path.join(root, 'exports')
  const blogRepoDir = path.join(root, 'blog')
  fs.mkdirSync(path.join(dataDir, 'tmp'), { recursive: true })
  fs.mkdirSync(exportDir, { recursive: true })
  fs.mkdirSync(path.join(blogRepoDir, 'public', 'images'), { recursive: true })
  fs.writeFileSync(path.join(blogRepoDir, 'public', 'images', 'local.png'), SMALL)
  return { root, dataDir, exportDir, blogRepoDir }
}

function makeInput(env, overrides = {}) {
  const title = overrides.title ?? '公众号导出测试文章'
  const body = overrides.body ?? '---\nblog: true\nstatus: ready\ntopic: AI\ndate: 2026-12-16\nauthor: 测试作者\ndescription: 摘要内容\n---\n\n# 正文标题\n\n正文内容 ![图](/images/local.png) [外链](https://example.com/x)\n'
  return {
    article: { id: 'article_1', title, slug: 'wechat-export-demo', channelOverrides: {}, externalLinks: [{ label: '外链', url: 'https://example.com/x' }], ...(overrides.article ?? {}) },
    version: { id: 'version_1', contentHash: 'hash-test-001', canonicalJson: JSON.stringify({ v: 1, title, body, meta: { blog: true, status: 'ready', topic: 'AI', date: '2026-12-16', slug: 'wechat-export-demo', description: '摘要内容' } }) },
    config: { dataDir: env.dataDir, exportDir: env.exportDir, blogRepoDir: env.blogRepoDir, wechat: { brandName: '测试品牌', fontPath: resolveFontFiles()[0] }, siteBaseUrl: 'https://example.test' },
    options: {},
    clock: { now: () => 1797445600000, nowIso: () => '2026-12-16T18:26:40.000Z' },
    ...overrides,
  }
}

test('T9 export: prepare outputs required 5 items, complete meta, local image refs, README image order/steps, no docx, deterministic overwrite', async () => {
  const env = makeEnv()
  try {
    const input = makeInput(env)
    const result = await prepareWechatExport(input)
    const target = path.join(env.exportDir, 'wechat', '2026-12-16-wechat-export-demo')
    assert.equal(result.exportDir, target)
    for (const name of ['article.html', 'article.md', 'meta.json', 'README.txt', 'images']) assert.equal(fs.existsSync(path.join(target, name)), true, name)
    assert.equal(fs.statSync(path.join(target, 'images')).isDirectory(), true)
    const imageFiles = fs.readdirSync(path.join(target, 'images'))
    assert.equal(imageFiles.length, 1)
    assert.match(imageFiles[0], /^001-[a-f0-9]{8}\.png$/)
    const html = fs.readFileSync(path.join(target, 'article.html'), 'utf8')
    const md = fs.readFileSync(path.join(target, 'article.md'), 'utf8')
    const meta = JSON.parse(fs.readFileSync(path.join(target, 'meta.json'), 'utf8'))
    const readme = fs.readFileSync(path.join(target, 'README.txt'), 'utf8')
    assert.equal(html.includes('https://cdn.nlark.com'), false)
    assert.equal(html.includes(`src="images/${imageFiles[0]}"`), true)
    assert.equal(md.includes(`images/${imageFiles[0]}`), true)
    assert.equal(/!\[[^\]]*\]\([^)]*https?:\/\//.test(md), false, 'article.md images point local relative paths')
    assert.equal(fs.existsSync(path.join(target, 'images', imageFiles[0])), true)
    assert.equal(meta.title, '公众号导出测试文章')
    assert.equal(meta.shortTitle, null)
    assert.equal(meta.effectiveTitle, '公众号导出测试文章')
    assert.equal(meta.author, '测试作者')
    assert.equal(meta.digest, '摘要内容')
    assert.equal(meta.contentHash, 'hash-test-001')
    assert.equal(meta.themeId, 'default')
    assert.equal(meta.tokensVersion, 1)
    assert.equal(meta.generatedAt, '2026-12-16T18:26:40.000Z')
    assert.equal(meta.channelId, 'wechat')
    assert.equal(meta.images.length, 1)
    assert.equal(meta.images[0].order, 1)
    assert.equal(meta.images[0].localName, imageFiles[0])
    assert.equal(meta.images[0].sourceUrl ?? meta.images[0].originalUrl, '/images/local.png')
    assert.ok(meta.images[0].width > 0 && meta.images[0].height > 0 && meta.images[0].bytes > 0 && meta.images[0].compressedBytes > 0)
    assert.ok(meta.preflight && meta.preflight.gateStatus && meta.preflight.gateStatus.export === true && meta.preflight.gateStatus.manual === true)
    assert.ok(Array.isArray(meta.preflight.blockers) && Array.isArray(meta.preflight.warnings))
    assert.equal(meta.preflight.gateStatus.draft_push, true)
    assert.equal(readme.includes('图片顺序清单'), true)
    assert.equal(readme.includes('001-'), true)
    assert.equal(readme.includes('人工发布步骤'), true)
    const allFiles = []
    const walk = (dir) => { for (const entry of fs.readdirSync(dir, { withFileTypes: true })) { const full = path.join(dir, entry.name); if (entry.isDirectory()) walk(full); else allFiles.push(full) } }
    walk(target)
    assert.equal(allFiles.some((file) => file.toLowerCase().endsWith('.docx')), false)
    // copy page data: dataURL images + html + markdown + plainText + phoneWidth
    const copy = result.copyPage
    assert.equal(copy.title, '公众号导出测试文章')
    assert.equal(copy.effectiveTitle, '公众号导出测试文章')
    assert.equal(copy.phoneWidth, 375)
    assert.equal(copy.html.includes('src="data:image/png;base64,'), true)
    assert.equal(copy.images.length, 1)
    assert.equal(copy.images[0].dataUrl.startsWith('data:image/png;base64,'), true)
    assert.equal(copy.markdown.includes('images/001-'), true)
    assert.equal(copy.plainText.includes('正文内容'), true)
    // repeat export overwrites target dir and updates meta.generatedAt
    const secondInput = makeInput(env, { options: { generatedAt: '2026-12-17T01:02:03.000Z' } })
    const second = await prepareWechatExport(secondInput)
    const meta2 = JSON.parse(fs.readFileSync(path.join(target, 'meta.json'), 'utf8'))
    assert.equal(second.exportDir, target)
    assert.equal(meta2.generatedAt, '2026-12-17T01:02:03.000Z')
    assert.deepEqual(fs.readdirSync(path.join(env.exportDir, 'wechat')).filter((n) => n.startsWith('.')), [], 'no staging/old leftovers')
  } finally {
    fs.rmSync(env.root, { recursive: true, force: true })
  }
})

test('T9 export P2 short title + 53-char base line: 53 title exports with warning & original preserved; shortTitle saved/useShortTitle explicit; invalid/blockers throw 422-like with staging cleanup', async () => {
  const env = makeEnv()
  try {
    const base = makeInput(env, {
      title: LONG_TITLE,
      body: `---\nblog: true\nstatus: ready\ndate: 2026-12-16\nauthor: 测试作者\ndescription: 摘要\n---\n\n# ${LONG_TITLE}\n\n正文内容\n`,
      article: { title: LONG_TITLE, slug: 'wechat-export-53', channelOverrides: {} },
    })
    const result = await prepareWechatExport(base)
    const target = result.exportDir
    const html = fs.readFileSync(path.join(target, 'article.html'), 'utf8')
    const meta = JSON.parse(fs.readFileSync(path.join(target, 'meta.json'), 'utf8'))
    assert.equal(meta.title, LONG_TITLE)
    assert.equal(meta.shortTitle, null)
    assert.equal(meta.effectiveTitle, LONG_TITLE)
    assert.equal(html.includes(LONG_TITLE), true, 'original 53-char title preserved without silent truncation')
    const titleCheck = meta.preflight.checks.find((c) => c.id === 'wechat.title.length')
    assert.ok(titleCheck && titleCheck.severity === 'block' && titleCheck.blocks.join() === 'draft_push')
    assert.equal(meta.preflight.gateStatus.export, true)
    assert.equal(meta.preflight.gateStatus.manual, true)
    assert.equal(meta.preflight.gateStatus.draft_push, false)
    // saved short title: default export still uses original; explicit useShortTitle uses short
    const savedShort = 'Orca 与 Multica：人数之外'
    const withShort = makeInput(env, {
      title: LONG_TITLE,
      body: base.version ? JSON.parse(base.version.canonicalJson).body : '',
      article: { title: LONG_TITLE, slug: 'wechat-export-53', channelOverrides: { wechat: { title: savedShort } } },
    })
    const shortDefault = await prepareWechatExport(withShort)
    const metaDefault = JSON.parse(fs.readFileSync(path.join(shortDefault.exportDir, 'meta.json'), 'utf8'))
    assert.equal(metaDefault.shortTitle, savedShort)
    assert.equal(metaDefault.effectiveTitle, LONG_TITLE)
    assert.equal(metaDefault.useShortTitle, false)
    const shortExplicit = await prepareWechatExport({ ...withShort, options: { useShortTitle: true } })
    const metaExplicit = JSON.parse(fs.readFileSync(path.join(shortExplicit.exportDir, 'meta.json'), 'utf8'))
    assert.equal(metaExplicit.shortTitle, savedShort)
    assert.equal(metaExplicit.effectiveTitle, savedShort)
    assert.equal(metaExplicit.useShortTitle, true)
    const htmlExplicit = fs.readFileSync(path.join(shortExplicit.exportDir, 'article.html'), 'utf8')
    assert.equal(htmlExplicit.includes(`<title>${savedShort}</title>`), true)
    // blocker: empty title / empty body / unsupported mermaid / broken local image / cover error -> throw preflight_failed & no target/staging
    const blockers = [
      { label: 'empty-title', input: makeInput(env, { title: '', body: '---\ndate: 2026-12-16\n---\n\n正文', article: { title: '', slug: 'block-empty-title' } }) },
      { label: 'empty-body', input: makeInput(env, { title: '空正文', body: '---\ndate: 2026-12-16\n---\n\n   ', article: { title: '空正文', slug: 'block-empty-body' } }) },
      { label: 'mermaid', input: makeInput(env, { title: '图表', body: '---\ndate: 2026-12-16\n---\n\n# 图表\n\n```mermaid\ngraph TD\nA-->B\n```\n', article: { title: '图表', slug: 'block-mermaid' } }) },
      { label: 'broken-image', input: makeInput(env, { title: '坏图', body: '---\ndate: 2026-12-16\n---\n\n# 坏图\n\n![缺失](/images/missing.png)\n', article: { title: '坏图', slug: 'block-broken-image' } }) },
      { label: 'cover-error', input: makeInput(env, { title: '缺封面', body: '---\ndate: 2026-12-16\n---\n\n# 缺封面\n\n正文\n', article: { title: '缺封面', slug: 'block-cover' }, config: { ...makeInput(env).config, wechat: { brandName: '品牌', fontPath: '/tmp/no-such-font-file.ttf' } } }) },
    ]
    for (const { label, input } of blockers) {
      await assert.rejects(() => prepareWechatExport(input), (error) => {
        assert.equal(error.code, 'preflight_failed', label)
        assert.ok(Array.isArray(error.details?.checks), label)
        return true
      })
      const targetDir = path.join(env.exportDir, 'wechat', '2026-12-16-' + input.article.slug)
      assert.equal(fs.existsSync(targetDir), false, `${label} must not write target export dir`)
      assert.deepEqual(fs.readdirSync(path.join(env.exportDir, 'wechat')).filter((n) => n.startsWith('.staging-') || n.startsWith('.old-')), [], `${label} staging cleaned`)
    }
    // API limits author>16/digest>120 only block draft_push, baseline export still succeeds
    const apiLimitBody = `---\nblog: true\nstatus: ready\ndate: 2026-12-17\nauthor: ${'作'.repeat(17)}\ndescription: ${'摘'.repeat(121)}\n---\n\n# 长作者摘要文章\n\n正文\n`
    const apiLimit = makeInput(env, {
      title: '长作者摘要文章',
      body: apiLimitBody,
      article: { title: '长作者摘要文章', slug: 'wechat-export-api-limit' },
      version: {
        id: 'version_1', contentHash: 'hash-test-001',
        canonicalJson: JSON.stringify({ v: 1, title: '长作者摘要文章', body: apiLimitBody, meta: { blog: true, status: 'ready', topic: 'AI', date: '2026-12-17', slug: 'wechat-export-api-limit', description: '摘'.repeat(121) } }),
      },
    })
    const limitResult = await prepareWechatExport(apiLimit)
    const limitMeta = JSON.parse(fs.readFileSync(path.join(limitResult.exportDir, 'meta.json'), 'utf8'))
    assert.equal(limitMeta.preflight.gateStatus.export, true)
    assert.equal(limitMeta.preflight.gateStatus.manual, true)
    assert.equal(limitMeta.preflight.gateStatus.draft_push, false)
    assert.ok(limitMeta.preflight.checks.find((c) => c.id === 'wechat.author.length'))
    assert.ok(limitMeta.preflight.checks.find((c) => c.id === 'wechat.digest.length'))
  } finally {
    fs.rmSync(env.root, { recursive: true, force: true })
  }
})

test('T9 export reference-style images: localized into images/ in article.html and article.md, broken reference remote 404 blocks prepare (422-like) with no target', async () => {
  const env = makeEnv()
  try {
    const body = '---\nblog: true\nstatus: ready\ndate: 2026-12-16\nauthor: 测试作者\ndescription: 摘要\n---\n\n# 参考图导出\n\n![远程参考图][remote]\n\n![本地参考图][local]\n\n[remote]: https://cdn.nlark.com/yuque/ref-export.png\n[local]: /images/local.png\n'
    const input = makeInput(env, {
      title: '参考图导出',
      body,
      article: { title: '参考图导出', slug: 'wechat-export-ref' },
      version: { id: 'version_1', contentHash: 'hash-ref-001', canonicalJson: JSON.stringify({ v: 1, title: '参考图导出', body, meta: { blog: true, status: 'ready', date: '2026-12-16', slug: 'wechat-export-ref', description: '摘要' } }) },
      fetchImpl: async (url) => {
        if (String(url).includes('cdn.nlark.com')) return new Response(SMALL, { status: 200, headers: { 'content-type': 'image/png' } })
        return new Response('missing', { status: 404 })
      },
    })
    const result = await prepareWechatExport(input)
    const html = fs.readFileSync(path.join(result.exportDir, 'article.html'), 'utf8')
    const md = fs.readFileSync(path.join(result.exportDir, 'article.md'), 'utf8')
    const meta = JSON.parse(fs.readFileSync(path.join(result.exportDir, 'meta.json'), 'utf8'))
    assert.equal(meta.images.length, 2)
    assert.equal(html.includes('cdn.nlark.com'), false, 'reference-style remote image localized in HTML')
    assert.equal(html.includes('/images/local.png'), false)
    assert.equal(md.includes('cdn.nlark.com'), false, 'reference definition rewritten in article.md')
    assert.equal(/^\[remote\]: images\/001-[a-f0-9]{8}\.png$/m.test(md), true)
    assert.equal(/^\[local\]: images\/002-[a-f0-9]{8}\.png$/m.test(md), true)
    assert.equal(html.includes('src="images/001-'), true)
    assert.equal(html.includes('src="images/002-'), true)
    for (const image of meta.images) {
      assert.equal(fs.existsSync(path.join(result.exportDir, image.localName ? 'images' : 'images', image.localName)), true)
    }
    // broken reference remote 404 -> preflight_failed, no target dir/staging
    const bad = makeInput(env, {
      title: '参考坏图导出',
      body,
      article: { title: '参考坏图导出', slug: 'wechat-export-ref-bad' },
      version: { id: 'version_1', contentHash: 'hash-ref-002', canonicalJson: JSON.stringify({ v: 1, title: '参考坏图导出', body, meta: { blog: true, status: 'ready', date: '2026-12-16', slug: 'wechat-export-ref-bad', description: '摘要' } }) },
      fetchImpl: async () => new Response('missing', { status: 404 }),
    })
    await assert.rejects(() => prepareWechatExport(bad), (error) => {
      assert.equal(error.code, 'preflight_failed')
      assert.ok(error.details.checks.some((c) => c.id === 'wechat.assets.unresolved' && c.blocks.includes('export')))
      return true
    })
    assert.equal(fs.existsSync(path.join(env.exportDir, 'wechat', '2026-12-16-wechat-export-ref-bad')), false)
    assert.deepEqual(fs.readdirSync(path.join(env.exportDir, 'wechat')).filter((n) => n.startsWith('.staging-') || n.startsWith('.old-')), [])
  } finally {
    fs.rmSync(env.root, { recursive: true, force: true })
  }
})
