import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { execFileSync } from 'node:child_process'
import { createT5Host } from '../helpers/t5-fixtures.mjs'
import { createExec } from '../../src/host/domain/exec.js'

const TOKEN = 'SENTINEL_T12_GATE_TOKEN'
const MANUAL_BODY = '---\nblog: true\nstatus: ready\ntopic: Agent 工程\ndate: 2026-12-16\n---\n\n# 工具门禁\n\n正文\n\n![远程404](https://cdn.nlark.com/yuque/qa-missing.png)\n'
const CLEAN_MANUAL_BODY = '---\nblog: true\nstatus: ready\ntopic: Agent 工程\ndate: 2026-12-16\n---\n\n# 干净手工\n\n正文无图\n'
const SITE_BODY = '---\nblog: true\nstatus: ready\ntopic: Agent 工程\ndate: 2026-12-16\n---\n\n# 工具站点\n\n正文\n'

function sourceMap(map) {
  return { async fetchDocument({ article }) { return { title: article.title, body: map[article.title] ?? SITE_BODY, updated_at: '2026-12-16T08:00:00.000Z' } } }
}
function makeSiteRepo(root) {
  const repo = path.join(root, 'site')
  fs.mkdirSync(path.join(repo, 'scripts'), { recursive: true })
  fs.mkdirSync(path.join(repo, 'ai'), { recursive: true })
  fs.mkdirSync(path.join(repo, 'node_modules', 'dep'), { recursive: true })
  fs.writeFileSync(path.join(repo, 'node_modules', 'dep', 'index.js'), 'module.exports = 1\n')
  fs.writeFileSync(path.join(repo, '.gitignore'), 'node_modules\n.vitepress/\n')
  fs.writeFileSync(path.join(repo, 'package.json'), '{"name":"t12-site-fixture","private":true}\n')
  fs.writeFileSync(path.join(repo, 'scripts', 'review_article.mjs'), 'console.log(JSON.stringify({errors:[],warnings:[]}))\n')
  fs.writeFileSync(path.join(repo, 'scripts', 'sync_yuque.mjs'), `import fs from 'node:fs'\nimport path from 'node:path'\nconst cwd = process.cwd()\nfs.mkdirSync(path.join(cwd, 'ai'), { recursive: true })\nfs.mkdirSync(path.join(cwd, '.vitepress/dist/ai'), { recursive: true })\nfs.writeFileSync(path.join(cwd, 'ai/2026-12-16-demo.md'), '# demo\\n')\nfs.writeFileSync(path.join(cwd, '.vitepress/dist/ai/2026-12-16-demo.html'), '<html>demo</html>\\n')\nconsole.log('sync ok')\n`)
  const git = (...args) => execFileSync('git', args, { cwd: repo, encoding: 'utf8' })
  git('init', '-q'); git('config', 'user.email', 't12@example.test'); git('config', 'user.name', 'T12 Test'); git('add', '.'); git('commit', '-q', '-m', 'init')
  return { repo, git }
}
async function createArticle(ctx, { title, slug }) {
  const created = await ctx.api('POST', '/articles', { title, slug, yuqueDocId: '295429587' })
  assert.equal(created.status, 200, created.text)
  const id = created.json.data.id
  const refreshed = await ctx.api('POST', `/articles/${id}/yuque/refresh`, {})
  assert.equal(refreshed.status, 200, refreshed.text)
  return { articleId: id, version: refreshed.json.data.version }
}

