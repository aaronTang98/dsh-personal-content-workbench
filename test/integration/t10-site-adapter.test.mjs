import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { execFileSync } from 'node:child_process'
import { createT5Host } from '../helpers/t5-fixtures.mjs'
import { createExec } from '../../src/host/domain/exec.js'
import { createSiteVitepressAdapter } from '../../src/host/channels/site-vitepress/adapter.js'

const REAL_BLOG = process.env.PCW_REAL_BLOG_REPO ?? '/Users/tanglei/github-blog-workspace/vitepress-blog'
const TOKEN = 'SENTINEL_T10_YUQUE_TOKEN'

function makeRepo(root, { fail = false } = {}) {
  const repo = path.join(root, 'site-repo')
  fs.mkdirSync(path.join(repo, 'scripts'), { recursive: true })
  fs.mkdirSync(path.join(repo, 'ai'), { recursive: true })
  fs.mkdirSync(path.join(repo, 'node_modules', 'dep'), { recursive: true })
  fs.writeFileSync(path.join(repo, 'node_modules', 'dep', 'index.js'), 'module.exports = 1\n')
  fs.writeFileSync(path.join(repo, '.gitignore'), 'node_modules\n.vitepress/\n')
  fs.writeFileSync(path.join(repo, 'package.json'), JSON.stringify({ name: 't10-site-fixture', private: true, scripts: { build: 'node -e "console.log(1)"', deploy: 'node -e "console.log(1)"' } }, null, 2) + '\n')
  fs.writeFileSync(path.join(repo, 'scripts', 'review_article.mjs'), 'console.log(JSON.stringify({ errors: [], warnings: [] }))\n')
  fs.writeFileSync(path.join(repo, 'scripts', 'sync_yuque.mjs'), `import fs from 'node:fs'
import path from 'node:path'
const cwd = process.cwd()
if (fs.existsSync('.fail-sync')) { console.error('sync failed fixture'); process.exit(3) }
if (!process.argv.includes('--doc') || !process.argv.includes('--strict') || !process.argv.includes('--review') || !process.argv.includes('--write') || !process.argv.includes('--force') || !process.argv.includes('--build')) { console.error('bad args'); process.exit(2) }
fs.mkdirSync(path.join(cwd, 'ai'), { recursive: true })
fs.mkdirSync(path.join(cwd, '.vitepress/dist/ai'), { recursive: true })
fs.writeFileSync(path.join(cwd, 'ai/2026-12-16-demo.md'), '---\\ntitle: x\\n---\\n\\n# demo\\n')
fs.writeFileSync(path.join(cwd, '.vitepress/dist/ai/2026-12-16-demo.html'), '<html>demo</html>\\n')
console.log('sync ok')
console.log('TOKEN_PROBE=' + (process.env.YUQUE_TOKEN ?? ''))
console.log(JSON.stringify({ errors: [], warnings: ['fixture-warning', 'token-echo ' + (process.env.YUQUE_TOKEN ?? '')] }))
console.error('fixture stderr line')
`)
  if (fail) fs.writeFileSync(path.join(repo, '.fail-sync'), '1')
  const git = (...args) => execFileSync('git', args, { cwd: repo, encoding: 'utf8' })
  git('init', '-q')
  git('config', 'user.email', 't10@example.test')
  git('config', 'user.name', 'T10 Test')
  git('add', '.')
  git('commit', '-q', '-m', 'fixture init')
  return { repo, git }
}

function makeFakeExec({ failGateA = false, failDeploy = false, timeoutDeploy = false, remoteSha = 'deadbeef1234' } = {}) {
  const real = createExec()
  const calls = []
  let syncCalls = 0
  let deployCalls = 0
  return {
    calls,
    get syncCalls() { return syncCalls },
    get deployCalls() { return deployCalls },
    async run(command, args, opts = {}) {
      const argsList = Array.isArray(args) ? args : []
      calls.push({ command, args: argsList, cwd: opts.cwd, env: opts.env ? { ...opts.env } : null })
      if (argsList[0] === 'run' && argsList[1] === 'deploy') {
        deployCalls += 1
        if (timeoutDeploy) return { exitCode: null, stdout: '', stderr: '', timedOut: true }
        if (failDeploy) return { exitCode: 1, stdout: '', stderr: 'deploy boom', timedOut: false }
        return { exitCode: 0, stdout: 'fake deploy ok', stderr: '', timedOut: false }
      }
      if (command === 'git' && argsList[0] === 'ls-remote') {
        return { exitCode: 0, stdout: `${remoteSha}\trefs/heads/master\n`, stderr: '', timedOut: false }
      }
      if (String(command).endsWith('node') || command === process.execPath) {
        if (argsList[0] === 'scripts/sync_yuque.mjs') {
          syncCalls += 1
          if (failGateA && syncCalls >= 2) return { exitCode: 1, stdout: '', stderr: 'gateA sync boom', timedOut: false }
        }
      }
      return real.run(command, argsList, opts)
    },
  }
}

