import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { createT5Host } from '../helpers/t5-fixtures.mjs'

const SMALL_PNG = fs.readFileSync(new URL('../fixtures/wechat/images/small.png', import.meta.url))
const BODY = '---\nblog: true\nstatus: ready\ntopic: Agent 工程\ndate: 2026-12-16\ndescription: 手工导出摘要\n---\n\n# 手工导出文章\n\n正文第一段。\n\n![本地图](/images/t11.png)\n'
const BROKEN_BODY = '---\nblog: true\nstatus: ready\ntopic: Agent 工程\ndate: 2026-12-16\n---\n\n# 坏图文章\n\n正文。\n\n![坏图](/images/missing-t11.png)\n'

function sourceMap(map) {
  const counts = {}
  return { async fetchDocument({ article }) {
    counts[article.title] = (counts[article.title] ?? 0) + 1
    let body = map[article.title] ?? BODY
    if (article.title === '手工导出文章' && counts[article.title] >= 2) body = body.replace('正文第一段。', '正文已修订，更新内容。')
    return { title: article.title, body, updated_at: '2026-12-16T08:00:00.000Z' }
  } }
}
async function createArticle(ctx, { title = '手工导出文章', slug = 'manual-demo' } = {}) {
  const created = await ctx.api('POST', '/articles', { title, slug })
  assert.equal(created.status, 200, created.text)
  const id = created.json.data.id
  const refreshed = await ctx.api('POST', `/articles/${id}/yuque/refresh`, {})
  assert.equal(refreshed.status, 200, refreshed.text)
  return { articleId: id, version: refreshed.json.data.version }
}