test('T12 BUG-20261217-10: content_prepare_channel manual resolves remote images (404 -> preflight_failed, no job/export); content_request_publish site binds preview repo state (dirty repo -> preview_required, no publication/token; clean -> pending no token)', async () => {
  const root = fs.mkdtempSync(path.join('/tmp', 'pcw-t12-gates-'))
  const { repo } = makeSiteRepo(root)
  const fake = { async run(...args) { return createExec().run(...args) } }
  const fetchCalls = []
  const ctx = await createT5Host({
    useDefaultSiteAdapter: true,
    deps: { exec: fake },
    fetch: async (url) => { fetchCalls.push(String(url)); return new Response('missing', { status: 404 }) },
    config: { blogRepoDir: repo, siteBaseUrl: 'https://example.test', previewTimeoutMs: 15000 },
    yuqueSource: sourceMap({ '工具门禁': MANUAL_BODY, '工具站点': SITE_BODY, '干净手工': CLEAN_MANUAL_BODY }),
  })
  const { host, api, env } = ctx
  try {
    const cred = await api('POST', '/credentials', { key: 'yuque.token', value: TOKEN })
    assert.equal(cred.status, 200)
    // (a) manual channel remote 404: tool must match HTTP 422 preflight_failed and enqueue no job/export
    const manual = await createArticle(ctx, { title: '工具门禁', slug: 'tool-manual' })
    const toolRes = host.workbench.tools.find((tool) => tool.name === 'content_prepare_channel')
    assert.ok(toolRes)
    await assert.rejects(() => toolRes.execute({ articleId: manual.articleId, channelId: 'jianshu' }), (error) => {
      assert.equal(error.code, 'preflight_failed')
      assert.ok(Array.isArray(error.details?.checks) && error.details.checks.some((c) => c.id === 'manual.assets.unresolved'))
      return true
    })
    assert.equal(host.services.db.get("SELECT COUNT(*) AS n FROM jobs WHERE type = 'manual-export.prepare'").n, 0, 'tool must not enqueue manual job on 404 image')
    assert.equal(fs.existsSync(path.join(env.exportDir, 'jianshu', '2026-12-16-tool-manual')), false)
    const failAudit = host.services.db.get("SELECT payload_json FROM events WHERE action = 'tool.invoked' AND entity_id = 'content_prepare_channel' ORDER BY rowid DESC LIMIT 1")
    assert.ok(failAudit)
    const failPayload = JSON.parse(failAudit.payload_json)
    assert.equal(failPayload.ok, false)
    assert.equal(failPayload.code, 'preflight_failed')
    assert.equal(failPayload.tool, 'content_prepare_channel')
    const httpPrep = await api('POST', `/articles/${manual.articleId}/prepare`, { channelId: 'jianshu' })
    assert.equal(httpPrep.status, 422)
    assert.equal(httpPrep.json.code, 'preflight_failed')
    assert.equal(host.services.db.get("SELECT COUNT(*) AS n FROM jobs WHERE type = 'manual-export.prepare'").n, 0)

    // clean manual channel tool prepare succeeds and enqueues job; audit ok=true
    const clean = await createArticle(ctx, { title: '干净手工', slug: 'clean-manual' })
    const cleanRes = await toolRes.execute({ articleId: clean.articleId, channelId: 'generic' })
    assert.equal(cleanRes.ok, true)
    assert.equal(cleanRes.jobType, 'manual-export.prepare')
    const cleanJob = await host.services.queue.waitForJob(cleanRes.jobId, { timeoutMs: 15000 })
    assert.equal(cleanJob.status, 'succeeded', cleanJob.error)
    assert.ok(fs.existsSync(path.join(env.exportDir, 'generic', '2026-12-16-clean-manual', 'article.md')))
    const okAudit = host.services.db.get("SELECT payload_json FROM events WHERE action = 'tool.invoked' AND entity_id = 'content_prepare_channel' ORDER BY rowid DESC LIMIT 1")
    assert.equal(JSON.parse(okAudit.payload_json).ok, true)

    // (b) site tool request publish: preview succeeds; dirty repo -> tool preview_required, no publication/confirm tokens; clean restore -> pending no token
    const site = await createArticle(ctx, { title: '工具站点', slug: 'demo' })
    const prep = await api('POST', `/articles/${site.articleId}/prepare`, { channelId: 'site-vitepress' })
    assert.equal(prep.status, 200, prep.text)
    const pj = await host.services.queue.waitForJob(prep.json.data.jobId, { timeoutMs: 15000 })
    assert.equal(pj.status, 'succeeded', pj.error)
    const requestTool = host.workbench.tools.find((tool) => tool.name === 'content_request_publish')
    assert.ok(requestTool)
    fs.writeFileSync(path.join(repo, 'qa-drift.tmp'), 'drift')
    await assert.rejects(() => requestTool.execute({ articleId: site.articleId, channelId: 'site-vitepress' }), (error) => {
      assert.equal(error.code, 'preview_required')
      return true
    })
    assert.equal(host.services.db.get('SELECT COUNT(*) AS n FROM publications').n, 0, 'tool must not create pending publication when repo drifted')
    assert.equal(host.services.db.get('SELECT COUNT(*) AS n FROM confirm_tokens').n, 0)
    assert.equal(host.services.db.get("SELECT COUNT(*) AS n FROM events WHERE action = 'publication.requested'").n, 0)
    const reqAudit = host.services.db.get("SELECT payload_json FROM events WHERE action = 'tool.invoked' AND entity_id = 'content_request_publish' ORDER BY rowid DESC LIMIT 1")
    assert.ok(reqAudit)
    assert.equal(JSON.parse(reqAudit.payload_json).ok, false)
    assert.equal(JSON.parse(reqAudit.payload_json).code, 'preview_required')
    const httpReq = await api('POST', '/publications/request', { articleId: site.articleId, channelId: 'site-vitepress' })
    assert.equal(httpReq.status, 409)
    assert.equal(httpReq.json.code, 'preview_required')
    fs.rmSync(path.join(repo, 'qa-drift.tmp'))
    const okTool = await requestTool.execute({ articleId: site.articleId, channelId: 'site-vitepress' })
    assert.equal(okTool.ok, true)
    assert.equal(okTool.publication.status, 'pending')
    assert.equal(JSON.stringify(okTool).includes('token'), false, 'tool result must not include confirm token')
    assert.equal(host.services.db.get('SELECT COUNT(*) AS n FROM confirm_tokens').n, 0)
    assert.equal(host.services.db.get('SELECT COUNT(*) AS n FROM publications').n, 1)
    const cleanReqAudit = host.services.db.get("SELECT payload_json FROM events WHERE action = 'tool.invoked' AND entity_id = 'content_request_publish' ORDER BY rowid DESC LIMIT 1")
    assert.equal(JSON.parse(cleanReqAudit.payload_json).ok, true)
  } finally {
    await host.close()
    fs.rmSync(root, { recursive: true, force: true })
  }
})