function sourceFor(body) {
  return { async fetchDocument({ article }) { return { title: article.title, body, updated_at: '2026-12-16T08:00:00.000Z' } } }
}
const BODY = '---\nblog: true\nstatus: ready\ntopic: Agent 工程\ndate: 2026-12-16\n---\n\n# 站点测试文章\n\n正文内容\n'

function jobLog(ctx, job) {
  const rel = job?.logPath ?? `logs/jobs/${job.id}.log`
  return fs.readFileSync(path.join(ctx.env.dataDir, rel), 'utf8')
}

async function createSiteArticle(ctx, { ready = false } = {}) {
  const { api } = ctx
  const created = await api('POST', '/articles', { title: '站点测试文章', slug: 'demo', yuqueDocId: '295429587' })
  assert.equal(created.status, 200, created.text)
  const articleId = created.json.data.id
  const refreshed = await api('POST', `/articles/${articleId}/yuque/refresh`, {})
  assert.equal(refreshed.status, 200, refreshed.text)
  if (ready) {
    const drafting = await api('POST', `/articles/${articleId}/status`, { to: 'drafting', reason: 'test' })
    assert.equal(drafting.status, 200, drafting.text)
    const pf = await api('POST', `/articles/${articleId}/preflight`, { advance: true })
    assert.equal(pf.status, 200, pf.text)
  }
  return { articleId, version: refreshed.json.data.version }
}

