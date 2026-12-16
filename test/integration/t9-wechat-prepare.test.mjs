import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { createT5Host, createArticleWithVersion } from '../helpers/t5-fixtures.mjs'
import { resolveFontFiles } from '../../src/host/wechat/cover.js'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
const SMALL = fs.readFileSync(path.join(ROOT, 'test', 'fixtures', 'wechat', 'images', 'small.png'))
const LONG_TITLE = '一个人指挥一群 Agent，一个团队与一群 Agent 共事：Orca 和 Multica 差的不只是人数'
const FONT = resolveFontFiles()[0]

function sourceWithBodies(bodies) {
  return {
    async fetchDocument({ article }) {
      const body = bodies[article.slug] ?? `---\nblog: true\nstatus: ready\ndate: 2026-12-16\nauthor: 测试作者\ndescription: 摘要\n---\n\n# ${article.title}\n\n正文内容\n`
      return { title: article.title, body, updated_at: '2026-12-16T08:00:00.000Z' }
    },
  }
}

function hostConfig(extra = {}) {
  return { wechat: { brandName: '测试品牌', fontPath: FONT, ...extra } }
}

test('T9 integration: 53-char title baseline preflight/prepare/mark-published succeeds with warning, original preserved; meta/images/README/copyPage/artifacts', async () => {
  const body = `---\nblog: true\nstatus: ready\ndate: 2026-12-16\ntopic: AI\nauthor: 测试作者\ndescription: 一份测试摘要\n---\n\n# ${LONG_TITLE}\n\nMermaid 适合画流程图，ECharts 适合交互图表；正文内容。\n\n![示意图](/images/t9-small.png)\n`
  const ctx = await createT5Host({ config: hostConfig(), yuqueSource: sourceWithBodies({ 't9-long-title': body }) })
  const { host, api, env, blogRepoDir } = ctx
  try {
    fs.mkdirSync(path.join(blogRepoDir, 'public', 'images'), { recursive: true })
    fs.writeFileSync(path.join(blogRepoDir, 'public', 'images', 't9-small.png'), SMALL)
    const { article, version } = await createArticleWithVersion(ctx, { title: LONG_TITLE, slug: 't9-long-title' })
    assert.equal(version.versionNo, 1)
    // preflight pure shape: 53 title only blocks draft_push, baseline export/manual true; prose Mermaid/ECharts pass gate
    const pf = await api('POST', `/articles/${article.id}/preflight`, { channelIds: ['wechat'] })
    assert.equal(pf.status, 200, pf.text)
    const w = pf.json.data.results[0]
    assert.equal(w.channelId, 'wechat')
    assert.equal(w.gateStatus.export, true)
    assert.equal(w.gateStatus.manual, true)
    assert.equal(w.gateStatus.draft_push, false)
    assert.equal(w.checks.some((c) => c.id === 'wechat.html.gate'), false)
    const titleCheck = w.checks.find((c) => c.id === 'wechat.title.length')
    assert.ok(titleCheck)
    assert.deepEqual(titleCheck.blocks, ['draft_push'])
    assert.equal(titleCheck.severity, 'block')
    assert.equal(titleCheck.detail.limit, 32)
    assert.equal(titleCheck.detail.currentLength, Array.from(LONG_TITLE).length)
    assert.equal(titleCheck.detail.suggestedShortTitle, Array.from(LONG_TITLE).slice(0, 32).join(''))
    assert.equal(w.checks.some((c) => c.id === 'wechat.assets.unresolved'), false)
    assert.equal(w.checks.some((c) => c.id === 'wechat.cover.missing'), false)
    assert.ok(w.checks.some((c) => c.id === 'wechat.draft.capability' && c.severity === 'info'))

    // prepare job -> succeeded artifacts/export package
    const prepared = await api('POST', `/articles/${article.id}/prepare`, { channelId: 'wechat' })
    assert.equal(prepared.status, 200, prepared.text)
    const job = await host.services.queue.waitForJob(prepared.json.data.jobId, { timeoutMs: 8000 })
    assert.equal(job.status, 'succeeded', job.error)
    assert.equal(job.type, 'wechat.prepare')
    const summary = job.result?.summary ?? {}
    assert.ok(summary.copyPage, 'prepare result summary includes copyPage data')
    assert.equal(summary.copyPage.phoneWidth, 375)
    assert.equal(summary.copyPage.html.includes('src="data:image/png;base64,'), true)
    assert.equal(summary.copyPage.markdown.includes('images/001-'), true)
    assert.equal(summary.copyPage.plainText.includes('Mermaid'), true)
    const artifacts = host.services.artifacts.list({ articleId: article.id, channelId: 'wechat' })
    assert.ok(artifacts.some((a) => a.kind === 'wechat_html'))
    assert.ok(artifacts.some((a) => a.kind === 'wechat_export'))
    const exportDir = path.join(env.exportDir, 'wechat', '2026-12-16-t9-long-title')
    for (const name of ['article.html', 'article.md', 'meta.json', 'README.txt', 'images']) assert.equal(fs.existsSync(path.join(exportDir, name)), true, name)
    const imageFiles = fs.readdirSync(path.join(exportDir, 'images'))
    assert.equal(imageFiles.length, 1)
    const meta = JSON.parse(fs.readFileSync(path.join(exportDir, 'meta.json'), 'utf8'))
    assert.equal(meta.title, LONG_TITLE)
    assert.equal(meta.shortTitle, null)
    assert.equal(meta.effectiveTitle, LONG_TITLE)
    assert.equal(meta.contentHash, version.contentHash)
    assert.equal(meta.themeId, 'default')
    assert.equal(meta.tokensVersion, 1)
    assert.equal(meta.channelId, 'wechat')
    assert.equal(meta.preflight.gateStatus.export, true)
    assert.equal(meta.preflight.gateStatus.manual, true)
    assert.equal(meta.preflight.gateStatus.draft_push, false)
    assert.equal(meta.images.length, 1)
    assert.equal(meta.images[0].localName, imageFiles[0])
    assert.equal(meta.images[0].width > 0, true)
    const html = fs.readFileSync(path.join(exportDir, 'article.html'), 'utf8')
    assert.equal(html.includes(LONG_TITLE), true, 'original 53-char title not truncated')
    assert.equal(html.includes(`src="images/${imageFiles[0]}"`), true)
    assert.equal(html.includes('/images/t9-small.png'), false)
    assert.equal(html.includes('Mermaid'), true)
    assert.equal(fs.readFileSync(path.join(exportDir, 'article.md'), 'utf8').includes(`images/${imageFiles[0]}`), true)
    assert.equal(fs.readFileSync(path.join(exportDir, 'README.txt'), 'utf8').includes('图片顺序清单'), true)
    const walkFiles = (dir) => fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => e.isDirectory() ? walkFiles(path.join(dir, e.name)) : [path.join(dir, e.name)])
    assert.equal(walkFiles(exportDir).some((f) => f.toLowerCase().endsWith('.docx')), false)
    // mark-published baseline for 53-char title succeeds (API limit only blocks draft_push)
    const marked = await api('POST', '/publications/mark-published', { articleId: article.id, channelId: 'wechat', url: 'https://mp.weixin.qq.com/s/t9-long' })
    assert.equal(marked.status, 200, marked.text)
    assert.equal(marked.json.data.publication.status, 'manual_done')
    // adapter contract: static baseline capabilities + publish throws capability_unavailable + health note
    const adapter = host.services.defaultAdapters.wechat
    assert.equal(adapter.capabilities.canDraft, false)
    assert.equal(adapter.capabilities.canPublish, false)
    assert.equal(adapter.capabilities.canUpdate, false)
    assert.equal(adapter.capabilities.draftPushImplemented, false)
    assert.equal(adapter.capabilities.tier, 'export')
    assert.deepEqual(adapter.secretKeys, [])
    await assert.rejects(() => adapter.publish(), (error) => error.code === 'capability_unavailable')
    const health = await adapter.healthCheck()
    assert.equal(health.ok, true)
    assert.match(health.note, /仅导出/)
    const channelRow = host.services.db.get("SELECT * FROM channels WHERE id = 'wechat'")
    const caps = JSON.parse(channelRow.capabilities_json)
    assert.equal(caps.canDraft, false)
    assert.equal(caps.secretKeys.length, 0)
  } finally {
    await host.close()
  }
})