test('T11 manual-export: jianshu/generic export package (md/html/meta/images/copy-checklist, no docx/secrets), mark-published validation/idempotency/events, site 409, tasks ops rejection, links normalize/events, stale manual_done + revise task', async () => {
  const root = fs.mkdtempSync(path.join('/tmp', 'pcw-t11-'))
  const { createManualExportAdapter } = await import('../../src/host/channels/manual-export/adapter.js')
  const missingExport = path.join(root, 'never-created-exports')
  const healthAdapter = createManualExportAdapter({ config: {}, dirs: { dataDir: root, exportDir: missingExport } })
  const healthResult = await healthAdapter.healthCheck()
  assert.equal(healthResult.ok, true)
  assert.equal(healthResult.checks.some((c) => c.id === 'manual.export_dir.missing' && c.severity === 'warn'), true)
  assert.equal(fs.existsSync(missingExport), false, 'manual healthCheck must be read-only and not create export dir')
  const blog = path.join(root, 'blog')
  fs.mkdirSync(path.join(blog, 'public', 'images'), { recursive: true })
  fs.writeFileSync(path.join(blog, 'public', 'images', 't11.png'), SMALL_PNG)
  const bodies = { '手工导出文章': BODY, '坏图文章': BROKEN_BODY, '修订后标题': BODY.replace('正文第一段。', '正文已修订，更新内容。') }
  const ctx = await createT5Host({ config: { blogRepoDir: blog }, yuqueSource: sourceMap(bodies) })
  const { api, host, env } = ctx
  try {
    const { articleId, version } = await createArticle(ctx)
    const prep = await api('POST', `/articles/${articleId}/prepare`, { channelId: 'jianshu' })
    assert.equal(prep.status, 200, prep.text)
    const job = await host.services.queue.waitForJob(prep.json.data.jobId, { timeoutMs: 15000 })
    assert.equal(job.status, 'succeeded', job.error)
    assert.equal(job.type, 'manual-export.prepare')
    const summary = job.result.summary
    assert.equal(summary.channelId, 'jianshu')
    assert.equal(summary.preset, 'jianshu')
    assert.equal(summary.imageCount, 1)
    const exportDir = path.join(env.exportDir, 'jianshu', '2026-12-16-manual-demo')
    assert.ok(fs.existsSync(exportDir))
    for (const f of ['article.md', 'article.html', 'meta.json', 'copy-checklist.md', 'images']) assert.ok(fs.existsSync(path.join(exportDir, f)), `missing ${f}`)
    const allFiles = []
    const walk = (dir) => { for (const name of fs.readdirSync(dir)) { const p = path.join(dir, name); if (fs.statSync(p).isDirectory()) walk(p); else allFiles.push(path.relative(exportDir, p).split(path.sep).join('/')) } }
    walk(exportDir)
    assert.equal(allFiles.some((f) => /\.docx$/i.test(f)), false, 'no docx')
    assert.equal(allFiles.some((f) => /\.staging-|\.old-/.test(f)), false, 'no staging/old leftovers')
    const md = fs.readFileSync(path.join(exportDir, 'article.md'), 'utf8')
    const html = fs.readFileSync(path.join(exportDir, 'article.html'), 'utf8')
    const meta = JSON.parse(fs.readFileSync(path.join(exportDir, 'meta.json'), 'utf8'))
    const checklist = fs.readFileSync(path.join(exportDir, 'copy-checklist.md'), 'utf8')
    assert.match(md, /!\[本地图\]\(images\/001-[a-f0-9]{8}\.png\)/)
    assert.equal(md.includes('/images/t11.png'), false, 'local image rewritten in md')
    assert.equal(html.includes('/images/t11.png'), false, 'local image rewritten in html')
    assert.match(html, /<img src="images\/001-[a-f0-9]{8}\.png"/)
    assert.equal(html.includes('<!DOCTYPE html>'), true)
    assert.equal(html.includes('<title>手工导出文章</title>'), true)
    assert.equal(meta.title, '手工导出文章')
    assert.equal(meta.summary, '手工导出摘要')
    assert.equal(meta.slug, 'manual-demo')
    assert.equal(meta.date, '2026-12-16')
    assert.equal(meta.topic, 'Agent 工程')
    assert.equal(meta.channelId, 'jianshu')
    assert.equal(meta.versionHash, version.contentHash)
    assert.equal(typeof meta.generatedAt, 'string')
    assert.equal(Array.isArray(meta.externalLinks), true)
    assert.equal(meta.images.length, 1)
    assert.equal(meta.images[0].order, 1)
    assert.equal(meta.images[0].localPath, `images/${meta.images[0].localName}`)
    assert.ok(fs.statSync(path.join(exportDir, 'images', meta.images[0].localName)).size <= 1024 * 1024)
    assert.match(checklist, /图片顺序清单/)
    assert.match(checklist, /images\/001-/)
    assert.match(checklist, /人工发布步骤/)
    assert.match(checklist, /manual_done/)
    const allText = [md, html, checklist, JSON.stringify(meta)].join('\n')
    assert.equal(/access_token|appSecret|YUQUE_TOKEN/i.test(allText), false, 'no secrets in export')
    const arts = host.services.artifacts.list({ articleId, channelId: 'jianshu' })
    assert.ok(arts.some((a) => a.kind === 'manual_export'))
    assert.ok(arts.some((a) => a.kind === 'manual_checklist'))

    // generic preset channel export path
    const prep2 = await api('POST', `/articles/${articleId}/prepare`, { channelId: 'generic' })
    assert.equal(prep2.status, 200, prep2.text)
    const job2 = await host.services.queue.waitForJob(prep2.json.data.jobId, { timeoutMs: 15000 })
    assert.equal(job2.status, 'succeeded', job2.error)
    assert.equal(job2.result.summary.channelId, 'generic')
    assert.ok(fs.existsSync(path.join(env.exportDir, 'generic', '2026-12-16-manual-demo', 'meta.json')))

    // mark-published: invalid URL 400 field=url no DB write; valid writes manual_done fields/events & article published; repeat same key+url idempotent
    const pubsBefore = host.services.db.get('SELECT COUNT(*) AS n FROM publications').n
    for (const badUrl of ['', 'not-a-url', 'ftp://example.com/a', 'javascript:alert(1)']) {
      const bad = await api('POST', '/publications/mark-published', { articleId, channelId: 'jianshu', url: badUrl })
      assert.equal(bad.status, 400, `${badUrl} -> ${bad.status} ${bad.text}`)
      assert.equal(bad.json.details.field, 'url')
      assert.equal(host.services.db.get('SELECT COUNT(*) AS n FROM publications').n, pubsBefore)
    }
    const url = 'https://www.jianshu.com/p/t11-demo'
    const marked = await api('POST', '/publications/mark-published', { articleId, channelId: 'jianshu', url, note: '手工发布完成' })
    assert.equal(marked.status, 200, marked.text)
    const pub = marked.json.data.publication
    assert.equal(pub.channelId, 'jianshu')
    assert.equal(pub.status, 'manual_done')
    assert.equal(pub.targetUrl, url)
    assert.equal(String(pub.manualPublishedBy).includes('local'), true)
    assert.equal(typeof pub.publishedAt, 'number')
    assert.equal(typeof pub.confirmBy, 'string')
    assert.equal(host.services.articles.get(articleId).status, 'published')
    const evt = host.services.db.get("SELECT payload_json FROM events WHERE action = 'publication.manual_done' AND entity_id = ? ORDER BY rowid DESC LIMIT 1", pub.id)
    assert.ok(evt)
    assert.equal(JSON.parse(evt.payload_json).targetUrl, url)
    const evtCount = host.services.db.get("SELECT COUNT(*) AS n FROM events WHERE action = 'publication.manual_done'").n
    const repeat = await api('POST', '/publications/mark-published', { articleId, channelId: 'jianshu', url })
    assert.equal(repeat.status, 200, repeat.text)
    assert.equal(repeat.json.data.publication.id, pub.id)
    assert.equal(host.services.db.get('SELECT COUNT(*) AS n FROM publications').n, pubsBefore + 1)
    assert.equal(host.services.db.get("SELECT COUNT(*) AS n FROM events WHERE action = 'publication.manual_done'").n, evtCount, 'idempotent mark-published adds no event')
    const siteBackfill = await api('POST', '/publications/mark-published', { articleId, channelId: 'site-vitepress', url: 'https://example.com/a' })
    assert.equal(siteBackfill.status, 409)
    assert.equal(siteBackfill.json.code, 'capability_unavailable')

    // tasks only revise|content; ops rejected; revise task with channels/versions; links validate/events
    const ops = await api('POST', '/tasks', { type: 'ops', title: '运维任务' })
    assert.equal(ops.status, 400)
    const badLink = await api('POST', `/articles/${articleId}/links`, { kind: 'external', label: 'bad', url: 'ftp://example.com/x' })
    assert.equal(badLink.status, 400)
    const link = await api('POST', `/articles/${articleId}/links`, { kind: 'external', label: '简书文章', url })
    assert.equal(link.status, 200, link.text)
    assert.equal(link.json.data.kind, 'external')
    assert.equal(host.services.db.get("SELECT COUNT(*) AS n FROM events WHERE action = 'link.added'").n >= 1, true)
    const del = await api('POST', `/links/${link.json.data.id}/delete`, {})
    assert.equal(del.status, 200, del.text)
    assert.equal(host.services.db.get("SELECT COUNT(*) AS n FROM events WHERE action = 'link.removed'").n >= 1, true)

    // stale negative/positive: refresh new version marks manual_done stale; creates revise task with old/new versions + affected channels
    await host.services.yuqueSource // noop
    const refreshed = await api('POST', `/articles/${articleId}/yuque/refresh`, {})
    assert.equal(refreshed.status, 200, refreshed.text)
    const oldVersion = version
    const newVersion = refreshed.json.data.version
    assert.notEqual(newVersion.id, oldVersion.id)
    const stale = await api('GET', `/articles/${articleId}`)
    const stalePub = (stale.json.data.publications ?? []).find((p) => p.id === pub.id)
    assert.equal(stalePub.status, 'stale')
    const tasks = await api('GET', '/state')
    const revise = (tasks.json.data.tasks ?? []).find((t) => t.type === 'revise' && t.articleId === articleId)
    assert.ok(revise, 'revise task created')
    assert.equal(revise.fromVersionId, oldVersion.id)
    assert.equal(revise.relatedVersionId, newVersion.id)
    assert.equal(Array.isArray(revise.channelIds) && revise.channelIds.includes('jianshu'), true)

    // manual gate blocker: broken local image -> preflight manual block, prepare 422 no job/export, mark-published 422 no publication
    const broken = await createArticle(ctx, { title: '坏图文章', slug: 'broken-manual' })
    const pf = await api('POST', `/articles/${broken.articleId}/preflight`, { channelIds: ['jianshu'] })
    assert.equal(pf.status, 200, pf.text)
    const result = pf.json.data.results[0]
    assert.ok(result.checks.some((c) => c.id === 'manual.assets.unresolved' && c.blocks.includes('manual')))
    assert.equal(result.gateStatus.manual, false)
    const jobsBefore = host.services.db.get("SELECT COUNT(*) AS n FROM jobs WHERE type = 'manual-export.prepare'").n
    const blockedPrep = await api('POST', `/articles/${broken.articleId}/prepare`, { channelId: 'jianshu' })
    assert.equal(blockedPrep.status, 422, blockedPrep.text)
    assert.equal(blockedPrep.json.code, 'preflight_failed')
    assert.equal(host.services.db.get("SELECT COUNT(*) AS n FROM jobs WHERE type = 'manual-export.prepare'").n, jobsBefore)
    assert.equal(fs.existsSync(path.join(env.exportDir, 'jianshu', '2026-12-16-broken-manual')), false)
    const pubsCount = host.services.db.get('SELECT COUNT(*) AS n FROM publications').n
    const blockedMark = await api('POST', '/publications/mark-published', { articleId: broken.articleId, channelId: 'jianshu', url: 'https://www.jianshu.com/p/broken' })
    assert.equal(blockedMark.status, 422, blockedMark.text)
    assert.equal(blockedMark.json.code, 'preflight_failed')
    assert.equal(host.services.db.get('SELECT COUNT(*) AS n FROM publications').n, pubsCount)
  } finally {
    await host.close()
    fs.rmSync(root, { recursive: true, force: true })
  }
})