test('T10 site adapter: preview temp clone real repo untouched; Gate A real configured repo sync/build; Gate B fake deploy + ls-remote + verify; minimal env token; health', async () => {
  const root = fs.mkdtempSync(path.join('/tmp', 'pcw-t10-site-'))
  const { repo, git } = makeRepo(root)
  const realHead = git('rev-parse', 'HEAD').trim()
  const fakeNpm = path.join(root, 'fake-npm')
  fs.writeFileSync(fakeNpm, '#!/bin/sh\necho 10.0.0\n')
  fs.chmodSync(fakeNpm, 0o755)
  const fake = makeFakeExec()
  process.env.PCW_T10_EXTRA_SECRET = 'SHOULD_NOT_LEAK'
  const fetchCalls = []
  const ctx = await createT5Host({
    useDefaultSiteAdapter: true,
    deps: { exec: fake },
    fetch: async (url) => { fetchCalls.push(String(url)); return new Response('ok', { status: 200 }) },
    config: { blogRepoDir: repo, siteBaseUrl: 'https://example.test', pagesRepoUrl: 'https://example.com/pages.git', previewTimeoutMs: 15000, deployTimeoutMs: 15000, npmPath: fakeNpm },
    yuqueSource: sourceFor(BODY),
  })
  const { host, api, env } = ctx
  try {
    const cred = await api('POST', '/credentials', { key: 'yuque.token', value: TOKEN })
    assert.equal(cred.status, 200)
    const { articleId, version } = await createSiteArticle(ctx, { ready: true })
    // preview prepare: temp clone only; real repo untouched & clean; sync/env recorded
    const prep = await api('POST', `/articles/${articleId}/prepare`, { channelId: 'site-vitepress' })
    assert.equal(prep.status, 200, prep.text)
    const previewJob = await host.services.queue.waitForJob(prep.json.data.jobId, { timeoutMs: 15000 })
    assert.equal(previewJob.status, 'succeeded', previewJob.error)
    assert.equal(previewJob.result.summary.preview, true)
    assert.equal(previewJob.result.summary.versionId, version.id)
    assert.equal(previewJob.result.summary.contentHash, version.contentHash)
    assert.ok(previewJob.result.summary.changedFiles.includes('ai/2026-12-16-demo.md'))
    assert.ok(previewJob.result.summary.artifactPaths.includes('.vitepress/dist/ai/2026-12-16-demo.html'))
    assert.equal(previewJob.result.summary.review.ok, true)
    assert.equal(previewJob.result.summary.review.warnings[0], 'fixture-warning')
    assert.equal(JSON.stringify(previewJob.result.summary.review).includes(TOKEN), false, 'token redacted from review findings')
    assert.equal(JSON.stringify(host.services.db.query('SELECT * FROM jobs')).includes(TOKEN), false, 'token must not leak into jobs DB')
    assert.equal(JSON.stringify(host.services.db.query('SELECT * FROM events')).includes(TOKEN), false, 'token must not leak into events DB')
    const previewLog = jobLog(ctx, previewJob)
    assert.match(previewLog, /fixture-warning|TOKEN_PROBE=/)
    assert.match(previewLog, /fixture stderr line/)
    assert.equal(previewLog.includes(TOKEN), false, 'token must be redacted from job log')
    assert.ok(previewLog.length > 397, 'job log must include child output')
    assert.equal(git('status', '--porcelain'), '', 'real configured repo must stay clean after preview')
    assert.equal(git('rev-parse', 'HEAD').trim(), realHead)
    assert.equal(fs.readdirSync(path.join(env.dataDir, 'tmp')).filter((n) => n.startsWith('site-preview-')).length, 0, 'preview temp dir cleaned')
    const artifacts = host.services.artifacts.list({ articleId, channelId: 'site-vitepress' })
    assert.ok(artifacts.some((a) => a.kind === 'site_preview'))
    const previewSync = fake.calls.find((c) => c.args?.[0] === 'scripts/sync_yuque.mjs')
    assert.ok(previewSync)
    assert.ok(previewSync.cwd.includes('site-preview-'), 'preview sync runs in temp clone')
    assert.deepEqual(Object.keys(previewSync.env).sort(), ['HOME', 'PATH', 'YUQUE_TOKEN'])
    assert.equal(previewSync.env.YUQUE_TOKEN, TOKEN)
    assert.equal(Object.values(previewSync.env).includes('SHOULD_NOT_LEAK'), false)
    assert.equal(previewSync.env.PCW_T10_EXTRA_SECRET, undefined)
    assert.deepEqual(previewSync.args, ['scripts/sync_yuque.mjs', '--doc', '295429587', '--strict', '--review', '--write', '--force', '--build'])

    // preview repo-state binding: untracked/tracked changes or new commit make preview stale -> 409 preview_required
    assert.equal(previewJob.result.summary.repoHeadBefore, realHead)
    assert.equal(previewJob.result.summary.repoDirtyBefore, false)
    assert.deepEqual(previewJob.result.summary.repoStatusBefore, [])
    fs.writeFileSync(path.join(repo, 'dirty.tmp'), 'x')
    const staleReqDirty = await api('POST', '/publications/request', { articleId, channelId: 'site-vitepress' })
    assert.equal(staleReqDirty.status, 409, staleReqDirty.text)
    assert.equal(staleReqDirty.json.code, 'preview_required')
    fs.rmSync(path.join(repo, 'dirty.tmp'))
    git('commit', '--allow-empty', '-m', 'repo drift commit')
    const staleReqCommit = await api('POST', '/publications/request', { articleId, channelId: 'site-vitepress' })
    assert.equal(staleReqCommit.status, 409, staleReqCommit.text)
    assert.equal(staleReqCommit.json.code, 'preview_required')
    git('reset', '--hard', realHead)
    assert.equal(git('status', '--porcelain'), '')
    // request publication -> preview evidence matches; Gate A runs real sync/build in configured repo
    const requested = await api('POST', '/publications/request', { articleId, channelId: 'site-vitepress' })
    assert.equal(requested.status, 200, requested.text)
    const pubId = requested.json.data.publication.id
    const tokenA = requested.json.data.gateA.token
    // publish pending but repo changes before challenge/confirm -> 409 preview_required, no sync job, token not consumed
    fs.writeFileSync(path.join(repo, 'dirty2.tmp'), 'y')
    const staleChallenge = await api('POST', `/publications/${pubId}/gate-a-challenge`, {})
    assert.equal(staleChallenge.status, 409, staleChallenge.text)
    assert.equal(staleChallenge.json.code, 'preview_required')
    const staleConfirm = await api('POST', `/publications/${pubId}/confirm`, { gate: 'A', token: tokenA })
    assert.equal(staleConfirm.status, 409, staleConfirm.text)
    assert.equal(staleConfirm.json.code, 'preview_required')
    assert.equal(host.services.db.get("SELECT COUNT(*) AS n FROM jobs WHERE type = 'site.sync_build'").n, 0)
    fs.rmSync(path.join(repo, 'dirty2.tmp'))
    const confirmA = await api('POST', `/publications/${pubId}/confirm`, { gate: 'A', token: tokenA })
    assert.equal(confirmA.status, 200, confirmA.text)
    assert.equal(confirmA.json.data.job.type, 'site.sync_build')
    const jobA = await host.services.queue.waitForJob(confirmA.json.data.job.id, { timeoutMs: 15000 })
    assert.equal(jobA.status, 'succeeded', jobA.error)
    const gateALog = jobLog(ctx, jobA)
    assert.match(gateALog, /fixture-warning|TOKEN_PROBE=/)
    assert.match(gateALog, /fixture stderr line/)
    assert.equal(gateALog.includes(TOKEN), false, 'token redacted in Gate A log')
    assert.equal(JSON.stringify(host.services.db.query('SELECT * FROM jobs')).includes(TOKEN), false, 'token must not leak into jobs DB after Gate A')
    assert.equal(JSON.stringify(host.services.db.query('SELECT * FROM events')).includes(TOKEN), false, 'token must not leak into events DB after Gate A')
    const afterA = await api('GET', `/publications/${pubId}`)
    assert.equal(afterA.json.data.status, 'pending')
    assert.ok(afterA.json.data.gateAResult)
    assert.equal(afterA.json.data.gateAResult.contentHash, version.contentHash)
    assert.equal(afterA.json.data.gateAResult.commitBefore, realHead)
    assert.ok(afterA.json.data.gateAResult.changedFiles.includes('ai/2026-12-16-demo.md'))
    assert.ok(afterA.json.data.gateAResult.artifactPaths.includes('.vitepress/dist/ai/2026-12-16-demo.html'))
    assert.equal(afterA.json.data.gateAResult.review.ok, true)
    assert.ok(fs.existsSync(path.join(repo, 'ai/2026-12-16-demo.md')), 'Gate A writes configured repo (temp fixture here)')
    assert.ok(fs.existsSync(path.join(repo, '.vitepress/dist/ai/2026-12-16-demo.html')))
    assert.notEqual(git('status', '--porcelain'), '', 'Gate A leaves temp fixture repo changed (safe temp)')
    const gateASync = fake.calls.filter((c) => c.args?.[0] === 'scripts/sync_yuque.mjs')[1]
    assert.ok(gateASync)
    assert.equal(gateASync.cwd, repo)
    assert.deepEqual(Object.keys(gateASync.env).sort(), ['HOME', 'PATH', 'YUQUE_TOKEN'])

    // Gate B challenge/confirm -> fake deploy runner; publish result + ls-remote deploy sha; token not in deploy env
    const challenge = await api('POST', `/publications/${pubId}/gate-b-challenge`, {})
    assert.equal(challenge.status, 200, challenge.text)
    assert.equal(typeof challenge.json.data.buildEvidenceHash, 'string')
    const confirmB = await api('POST', `/publications/${pubId}/confirm`, { gate: 'B', token: challenge.json.data.token })
    assert.equal(confirmB.status, 200, confirmB.text)
    assert.equal(confirmB.json.data.job.type, 'site.deploy')
    const jobB = await host.services.queue.waitForJob(confirmB.json.data.job.id, { timeoutMs: 15000 })
    assert.equal(jobB.status, 'succeeded', jobB.error)
    const deployLog = jobLog(ctx, jobB)
    assert.match(deployLog, /fake deploy ok/, 'deploy stdout captured in job log')
    const afterB = await api('GET', `/publications/${pubId}`)
    assert.equal(afterB.json.data.status, 'published')
    assert.equal(afterB.json.data.targetUrl, 'https://example.test/ai/2026-12-16-demo.html')
    assert.equal(afterB.json.data.deploySha, 'deadbeef1234')
    assert.equal(fake.deployCalls, 1)
    const deployCall = fake.calls.find((c) => c.args?.[0] === 'run' && c.args?.[1] === 'deploy')
    assert.equal(deployCall.command, fakeNpm, 'default deploy command uses npmPath')
    assert.ok(deployCall)
    assert.equal(deployCall.cwd, repo)
    assert.deepEqual(deployCall.args, ['run', 'deploy'])
    assert.deepEqual(Object.keys(deployCall.env).sort(), ['HOME', 'PATH'], 'deploy minimal env must not include token/extra')
    const lsCall = fake.calls.find((c) => c.command === 'git' && c.args?.[0] === 'ls-remote')
    assert.ok(lsCall)
    assert.equal(lsCall.args[1], 'https://example.com/pages.git')
    assert.equal(fake.calls.some((c) => c.command === 'git' && ['push', 'fetch', 'pull'].includes(c.args?.[0])), false)
    assert.equal(afterB.json.data.article?.status ?? host.services.articles.get(articleId).status, 'published')

    // verify route uses injected fetch 200 -> verifyHttpStatus 200 + event
    const verified = await api('POST', `/publications/${pubId}/verify`, {})
    assert.equal(verified.status, 200, verified.text)
    assert.equal(verified.json.data.publication.verifyHttpStatus, 200)
    assert.ok(fetchCalls.includes('https://example.test/ai/2026-12-16-demo.html'))
    assert.equal(host.services.db.query("SELECT * FROM events WHERE action = 'publication.verified'").length >= 1, true)
    // health read-only local + remote ls-remote; clean repo check is on temp repo (now dirty from Gate A) -> warning; missing repo host tested separately
    const health = await api('GET', '/channels/site-vitepress/health?remote=1')
    assert.equal(health.status, 200, health.text)
    assert.equal(health.json.data.healthy, true)
    assert.ok(health.json.data.checks.some((c) => c.id === 'site.repo.exists' || c.id === 'site.repo.dirty' || c.id === 'site.repo.clean'))
    assert.ok(health.json.data.checks.some((c) => c.id === 'site.remote.reachable'))
    assert.equal(health.json.data.checks.some((c) => c.id === 'site.node.unavailable'), false)
    assert.equal(health.json.data.checks.some((c) => c.id === 'site.npm.unavailable'), false)
    assert.equal(fake.calls.some((c) => c.command === 'git' && ['push', 'fetch', 'pull'].includes(c.args?.[0])), false)
  } finally {
    delete process.env.PCW_T10_EXTRA_SECRET
    await host.close()
    fs.rmSync(root, { recursive: true, force: true })
  }
})