test('T9 integration: short title save validation + draft_push unlock + default/explicit effectiveTitle; content_prepare_channel tool; API limit only blocks draft_push', async () => {
  const body = '---\nblog: true\nstatus: ready\ndate: 2026-12-16\nauthor: 测试作者\ndescription: 摘要\n---\n\n# 短标题流程文章\n\n正文内容\n'
  const ctx = await createT5Host({ config: hostConfig(), yuqueSource: sourceWithBodies({ 't9-short-title': body }) })
  const { host, api, env } = ctx
  try {
    const { article } = await createArticleWithVersion(ctx, { title: '短标题流程文章', slug: 't9-short-title' })
    // invalid short titles rejected 400
    for (const bad of ['', '   ', 'x'.repeat(33)]) {
      const res = await api('POST', `/articles/${article.id}`, { channelOverrides: { wechat: { title: bad } } })
      assert.equal(res.status, 400, JSON.stringify(bad))
      assert.equal(res.json.code, 'bad_request')
      assert.equal(res.json.details.field, 'channelOverrides.wechat.title')
    }
    // before save: title <=32 so draft_push passes; content_prepare_channel tool triggers wechat.prepare job
    const tool = host.workbench.tools.find((item) => item.name === 'content_prepare_channel')
    const toolRes = await tool.execute({ articleId: article.id, channelId: 'wechat' })
    assert.equal(toolRes.ok, true)
    assert.equal(toolRes.jobType, 'wechat.prepare')
    const job = await host.services.queue.waitForJob(toolRes.jobId, { timeoutMs: 8000 })
    assert.equal(job.status, 'succeeded', job.error)
    // save valid short title; preflight draft_push title now passes
    const saved = await api('POST', `/articles/${article.id}`, { channelOverrides: { wechat: { title: '短标题示例' } } })
    assert.equal(saved.status, 200, saved.text)
    assert.equal(saved.json.data.channelOverrides.wechat.title, '短标题示例')
    const pf = await api('POST', `/articles/${article.id}/preflight`, { channelIds: ['wechat'] })
    const w = pf.json.data.results[0]
    assert.equal(w.checks.some((c) => c.id === 'wechat.short_title.invalid'), false)
    assert.equal(w.checks.some((c) => c.id === 'wechat.title.length'), false)
    assert.equal(w.gateStatus.export, true)
    assert.equal(w.gateStatus.manual, true)
    assert.equal(w.gateStatus.draft_push, true)
    // default prepare preserves original title; shortTitle recorded but not silently replacing
    const defaultPrep = await api('POST', `/articles/${article.id}/prepare`, { channelId: 'wechat' })
    const defaultJob = await host.services.queue.waitForJob(defaultPrep.json.data.jobId, { timeoutMs: 8000 })
    assert.equal(defaultJob.status, 'succeeded', defaultJob.error)
    const exportDir = path.join(env.exportDir, 'wechat', '2026-12-16-t9-short-title')
    const metaDefault = JSON.parse(fs.readFileSync(path.join(exportDir, 'meta.json'), 'utf8'))
    assert.equal(metaDefault.title, '短标题流程文章')
    assert.equal(metaDefault.shortTitle, '短标题示例')
    assert.equal(metaDefault.effectiveTitle, '短标题流程文章')
    assert.equal(fs.readFileSync(path.join(exportDir, 'article.html'), 'utf8').includes('短标题流程文章'), true)
    // explicit useShortTitle uses saved short title
    const shortPrep = await api('POST', `/articles/${article.id}/prepare`, { channelId: 'wechat', options: { useShortTitle: true } })
    const shortJob = await host.services.queue.waitForJob(shortPrep.json.data.jobId, { timeoutMs: 8000 })
    assert.equal(shortJob.status, 'succeeded', shortJob.error)
    const metaShort = JSON.parse(fs.readFileSync(path.join(exportDir, 'meta.json'), 'utf8'))
    assert.equal(metaShort.title, '短标题流程文章')
    assert.equal(metaShort.shortTitle, '短标题示例')
    assert.equal(metaShort.effectiveTitle, '短标题示例')
    assert.equal(metaShort.useShortTitle, true)
    // API limit author>16 / digest>120 only blocks draft_push; baseline prepare still succeeds
    const limitBody = `---\nblog: true\nstatus: ready\ndate: 2026-12-16\nauthor: ${'作'.repeat(17)}\ndescription: ${'摘'.repeat(121)}\n---\n\n# API 限制文章\n\n正文内容\n`
    const ctx2 = await createT5Host({ config: hostConfig(), yuqueSource: sourceWithBodies({ 't9-api-limit': limitBody }) })
    try {
      const { article: a2 } = await createArticleWithVersion(ctx2, { title: 'API 限制文章', slug: 't9-api-limit' })
      const pre = await ctx2.api('POST', `/articles/${a2.id}/preflight`, { channelIds: ['wechat'] })
      const wr = pre.json.data.results[0]
      assert.equal(wr.gateStatus.export, true)
      assert.equal(wr.gateStatus.manual, true)
      assert.equal(wr.gateStatus.draft_push, false)
      assert.ok(wr.checks.some((c) => c.id === 'wechat.author.length'))
      assert.ok(wr.checks.some((c) => c.id === 'wechat.digest.length'))
      const prep = await ctx2.api('POST', `/articles/${a2.id}/prepare`, { channelId: 'wechat' })
      assert.equal(prep.status, 200, prep.text)
      const job2 = await ctx2.host.services.queue.waitForJob(prep.json.data.jobId, { timeoutMs: 8000 })
      assert.equal(job2.status, 'succeeded', job2.error)
    } finally {
      await ctx2.host.close()
    }
  } finally {
    await host.close()
  }
})

