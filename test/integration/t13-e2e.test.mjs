import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { execFileSync } from 'node:child_process'
import { createT5Host } from '../helpers/t5-fixtures.mjs'
import { createExec } from '../../src/host/domain/exec.js'

const SMALL_PNG = fs.readFileSync(new URL('../fixtures/wechat/images/small.png', import.meta.url))
const ORCA_FIXTURE = fs.readFileSync(new URL('../fixtures/e2e/orca-article.md', import.meta.url), 'utf8')
const TOKEN = 'SENTINEL_T13_E2E_TOKEN'

function makeSiteRepo(root) {
  const repo = path.join(root, 'blog')
  fs.mkdirSync(path.join(repo, 'scripts'), { recursive: true })
  fs.mkdirSync(path.join(repo, 'ai'), { recursive: true })
  fs.mkdirSync(path.join(repo, 'public', 'images'), { recursive: true })
  fs.mkdirSync(path.join(repo, 'docs'), { recursive: true })
  fs.mkdirSync(path.join(repo, 'node_modules', 'dep'), { recursive: true })
  fs.writeFileSync(path.join(repo, 'node_modules', 'dep', 'index.js'), 'module.exports = 1\n')
  fs.writeFileSync(path.join(repo, 'public', 'images', 'e2e.png'), SMALL_PNG)
  fs.writeFileSync(path.join(repo, 'docs', 'topic-pool.md'), '# 选题池\n\n| # | 选题 | 栏目 | 角度 | 状态 |\n|---|---|---|---|---|\n| 1 | E2E 选题 | AI 研发实践 | 端到端演练 | idea |\n')
  fs.writeFileSync(path.join(repo, '.gitignore'), 'node_modules\n.vitepress/\n')
  fs.writeFileSync(path.join(repo, 'package.json'), '{"name":"t13-site-fixture","private":true}\n')
  fs.writeFileSync(path.join(repo, 'scripts', 'review_article.mjs'), 'console.log(JSON.stringify({errors:[],warnings:[]}))\n')
  fs.writeFileSync(path.join(repo, 'scripts', 'sync_yuque.mjs'), `import fs from 'node:fs'\nimport path from 'node:path'\nconst cwd = process.cwd()\nfs.mkdirSync(path.join(cwd, 'ai'), { recursive: true })\nfs.mkdirSync(path.join(cwd, '.vitepress/dist/ai'), { recursive: true })\nfs.writeFileSync(path.join(cwd, 'ai/2026-12-16-e2e-demo.md'), '# e2e\\n')\nfs.writeFileSync(path.join(cwd, '.vitepress/dist/ai/2026-12-16-e2e-demo.html'), '<html>e2e</html>\\n')\nconsole.log('sync ok')\n`)
  const git = (...args) => execFileSync('git', args, { cwd: repo, encoding: 'utf8' })
  git('init', '-q'); git('config', 'user.email', 't13@example.test'); git('config', 'user.name', 'T13 Test'); git('add', '.'); git('commit', '-q', '-m', 'init')
  return { repo, git }
}

function makeFakeExec() {
  const real = createExec()
  const calls = []
  let deployCalls = 0
  return {
    calls,
    get deployCalls() { return deployCalls },
    async run(command, args, opts = {}) {
      const argsList = Array.isArray(args) ? args : []
      calls.push({ command, args: argsList, cwd: opts.cwd })
      if (argsList[0] === 'run' && argsList[1] === 'deploy') {
        deployCalls += 1
        return { exitCode: 0, stdout: 'fake e2e deploy ok', stderr: '', timedOut: false }
      }
      if (command === 'git' && argsList[0] === 'ls-remote') return { exitCode: 0, stdout: 'feedface1234\trefs/heads/master\n', stderr: '', timedOut: false }
      return real.run(command, argsList, opts)
    },
  }
}