test('T10 negatives: yuque_sync:false blocks preflight/prepare/request; preview failure no artifacts/clean real repo; Gate A failure publication failed no retry; Gate B deploy failure/timeout no retry & outcomeUnknown; health missing repo', async () => {
  const root = fs.mkdtempSync(path.join('/tmp', 'pcw-t10-neg-'))
  try {
    // yuque_sync:false protection
    const ctxSync = await createT5Host({
      useDefaultSiteAdapter: true,
      deps: { exec: makeFakeExec() },
      config: { blogRepoDir: makeRepo(path.join(root, 'y1')).repo, siteBaseUrl: 'https://example.test', previewTimeoutMs: 15000 },
      yuqueSource: sourceFor('---\nblog: true\nstatus: ready\ntopic: Agent 工程\ndate: 2026-12-16\nyuque_sync: false\n---\n\n# 不覆盖\n\n正文\n'),
    })
    try {
      const { articleId } = await createSiteArticle(ctxSync)
      const pf = await ctxSync.api('POST', `/articles/${articleId}/preflight`, { channelIds: ['site-vitepress'] })
      assert.equal(pf.status, 200)
      assert.ok(pf.json.data.results[0].checks.some((c) => c.id === 'site.meta.yuque_sync_false' && c.blocks.includes('site')))
      assert.equal(pf.json.data.results[0].gateStatus.site, false)
      const prep = await ctxSync.api('POST', `/articles/${articleId}/prepare`, { channelId: 'site-vitepress' })
      assert.equal(prep.status, 422)
      assert.equal(prep.json.code, 'preflight_failed')
      const req = await ctxSync.api('POST', '/publications/request', { articleId, channelId: 'site-vitepress' })
      assert.equal(req.status, 422)
      assert.equal(ctxSync.host.services.db.get("SELECT COUNT(*) AS n FROM jobs WHERE type = 'site.preview_build'").n, 0)
    } finally { await ctxSync.host.close() }

    // preview failure on failing fixture repo: job failed, no artifacts, temp cleaned, repo untouched
    const failRepo = makeRepo(path.join(root, 'y2'), { fail: true })
    const head2 = failRepo.git('rev-parse', 'HEAD').trim()
    const ctxFail = await createT5Host({
      useDefaultSiteAdapter: true,
      deps: { exec: makeFakeExec() },
      config: { blogRepoDir: failRepo.repo, siteBaseUrl: 'https://example.test', previewTimeoutMs: 15000 },
      yuqueSource: sourceFor(BODY),
    })
    try {
      await ctxFail.api('POST', '/credentials', { key: 'yuque.token', value: TOKEN })
      const { articleId } = await createSiteArticle(ctxFail)
      const prep = await ctxFail.api('POST', `/articles/${articleId}/prepare`, { channelId: 'site-vitepress' })
      assert.equal(prep.status, 200, prep.text)
      const job = await ctxFail.host.services.queue.waitForJob(prep.json.data.jobId, { timeoutMs: 15000 })
      assert.equal(job.status, 'failed')
      assert.match(String(job.error), /站点命令失败|sync_build|失败/)
      const failLog = jobLog(ctxFail, job)
      assert.match(failLog, /sync failed fixture/, 'failed preview job log must include child stderr')
      assert.equal(ctxFail.host.services.artifacts.list({ articleId, channelId: 'site-vitepress' }).length, 0)
      assert.equal(failRepo.git('status', '--porcelain'), '')
      assert.equal(failRepo.git('rev-parse', 'HEAD').trim(), head2)
      assert.equal(fs.readdirSync(path.join(ctxFail.env.dataDir, 'tmp')).filter((n) => n.startsWith('site-preview-')).length, 0)
    } finally { await ctxFail.host.close() }

    // Gate A failure: preview succeeds (call 1), Gate A sync fails (call 2) -> publication failed, no auto retry
    const repoA = makeRepo(path.join(root, 'y3'))
    const fakeA = makeFakeExec({ failGateA: true })
    const ctxA = await createT5Host({
      useDefaultSiteAdapter: true,
      deps: { exec: fakeA },
      config: { blogRepoDir: repoA.repo, siteBaseUrl: 'https://example.test', previewTimeoutMs: 15000, deployTimeoutMs: 15000 },
      yuqueSource: sourceFor(BODY),
    })
    try {
      await ctxA.api('POST', '/credentials', { key: 'yuque.token', value: TOKEN })
      const { articleId } = await createSiteArticle(ctxA)
      const prep = await ctxA.api('POST', `/articles/${articleId}/prepare`, { channelId: 'site-vitepress' })
      assert.equal(prep.status, 200)
      const pj = await ctxA.host.services.queue.waitForJob(prep.json.data.jobId, { timeoutMs: 15000 })
      assert.equal(pj.status, 'succeeded', pj.error)
      const req = await ctxA.api('POST', '/publications/request', { articleId, channelId: 'site-vitepress' })
      assert.equal(req.status, 200, req.text)
      const pubId = req.json.data.publication.id
      const cA = await ctxA.api('POST', `/publications/${pubId}/confirm`, { gate: 'A', token: req.json.data.gateA.token })
      assert.equal(cA.status, 200)
      const ja = await ctxA.host.services.queue.waitForJob(cA.json.data.job.id, { timeoutMs: 15000 })
      assert.equal(ja.status, 'failed')
      const pub = await ctxA.api('GET', `/publications/${pubId}`)
      assert.equal(pub.json.data.status, 'failed')
      assert.match(String(pub.json.data.error), /失败|sync_build/)
      assert.equal(ctxA.host.services.db.get("SELECT COUNT(*) AS n FROM jobs WHERE type = 'site.sync_build'").n, 1, 'Gate A must not auto-retry')
      assert.notEqual(ctxA.host.services.articles.get(articleId).status, 'publishing')
    } finally { await ctxA.host.close() }

    // Gate B deploy failure & timeout: failed, outcomeUnknown for timeout, no retry
    for (const mode of ['fail', 'timeout']) {
      const repoB = makeRepo(path.join(root, `y4-${mode}`))
      const fakeB = makeFakeExec(mode === 'fail' ? { failDeploy: true } : { timeoutDeploy: true })
      const ctxB = await createT5Host({
        useDefaultSiteAdapter: true,
        deps: { exec: fakeB },
        config: { blogRepoDir: repoB.repo, siteBaseUrl: 'https://example.test', previewTimeoutMs: 15000, deployTimeoutMs: 15000 },
        yuqueSource: sourceFor(BODY),
      })
      try {
        await ctxB.api('POST', '/credentials', { key: 'yuque.token', value: TOKEN })
        const { articleId } = await createSiteArticle(ctxB, { ready: true })
        const prep = await ctxB.api('POST', `/articles/${articleId}/prepare`, { channelId: 'site-vitepress' })
        const pj = await ctxB.host.services.queue.waitForJob(prep.json.data.jobId, { timeoutMs: 15000 })
        assert.equal(pj.status, 'succeeded', pj.error)
        const req = await ctxB.api('POST', '/publications/request', { articleId, channelId: 'site-vitepress' })
        const pubId = req.json.data.publication.id
        const cA = await ctxB.api('POST', `/publications/${pubId}/confirm`, { gate: 'A', token: req.json.data.gateA.token })
        const ja = await ctxB.host.services.queue.waitForJob(cA.json.data.job.id, { timeoutMs: 15000 })
        assert.equal(ja.status, 'succeeded', ja.error)
        const chB = await ctxB.api('POST', `/publications/${pubId}/gate-b-challenge`, {})
        assert.equal(chB.status, 200)
        // article -> publishing on Gate B confirm; failure hook should return ready
        const cB = await ctxB.api('POST', `/publications/${pubId}/confirm`, { gate: 'B', token: chB.json.data.token })
        const jb = await ctxB.host.services.queue.waitForJob(cB.json.data.job.id, { timeoutMs: 15000 })
        assert.equal(jb.status, 'failed')
        const pub = await ctxB.api('GET', `/publications/${pubId}`)
        assert.equal(pub.json.data.status, 'failed')
        assert.equal(Boolean(pub.json.data.outcomeUnknown), mode === 'timeout')
        assert.equal(ctxB.host.services.db.get("SELECT COUNT(*) AS n FROM jobs WHERE type = 'site.deploy'").n, 1, 'deploy must not auto-retry')
        assert.equal(fakeB.deployCalls, 1)
        const failDeployLog = jobLog(ctxB, jb)
        if (mode === 'fail') assert.match(failDeployLog, /deploy boom/, 'failed deploy stderr captured')
        assert.equal(ctxB.host.services.articles.get(articleId).status, 'ready')
      } finally { await ctxB.host.close() }
    }

    // health on missing repo: ok false + site.repo.missing
    const ctxHealth = await createT5Host({ useDefaultSiteAdapter: true, deps: { exec: makeFakeExec() }, config: { blogRepoDir: path.join(root, 'does-not-exist'), siteBaseUrl: 'https://example.test' }, yuqueSource: sourceFor(BODY) })
    try {
      const h = await ctxHealth.api('GET', '/channels/site-vitepress/health')
      assert.equal(h.status, 200, h.text)
      assert.equal(h.json.data.healthy, false)
      assert.ok(h.json.data.checks.some((c) => c.id === 'site.repo.missing'))
    } finally { await ctxHealth.host.close() }
  } finally {
    fs.rmSync(root, { recursive: true, force: true })
    if (fs.existsSync(REAL_BLOG)) assert.equal(execFileSync('git', ['-C', REAL_BLOG, 'status', '--porcelain'], { encoding: 'utf8' }).trim(), '', 'real vitepress-blog must remain clean')
  }
})