test('T9 integration: baseline blockers (broken local image, unsupported mermaid, missing cover/font, remote 404) -> prepare 422 preflight_failed no job/artifact/export and mark-published 422 no publication', async () => {
  const brokenBodies = {
    't9-broken-local': '---\nblog: true\nstatus: ready\ndate: 2026-12-16\n---\n\n# 坏图\n\n![缺失](/images/t9-missing.png)\n',
    't9-mermaid': '---\nblog: true\nstatus: ready\ndate: 2026-12-16\n---\n\n# 图表\n\n```mermaid\ngraph TD\nA-->B\n```\n',
  }
  const ctx = await createT5Host({ config: hostConfig(), yuqueSource: sourceWithBodies(brokenBodies) })
  const { host, api, env } = ctx
  try {
    for (const [slug, expectedCheck] of [['t9-broken-local', 'wechat.assets.unresolved'], ['t9-mermaid', 'wechat.render.unsupported']]) {
      const title = slug === 't9-broken-local' ? '坏图文章' : '图表文章'
      const { article } = await createArticleWithVersion(ctx, { title, slug })
      const jobsBefore = host.services.db.get("SELECT COUNT(*) AS n FROM jobs WHERE type = 'wechat.prepare'").n
      const artsBefore = host.services.db.get("SELECT COUNT(*) AS n FROM artifacts WHERE channel_id = 'wechat'").n
      const pubBefore = host.services.db.get("SELECT COUNT(*) AS n FROM publications WHERE channel_id = 'wechat'").n
      const prep = await api('POST', `/articles/${article.id}/prepare`, { channelId: 'wechat' })
      assert.equal(prep.status, 422, `${slug} prepare status`)
      assert.equal(prep.json.code, 'preflight_failed')
      assert.ok(prep.json.details.checks.some((c) => c.id === expectedCheck), JSON.stringify(prep.json.details.checks))
      assert.equal(host.services.db.get("SELECT COUNT(*) AS n FROM jobs WHERE type = 'wechat.prepare'").n, jobsBefore, `${slug} no job`)
      assert.equal(host.services.db.get("SELECT COUNT(*) AS n FROM artifacts WHERE channel_id = 'wechat'").n, artsBefore, `${slug} no artifact`)
      const exportDir = path.join(env.exportDir, 'wechat', `2026-12-16-${slug}`)
      assert.equal(fs.existsSync(exportDir), false, `${slug} no export dir`)
      const mark = await api('POST', '/publications/mark-published', { articleId: article.id, channelId: 'wechat', url: 'https://mp.weixin.qq.com/s/blocked' })
      assert.equal(mark.status, 422, `${slug} mark-published blocked`)
      assert.equal(mark.json.code, 'preflight_failed')
      assert.equal(host.services.db.get("SELECT COUNT(*) AS n FROM publications WHERE channel_id = 'wechat'").n, pubBefore)
    }
  } finally {
    await host.close()
  }
  // missing font/cover blocker
  const ctxFont = await createT5Host({ config: hostConfig({ fontPath: '/tmp/pcw-t9-no-such-font.ttf' }), yuqueSource: sourceWithBodies({ 't9-no-cover': '---\nblog: true\nstatus: ready\ndate: 2026-12-16\n---\n\n# 缺封面\n\n正文\n' }) })
  try {
    const { api, host } = ctxFont
    const { article } = await createArticleWithVersion(ctxFont, { title: '缺封面文章', slug: 't9-no-cover' })
    const pf = await api('POST', `/articles/${article.id}/preflight`, { channelIds: ['wechat'] })
    assert.equal(pf.status, 200)
    const w = pf.json.data.results[0]
    assert.ok(w.checks.some((c) => c.id === 'wechat.cover.missing' && c.blocks.includes('export')))
    assert.equal(w.gateStatus.export, false)
    const prep = await api('POST', `/articles/${article.id}/prepare`, { channelId: 'wechat' })
    assert.equal(prep.status, 422)
    assert.equal(prep.json.code, 'preflight_failed')
    assert.ok(prep.json.details.checks.some((c) => c.id === 'wechat.cover.missing'))
    const mark = await api('POST', '/publications/mark-published', { articleId: article.id, channelId: 'wechat', url: 'https://mp.weixin.qq.com/s/nocover' })
    assert.equal(mark.status, 422)
    assert.equal(mark.json.code, 'preflight_failed')
    assert.equal(host.services.db.get("SELECT COUNT(*) AS n FROM jobs WHERE type = 'wechat.prepare'").n, 0)
    assert.equal(host.services.db.get("SELECT COUNT(*) AS n FROM artifacts WHERE channel_id = 'wechat'").n, 0)
  } finally {
    await ctxFont.host.close()
  }
  // remote 404 image blocker via fetch mock
  let fetchCount = 0
  const ctxRemote = await createT5Host({
    config: hostConfig(),
    fetch: async (url, init) => { if (String(url).includes('cdn.nlark.com')) { fetchCount += 1; return new Response('missing', { status: 404 }) } return new Response('{}', { status: 200 }) },
    yuqueSource: sourceWithBodies({ 't9-remote-404': '---\nblog: true\nstatus: ready\ndate: 2026-12-16\n---\n\n# 远程坏图\n\n![remote](https://cdn.nlark.com/yuque/404.png)\n' }),
  })
  try {
    const { api, host, env } = ctxRemote
    const { article } = await createArticleWithVersion(ctxRemote, { title: '远程坏图文章', slug: 't9-remote-404' })
    const prep = await api('POST', `/articles/${article.id}/prepare`, { channelId: 'wechat' })
    assert.equal(prep.status, 422, prep.text)
    assert.equal(prep.json.code, 'preflight_failed')
    assert.ok(prep.json.details.checks.some((c) => c.id === 'wechat.assets.unresolved' && c.blocks.includes('export')))
    assert.ok(fetchCount >= 1)
    assert.equal(host.services.db.get("SELECT COUNT(*) AS n FROM jobs WHERE type = 'wechat.prepare'").n, 0)
    assert.equal(host.services.db.get("SELECT COUNT(*) AS n FROM artifacts WHERE channel_id = 'wechat'").n, 0)
    assert.equal(fs.existsSync(path.join(env.exportDir, 'wechat', '2026-12-16-t9-remote-404')), false)
    const mark = await api('POST', '/publications/mark-published', { articleId: article.id, channelId: 'wechat', url: 'https://mp.weixin.qq.com/s/r404' })
    assert.equal(mark.status, 422)
    assert.equal(mark.json.code, 'preflight_failed')
  } finally {
    await ctxRemote.host.close()
  }
})