test('T13 E2E drill: topic import -> article/doc refresh -> preflight -> site preview/Gate A/Gate B fake deploy/verify -> wechat export -> manual-export+mark-published -> source change refresh -> stale+revise task; Orca 53-char fixture baseline; real repo untouched', async () => {
  const root = fs.mkdtempSync(path.join('/tmp', 'pcw-t13-e2e-'))
  const { repo, git } = makeSiteRepo(root)
  const headBefore = git('rev-parse', 'HEAD').trim()
  const fake = makeFakeExec()
  let sourceBody = `---\nblog: true\nstatus: ready\ntopic: AI 研发实践\ndate: 2026-12-16\ndescription: E2E 摘要\n---\n\n# E2E 演示文章\n\n正文第一段：端到端演练。\n\n![样例图](/images/e2e.png)\n`
  const orcaTitleFixture = ORCA_FIXTURE.match(/^# (.+)$/m)[1].trim()
  const bodies = { 'E2E 演示文章': () => sourceBody, [orcaTitleFixture]: () => ORCA_FIXTURE }
  const fetchCalls = []
  const ctx = await createT5Host({
    useDefaultSiteAdapter: true,
    deps: { exec: fake },
    fetch: async (url) => {
      const u = String(url)
      fetchCalls.push(u)
      if (u.includes('example.test') || u.includes('verify')) return new Response('ok', { status: 200 })
      return new Response(SMALL_PNG, { status: 200, headers: { 'content-type': 'image/png' } })
    },
    config: { blogRepoDir: repo, siteBaseUrl: 'https://example.test', pagesRepoUrl: 'https://example.com/pages.git', previewTimeoutMs: 15000, deployTimeoutMs: 15000 },
    yuqueSource: { async fetchDocument({ article }) { const fn = bodies[article.title]; return { title: article.title, body: fn ? fn() : sourceBody, updated_at: '2026-12-16T08:00:00.000Z' } } },
  })
  const { host, api, env } = ctx
  try {
    await api('POST', '/credentials', { key: 'yuque.token', value: TOKEN })
    // 1) 选题导入 -> 文章创建关联 doc_id
    const imported = await api('POST', '/ideas/import', { path: 'docs/topic-pool.md' })
    assert.equal(imported.status, 200, imported.text)
    assert.ok((imported.json.data.imported ?? 0) >= 1, imported.text)
    const stateAfterImport = await api('GET', '/state')
    const ideas = stateAfterImport.json.data.ideas ?? []
    assert.ok(ideas.length >= 1)
    const ideaId = ideas[0].id
    const created = await api('POST', '/articles', { title: 'E2E 演示文章', slug: 'e2e-demo', yuqueDocId: '295429587', ideaId })
    assert.equal(created.status, 200, created.text)
    const articleId = created.json.data.id
    const refreshed = await api('POST', `/articles/${articleId}/yuque/refresh`, {})
    assert.equal(refreshed.status, 200, refreshed.text)
    const v1 = refreshed.json.data.version
    assert.equal(typeof v1.contentHash, 'string')
    // 2) 审校/预检 -> ready
    const outline = await api('POST', `/articles/${articleId}/status`, { to: 'outline', reason: 'e2e' })
    assert.equal(outline.status, 200, outline.text)
    const drafting = await api('POST', `/articles/${articleId}/status`, { to: 'drafting', reason: 'e2e' })
    assert.equal(drafting.status, 200, drafting.text)
    const pf = await api('POST', `/articles/${articleId}/preflight`, { advance: true })
    assert.equal(pf.status, 200, pf.text)
    assert.equal(pf.json.data.results.some((r) => r.channelId === 'wechat' && r.gateStatus.export === true), true)
    // 3) 站点临时 clone 预览 -> 请求 -> Gate A -> Gate B fake deploy -> verify
    const prepSite = await api('POST', `/articles/${articleId}/prepare`, { channelId: 'site-vitepress' })
    assert.equal(prepSite.status, 200, prepSite.text)
    const previewJob = await host.services.queue.waitForJob(prepSite.json.data.jobId, { timeoutMs: 15000 })
    assert.equal(previewJob.status, 'succeeded', previewJob.error)
    assert.equal(git('status', '--porcelain'), '', 'preview must not modify configured repo')
    assert.equal(git('rev-parse', 'HEAD').trim(), headBefore)
    const req = await api('POST', '/publications/request', { articleId, channelId: 'site-vitepress' })
    assert.equal(req.status, 200, req.text)
    const sitePubId = req.json.data.publication.id
    const cA = await api('POST', `/publications/${sitePubId}/confirm`, { gate: 'A', token: req.json.data.gateA.token })
    assert.equal(cA.status, 200, cA.text)
    const jobA = await host.services.queue.waitForJob(cA.json.data.job.id, { timeoutMs: 15000 })
    assert.equal(jobA.status, 'succeeded', jobA.error)
    const chB = await api('POST', `/publications/${sitePubId}/gate-b-challenge`, {})
    assert.equal(chB.status, 200, chB.text)
    const cB = await api('POST', `/publications/${sitePubId}/confirm`, { gate: 'B', token: chB.json.data.token })
    assert.equal(cB.status, 200, cB.text)
    const jobB = await host.services.queue.waitForJob(cB.json.data.job.id, { timeoutMs: 15000 })
    assert.equal(jobB.status, 'succeeded', jobB.error)
    const pubSite = await api('GET', `/publications/${sitePubId}`)
    assert.equal(pubSite.json.data.status, 'published')
    assert.equal(pubSite.json.data.deploySha, 'feedface1234')
    assert.equal(fake.deployCalls, 1)
    const verified = await api('POST', `/publications/${sitePubId}/verify`, {})
    assert.equal(verified.status, 200, verified.text)
    assert.equal(verified.json.data.publication.verifyHttpStatus, 200)
    // 4) 公众号渲染/封面/预检/导出/复制页
    const prepWechat = await api('POST', `/articles/${articleId}/prepare`, { channelId: 'wechat' })
    assert.equal(prepWechat.status, 200, prepWechat.text)
    const wechatJob = await host.services.queue.waitForJob(prepWechat.json.data.jobId, { timeoutMs: 20000 })
    assert.equal(wechatJob.status, 'succeeded', wechatJob.error)
    const wSummary = wechatJob.result.summary
    assert.ok(wSummary.copyPage && wSummary.copyPage.phoneWidth === 375)
    const wFiles = Array.isArray(wSummary.files) ? wSummary.files : Object.keys(wSummary.files ?? {})
    assert.ok(fs.existsSync(path.join(env.exportDir, 'wechat', '2026-12-16-e2e-demo', 'article.html')))
    // 5) manual-export + mark-published
    const prepManual = await api('POST', `/articles/${articleId}/prepare`, { channelId: 'jianshu' })
    assert.equal(prepManual.status, 200, prepManual.text)
    const manualJob = await host.services.queue.waitForJob(prepManual.json.data.jobId, { timeoutMs: 15000 })
    assert.equal(manualJob.status, 'succeeded', manualJob.error)
    const marked = await api('POST', '/publications/mark-published', { articleId, channelId: 'jianshu', url: 'https://www.jianshu.com/p/e2e-demo' })
    assert.equal(marked.status, 200, marked.text)
    assert.equal(marked.json.data.publication.status, 'manual_done')
    // 6) 修改正文（mock source）-> refresh -> stale -> revise 任务含 manual_done 渠道
    sourceBody = sourceBody.replace('正文第一段：端到端演练。', '正文第一段：端到端演练（已修订）。')
    const refreshed2 = await api('POST', `/articles/${articleId}/yuque/refresh`, {})
    assert.equal(refreshed2.status, 200, refreshed2.text)
    const v2 = refreshed2.json.data.version
    assert.notEqual(v2.id, v1.id)
    const detail = await api('GET', `/articles/${articleId}`)
    const pubs = detail.json.data.publications ?? []
    assert.ok(pubs.some((p) => p.channelId === 'site-vitepress' && p.status === 'stale'))
    assert.ok(pubs.some((p) => p.channelId === 'jianshu' && p.status === 'stale'))
    assert.equal(detail.json.data.status, 'needs_revision')
    const revise = host.services.db.get("SELECT * FROM tasks WHERE type = 'revise' AND article_id = ? ORDER BY rowid DESC LIMIT 1", articleId)
    assert.ok(revise)
    assert.equal(revise.from_version_id, v1.id)
    assert.equal(revise.related_version_id, v2.id)
    const channels = JSON.parse(revise.channel_ids_json)
    assert.ok(channels.includes('jianshu') && channels.includes('site-vitepress'))
    // 7) Orca 样例（只读 fixture）+ 53 字标题基线预检/公众号导出
    const orcaCreate = await api('POST', '/articles', { title: orcaTitleFixture, slug: 'orca-sample', yuqueDocId: '295429588' })
    assert.equal(orcaCreate.status, 200, orcaCreate.text)
    const orcaId = orcaCreate.json.data.id
    const orcaRefresh = await api('POST', `/articles/${orcaId}/yuque/refresh`, {})
    assert.equal(orcaRefresh.status, 200, orcaRefresh.text)
    const orcaPf = await api('POST', `/articles/${orcaId}/preflight`, { channelIds: ['wechat'] })
    assert.equal(orcaPf.status, 200, orcaPf.text)
    const orcaW = orcaPf.json.data.results[0]
    assert.equal(orcaW.gateStatus.export, true)
    assert.equal(orcaW.gateStatus.manual, true)
    assert.equal(orcaW.gateStatus.draft_push, false)
    const orcaTitle = host.services.articles.get(orcaId).title
    assert.ok(Array.from(orcaTitle).length > 32)
    // 8) 真实配置仓库（测试用临时 git repo）仅在 Gate A 被写入；真实环境/真实仓库未触碰
    assert.notEqual(git('status', '--porcelain'), '')
    assert.equal(fetchCalls.some((u) => u.includes('cdn.nlark.com')), false)
    assert.equal(fs.existsSync(path.join(env.dataDir, 'secrets.json')), true)
  } finally {
    await host.close()
    fs.rmSync(root, { recursive: true, force: true })
  }
})