test('T10 review fixes: missing/read-error yuque.token fail-closed before sync/build (preview job failed no sync/artifact/repo clean; Gate A credential_missing no child); reference-style missing image preflight block', async () => {
  const root = fs.mkdtempSync(path.join('/tmp', 'pcw-t10-cred-'))
  const { repo, git } = makeRepo(root)
  const realHead = git('rev-parse', 'HEAD').trim()
  const fake = makeFakeExec()
  process.env.PCW_T10_EXTRA_SECRET = 'SHOULD_NOT_LEAK'
  const ctx = await createT5Host({
    useDefaultSiteAdapter: true,
    deps: { exec: fake },
    config: { blogRepoDir: repo, siteBaseUrl: 'https://example.test', previewTimeoutMs: 15000, deployTimeoutMs: 15000 },
    yuqueSource: sourceFor(BODY),
  })
  try {
    const { articleId, version } = await createSiteArticle(ctx, { ready: true })
    // no credential configured: preview job fails fail-closed with credential_missing, no sync child, no artifact, repo clean
    const prep = await ctx.api('POST', `/articles/${articleId}/prepare`, { channelId: 'site-vitepress' })
    assert.equal(prep.status, 200, prep.text)
    const job = await ctx.host.services.queue.waitForJob(prep.json.data.jobId, { timeoutMs: 15000 })
    assert.equal(job.status, 'failed')
    assert.match(String(job.error), /credential_missing/)
    assert.equal(fake.calls.some((c) => c.args?.[0] === 'scripts/sync_yuque.mjs'), false, 'no sync child without token')
    assert.equal(ctx.host.services.artifacts.list({ articleId, channelId: 'site-vitepress' }).length, 0)
    assert.equal(git('status', '--porcelain'), '')
    assert.equal(git('rev-parse', 'HEAD').trim(), realHead)
    assert.equal(fs.readdirSync(path.join(ctx.env.dataDir, 'tmp')).filter((n) => n.startsWith('site-preview-')).length, 0)
    // direct Gate A fail-closed (missing and read-error credential): no sync child
    const fake2 = makeFakeExec()
    const article = { id: 'a1', title: '站点测试文章', slug: 'demo', yuqueDocId: '295429587' }
    const ver = { id: version.id, contentHash: version.contentHash, canonicalJson: JSON.stringify({ title: '站点测试文章', body: BODY, meta: { date: '2026-12-16', slug: 'demo' } }) }
    for (const credentials of [{ get: async () => null }, { get: async () => { throw new Error('vault down') } }]) {
      const adapter = createSiteVitepressAdapter({ config: { blogRepoDir: repo, siteBaseUrl: 'https://example.test' }, exec: fake2, credentials, secretsRegistry: null, dirs: { tmpDir: path.join(root, 'tmp'), artifactsDir: path.join(root, 'artifacts') } })
      await assert.rejects(() => adapter.gateA({ article, version: ver, options: {}, job: { id: 'j1' }, log: null }), (error) => {
        assert.equal(error.code, 'credential_missing')
        return true
      })
      assert.equal(fake2.calls.some((c) => c.args?.[0] === 'scripts/sync_yuque.mjs'), false)
    }
    assert.equal(git('status', '--porcelain'), '')
  } finally {
    delete process.env.PCW_T10_EXTRA_SECRET
    await ctx.host.close()
    fs.rmSync(root, { recursive: true, force: true })
  }
  // reference-style missing local image blocks preflight/prepare; path traversal also missing
  const root2 = fs.mkdtempSync(path.join('/tmp', 'pcw-t10-refimg-'))
  try {
    const r2 = makeRepo(root2)
    const ctx2 = await createT5Host({
      useDefaultSiteAdapter: true,
      deps: { exec: makeFakeExec() },
      config: { blogRepoDir: r2.repo, siteBaseUrl: 'https://example.test' },
      yuqueSource: sourceFor('---\nblog: true\nstatus: ready\ntopic: Agent 工程\ndate: 2026-12-16\n---\n\n# 参考图\n\n![参考图][img]\n\n[img]: /images/missing-ref.png\n'),
    })
    try {
      const { articleId } = await createSiteArticle(ctx2)
      const pf = await ctx2.api('POST', `/articles/${articleId}/preflight`, { channelIds: ['site-vitepress'] })
      assert.equal(pf.status, 200, pf.text)
      const check = pf.json.data.results[0].checks.find((c) => c.id === 'site.assets.missing')
      assert.ok(check, 'reference-style missing image must be flagged')
      assert.ok(check.blocks.includes('site'))
      assert.ok(check.detail.missing.includes('/images/missing-ref.png'))
      const prep = await ctx2.api('POST', `/articles/${articleId}/prepare`, { channelId: 'site-vitepress' })
      assert.equal(prep.status, 422)
      assert.equal(prep.json.code, 'preflight_failed')
    } finally { await ctx2.host.close() }
  } finally { fs.rmSync(root2, { recursive: true, force: true }) }
})