test('T9 integration BUG-20261217-07/08: >1MB compressible image passes adapter preflight/prepare/mark-published, compresses <=1MB; preflight response/event payload contain no asset buffer and stay small', async () => {
  const LARGE = fs.readFileSync(path.join(ROOT, 'test', 'fixtures', 'wechat', 'images', 'large.png'))
  assert.ok(LARGE.length > 1024 * 1024)
  const body = '---\nblog: true\nstatus: ready\ndate: 2026-12-16\nauthor: 测试作者\ndescription: 摘要\n---\n\n# 大图文章\n\n![大图](/images/t9-large.png)\n'
  const ctx = await createT5Host({ config: hostConfig(), yuqueSource: sourceWithBodies({ 't9-large': body }) })
  const { host, api, env, blogRepoDir } = ctx
  try {
    fs.mkdirSync(path.join(blogRepoDir, 'public', 'images'), { recursive: true })
    fs.writeFileSync(path.join(blogRepoDir, 'public', 'images', 't9-large.png'), LARGE)
    const { article } = await createArticleWithVersion(ctx, { title: '大图文章', slug: 't9-large' })
    const pf = await api('POST', `/articles/${article.id}/preflight`, { channelIds: ['wechat'] })
    assert.equal(pf.status, 200, pf.text)
    assert.ok(pf.text.length < 200000, `preflight response should not embed image buffer, got ${pf.text.length}`)
    assert.equal(pf.text.includes('"buffer"'), false)
    const w = pf.json.data.results[0]
    assert.equal(w.checks.some((c) => c.id === 'wechat.image.size'), false, 'compressible >1MB image must not trigger image.size')
    assert.equal(w.gateStatus.export, true)
    assert.equal(w.gateStatus.manual, true)
    const event = host.services.db.get("SELECT payload_json FROM events WHERE action = 'preflight.completed' ORDER BY rowid DESC LIMIT 1")
    assert.ok(event)
    assert.equal(event.payload_json.includes('"buffer"'), false)
    assert.ok(event.payload_json.length < 200000, `preflight event payload should stay small, got ${event.payload_json.length}`)
    const prep = await api('POST', `/articles/${article.id}/prepare`, { channelId: 'wechat' })
    assert.equal(prep.status, 200, prep.text)
    const job = await host.services.queue.waitForJob(prep.json.data.jobId, { timeoutMs: 10000 })
    assert.equal(job.status, 'succeeded', job.error)
    const exportDir = path.join(env.exportDir, 'wechat', '2026-12-16-t9-large')
    const meta = JSON.parse(fs.readFileSync(path.join(exportDir, 'meta.json'), 'utf8'))
    assert.equal(meta.preflight.gateStatus.export, true)
    assert.equal(meta.preflight.gateStatus.manual, true)
    assert.equal(meta.images.length, 1)
    assert.ok(meta.images[0].bytes > 1024 * 1024)
    assert.ok(meta.images[0].compressedBytes <= 1024 * 1024, `compressed image must be <=1MB, got ${meta.images[0].compressedBytes}`)
    const imageFile = path.join(exportDir, 'images', meta.images[0].localName)
    assert.equal(fs.statSync(imageFile).size, meta.images[0].compressedBytes)
    assert.ok(fs.statSync(imageFile).size <= 1024 * 1024)
    const marked = await api('POST', '/publications/mark-published', { articleId: article.id, channelId: 'wechat', url: 'https://mp.weixin.qq.com/s/t9-large' })
    assert.equal(marked.status, 200, marked.text)
    assert.equal(marked.json.data.publication.status, 'manual_done')
  } finally {
    await host.close()
  }
})