test('T10 job log redaction direct adapter: log collector receives stdout/stderr but no token sentinel; review findings redacted', async () => {
  const { createSecretsRegistry } = await import('../../src/host/domain/redact.js')
  const root = fs.mkdtempSync(path.join('/tmp', 'pcw-t10-redact-'))
  const { repo } = makeRepo(root)
  const real = createExec()
  const fake = {
    calls: [],
    async run(command, args, opts = {}) {
      const argsList = Array.isArray(args) ? args : []
      this.calls.push({ command, args: argsList })
      if (argsList[0] === 'scripts/sync_yuque.mjs') {
        return { exitCode: 0, stdout: `sync ok\nTOKEN_PROBE=${TOKEN}\n${JSON.stringify({ errors: [], warnings: ['warn ' + TOKEN] })}\n`, stderr: `err ${TOKEN}\n`, timedOut: false }
      }
      return real.run(command, argsList, opts)
    },
  }
  const registry = createSecretsRegistry()
  registry.register(TOKEN)
  const lines = []
  const adapter = createSiteVitepressAdapter({
    config: { blogRepoDir: repo, siteBaseUrl: 'https://example.test' },
    exec: fake,
    credentials: { get: async () => TOKEN },
    secretsRegistry: registry,
    dirs: { tmpDir: path.join(root, 'tmp'), artifactsDir: path.join(root, 'artifacts') },
  })
  try {
    const out = await adapter.gateA({
      article: { id: 'a1', title: '测试', slug: 'demo', yuqueDocId: '295429587' },
      version: { id: 'v1', contentHash: 'h1', canonicalJson: JSON.stringify({ title: '测试', body: BODY, meta: { date: '2026-12-16', slug: 'demo' } }) },
      options: {}, job: { id: 'job-redact' }, log: { line: (text) => lines.push(String(text)) },
    })
    const joined = lines.join('\n')
    assert.match(joined, /TOKEN_PROBE=/)
    assert.match(joined, /err /)
    assert.equal(joined.includes(TOKEN), false, 'direct job log collector must not receive raw token')
    assert.equal(JSON.stringify(out.review).includes(TOKEN), false, 'review findings must be redacted')
    assert.match(JSON.stringify(out.review), /warn /)
  } finally {
    fs.rmSync(root, { recursive: true, force: true })
  }
})
