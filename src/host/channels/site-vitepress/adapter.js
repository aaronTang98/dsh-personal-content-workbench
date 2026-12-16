// T10 real VitePress site adapter: temp-clone preview, Gate A sync/build on configured repo,
// Gate B deploy (injectable exec; real deploy never automatic in verification), verify/health.
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import crypto from 'node:crypto'
import { createError } from '../../shared/errors.js'
import { buildGateStatus, createBaseAdapter, contentChecks, makeCheck } from '../shared.js'
import { createExec } from '../../domain/exec.js'
import { redactText } from '../../domain/redact.js'
import MarkdownIt from 'markdown-it'
import { parseGateMeta } from '../../domain/hash.js'

const DEFAULT_SYNC_SCRIPT = 'scripts/sync_yuque.mjs'
const DEFAULT_REVIEW_SCRIPT = 'scripts/review_article.mjs'
const DEFAULT_PREVIEW_TIMEOUT = 300000
const DEFAULT_DEPLOY_TIMEOUT = 600000

function toPosix(value) {
  return String(value ?? '').split(path.sep).join('/')
}

function parseGitStatusPaths(text) {
  return String(text ?? '').split('\n').map((line) => line.trimEnd()).filter((line) => line.trim().length > 0).map((line) => {
    const raw = line.length > 3 ? line.slice(3).trim() : line.trim()
    // rename/copy entries: "old -> new"
    return raw.includes(' -> ') ? raw.split(' -> ').pop().trim() : raw
  }).filter((raw) => Boolean(raw) && !/^(?:\.\/)?node_modules(?:\/|$)/.test(raw))
}

function extractJsonObject(text) {
  const s = String(text ?? '').trim()
  if (!s) return null
  try { return JSON.parse(s) } catch { /* try scan */ }
  const start = s.indexOf('{')
  const end = s.lastIndexOf('}')
  if (start >= 0 && end > start) {
    try { return JSON.parse(s.slice(start, end + 1)) } catch { return null }
  }
  return null
}

function parseReviewOutput(stdout, exitCode) {
  const parsed = extractJsonObject(stdout)
  if (parsed && typeof parsed === 'object') {
    const errors = Array.isArray(parsed.errors) ? parsed.errors : []
    const warnings = Array.isArray(parsed.warnings) ? parsed.warnings : []
    return { ok: exitCode === 0 && errors.length === 0, errors, warnings }
  }
  return { ok: exitCode === 0, errors: [], warnings: [] }
}

function deriveTarget(article, version, config) {
  let canonical = null
  try {
    if (typeof version?.canonicalJson === 'string') canonical = JSON.parse(version.canonicalJson)
    else if (version?.canonicalJson && typeof version.canonicalJson === 'object') canonical = version.canonicalJson
  } catch { /* ignore */ }
  const title = canonical?.title ?? article?.title ?? ''
  const body = typeof canonical?.body === 'string' ? canonical.body : ''
  const meta = { ...parseGateMeta(body), ...(canonical?.meta ?? {}) }
  const docId = article?.yuqueDocId ?? article?.yuque_doc_id ?? (() => { try { const u = new URL(article?.yuqueUrl ?? ''); return u.pathname.split('/').filter(Boolean).pop() ?? null } catch { return null } })()
  const slugRaw = meta.slug ?? article?.slug ?? 'article'
  const slug = String(slugRaw).trim().replace(/[^A-Za-z0-9._-]+/g, '-').replace(/^-+|-+$/g, '') || 'article'
  const date = /^\d{4}-\d{2}-\d{2}$/.test(String(meta.date ?? '')) ? String(meta.date) : new Date().toISOString().slice(0, 10)
  return { title, body, meta, docId, slug, date }
}

export function createSiteVitepressAdapter(deps = {}) {
  const config = deps.config ?? {}
  const exec = deps.exec ?? createExec()
  const registry = deps.secretsRegistry ?? null
  const base = createBaseAdapter({
    id: 'site-vitepress',
    name: 'VitePress 站点',
    tier: 'auto',
    capabilities: {
      tier: 'auto',
      canDraft: false,
      canPublish: true,
      canUpdate: true,
      irreversibleActions: ['deploy'],
      draftPushImplemented: false,
      verifiedAt: null,
    },
    configSchema: {
      type: 'object',
      properties: {
        blogRepoDir: { type: 'string' },
        pagesRepoUrl: { type: 'string' },
        siteBaseUrl: { type: 'string' },
        branch: { type: 'string' },
      },
      additionalProperties: false,
    },
  })

  const cfg = () => deps.config ?? config
  const repoDir = (options) => path.resolve(String(options?.blogRepoDir ?? cfg().blogRepoDir ?? ''))
  const siteBaseUrl = (options) => String(options?.siteBaseUrl ?? cfg().siteBaseUrl ?? '').replace(/\/+$/, '')
  const pagesRepoUrl = (options) => String(options?.pagesRepoUrl ?? cfg().pagesRepoUrl ?? '')
  const defaultNodePath = () => {
    const base = path.basename(process.execPath).toLowerCase()
    if (base === 'node' || base === 'node.exe') return process.execPath
    // Embedded/Electron hosts expose a non-node process.execPath; child processes run with minimal env,
    // so use `node` resolved from PATH instead of relying on host-only wrapper env.
    return 'node'
  }
  const nodePath = () => cfg().nodePath || defaultNodePath()
  const npmPath = () => cfg().npmPath || 'npm'
  const tmpRoot = (options) => path.resolve(String(options?.tmpDir ?? deps.dirs?.tmpDir ?? path.join(cfg().dataDir ?? os.tmpdir(), 'tmp')))
  const artifactsRoot = () => path.resolve(String(deps.dirs?.artifactsDir ?? path.join(cfg().dataDir ?? os.tmpdir(), 'artifacts')))
  const dataRoot = () => path.resolve(String(cfg().dataDir ?? process.cwd()))
  const syncScript = () => cfg().syncScript || DEFAULT_SYNC_SCRIPT
  const reviewScript = () => cfg().reviewScript || DEFAULT_REVIEW_SCRIPT

  const logLine = (log, text) => {
    if (!log || typeof log.line !== 'function') return
    const safe = redactText(String(text ?? ''), registry)
    log.line(safe)
  }

  const redactDeep = (value) => {
    if (typeof value === 'string') return redactText(value, registry)
    if (Array.isArray(value)) return value.map(redactDeep)
    if (value && typeof value === 'object') {
      const out = {}
      for (const [key, item] of Object.entries(value)) out[key] = redactDeep(item)
      return out
    }
    return value
  }

  async function resolveToken() {
    let value = null
    try {
      value = await deps.credentials?.get?.('yuque.token')
    } catch (error) {
      throw createError('credential_missing', '无法读取语雀凭证 yuque.token', { key: 'yuque.token', cause: String(error?.message ?? error) })
    }
    if (typeof value !== 'string' || value.length === 0) {
      throw createError('credential_missing', '缺少语雀凭证 yuque.token，无法执行站点同步/构建', { key: 'yuque.token' })
    }
    return value
  }

  function minimalEnv(token, { withToken = false } = {}) {
    const env = {
      PATH: process.env.PATH ?? '/usr/local/bin:/usr/bin:/bin',
      HOME: cfg().homeDir ?? process.env.HOME ?? os.tmpdir(),
    }
    if (withToken && token) env.YUQUE_TOKEN = token
    return env
  }

  async function runCommand(command, args, { cwd, env, timeoutMs, log, timeoutCode = 'external_timeout', label = '' }) {
    logLine(log, `$ ${[command, ...args].join(' ')} (cwd=${cwd})`)
    let streamed = false
    const forward = (chunk, stream = 'stdout') => {
      streamed = true
      const text = String(chunk ?? '').replace(/\n$/, '')
      if (text.length === 0) return
      logLine(log, stream === 'stderr' ? `[stderr] ${text}` : text)
    }
    let result
    try {
      result = await exec.run(command, args, { cwd, env, timeoutMs, ...(log ? { onLog: forward } : {}) })
    } catch (error) {
      throw createError('internal', `站点命令执行失败（${label}）：${error?.message ?? error}`)
    }
    const exitCode = typeof result?.exitCode === 'number' ? result.exitCode : (result?.code ?? 0)
    const stdout = typeof result?.stdout === 'string' ? result.stdout : ''
    const stderr = typeof result?.stderr === 'string' ? result.stderr : ''
    const timedOut = Boolean(result?.timedOut)
    // Injected/mock executors may return captured output without invoking onLog; forward it (redacted) as a fallback.
    if (!streamed) {
      if (stdout.trim().length > 0) logLine(log, `[stdout]\n${stdout.replace(/\n$/, '')}`)
      if (stderr.trim().length > 0) logLine(log, `[stderr]\n${stderr.replace(/\n$/, '')}`)
    }
    if (timedOut) {
      const error = createError(timeoutCode, `${label || '站点命令'}超时（${timeoutMs}ms）`, { timeoutMs, command, label })
      error.outcomeUnknown = label === 'deploy'
      throw error
    }
    if (exitCode !== 0) {
      const error = createError('internal', `${label || '站点命令'}失败（exit ${exitCode}）`, { exitCode, command, label })
      if (label === 'deploy') error.outcomeUnknown = false
      throw error
    }
    return { stdout, stderr, exitCode, timedOut }
  }

  async function gitState(dir, log, token) {
    try {
      const env = minimalEnv(null)
      const head = await exec.run('git', ['rev-parse', 'HEAD'], { cwd: dir, env, timeoutMs: 15000 })
      const status = await exec.run('git', ['status', '--porcelain', '--untracked-files=all'], { cwd: dir, env, timeoutMs: 15000 })
      const commit = (head.exitCode ?? 0) === 0 ? String(head.stdout ?? '').trim() || null : null
      const changed = (status.exitCode ?? 0) === 0 ? parseGitStatusPaths(status.stdout ?? '') : []
      return { commit, changed }
    } catch {
      return { commit: null, changed: [] }
    }
  }

  async function repoSnapshot(dir) {
    try {
      const env = minimalEnv(null)
      const headRes = await exec.run('git', ['rev-parse', 'HEAD'], { cwd: dir, env, timeoutMs: 15000 })
      const statusRes = await exec.run('git', ['status', '--porcelain', '--untracked-files=all'], { cwd: dir, env, timeoutMs: 15000 })
      const head = (headRes.exitCode ?? 0) === 0 ? String(headRes.stdout ?? '').trim() : null
      const status = (statusRes.exitCode ?? 0) === 0
        ? String(statusRes.stdout ?? '').split('\n').map((line) => line.trimEnd()).filter((line) => line.trim().length > 0).filter((line) => !/^(.{2} )?(?:\.\/)?node_modules(?:\/|$)/.test(line.slice(3))).sort()
        : []
      return { head, dirty: status.length > 0, status }
    } catch { return { head: null, dirty: false, status: [] } }
  }

  async function runSyncBuild({ dir, article, version, log, options = {}, timeoutMs }) {
    const target = deriveTarget(article, version, config)
    if (!target.docId) throw createError('bad_request', '站点发布需要文章 yuque_doc_id', { field: 'yuqueDocId' })
    const token = await resolveToken()
    const env = minimalEnv(token, { withToken: true })
    const before = await gitState(dir, log, token)
    const syncResult = await runCommand(nodePath(), [syncScript(), '--doc', String(target.docId), '--strict', '--review', '--write', '--force', '--build'], {
      cwd: dir, env, timeoutMs, log, label: 'sync_build',
    })
    const review = redactDeep(parseReviewOutput(syncResult.stdout, syncResult.exitCode))
    if (!review.ok) {
      throw createError('review_blocked', '站点审校门禁未通过', { review, channelId: 'site-vitepress' })
    }
    const after = await gitState(dir, log, token)
    const artifactRel = `.vitepress/dist/ai/${target.date}-${target.slug}.html`
    const artifactPaths = []
    if (fs.existsSync(path.join(dir, artifactRel))) artifactPaths.push(toPosix(artifactRel))
    const changedFiles = after.changed
    return {
      contentHash: version.contentHash,
      commitBefore: before.commit,
      commitAfter: after.commit,
      changedFiles,
      artifactPaths,
      review: { ok: true, errors: review.errors, warnings: review.warnings },
      docId: target.docId,
      date: target.date,
      slug: target.slug,
      logPath: null,
    }
  }

  async function makeTempPreview(log) {
    const root = tmpRoot()
    fs.mkdirSync(root, { recursive: true, mode: 0o700 })
    const dir = fs.mkdtempSync(path.join(root, 'site-preview-'))
    return dir
  }

  async function clonePreview(repo, tempDir, log) {
    const env = minimalEnv(null)
    logLine(log, `[site] cloning ${repo} -> ${tempDir}`)
    const clone = await exec.run('git', ['clone', '--quiet', '--local', repo, tempDir], { cwd: path.dirname(tempDir), env, timeoutMs: 60000 })
    if ((clone.exitCode ?? 0) !== 0) {
      throw createError('internal', `临时副本克隆失败：${String(clone.stderr ?? clone.error ?? '').slice(0, 500)}`)
    }
    const nodeModules = path.join(repo, 'node_modules')
    if (!fs.existsSync(nodeModules)) {
      throw createError('config_invalid', 'blogRepoDir 缺少 node_modules，无法创建站点预览副本', { blogRepoDir: repo })
    }
    try { fs.symlinkSync(nodeModules, path.join(tempDir, 'node_modules'), 'dir') } catch { /* copy not needed if already present */ }
    return tempDir
  }

  return {
    ...base,
    async preflight({ article, version }) {
      if (!version) {
        const checks = [makeCheck('meta.version.missing', 'block', ['site', 'export', 'manual', 'draft_push'], '缺少当前版本')]
        return { checks, gateStatus: buildGateStatus(checks) }
      }
      const { checks, body, meta } = contentChecks(article, version)
      if (meta?.blog === false || meta?.status === 'draft' || meta?.status === 'internal') {
        checks.push(makeCheck('site.meta.draft', 'block', ['site'], 'frontmatter 为 blog:false/status:draft/内部文档，不能发布到站点'))
      }
      if (typeof body === 'string' && /(^|\n)\s*yuque_sync\s*:\s*false\s*(\n|$)/i.test(body)) {
        checks.push(makeCheck('site.meta.yuque_sync_false', 'block', ['site'], 'frontmatter yuque_sync:false，拒绝强制覆盖'))
      }
      // Local image existence check (inline + reference-style via markdown-it), confined to blogRepoDir/public.
      const repo = repoDir()
      if (repo && typeof body === 'string' && body.trim() !== '') {
        const md = new MarkdownIt({ html: false, linkify: false, breaks: false })
        const tokens = md.parse(body, {})
        const refs = []
        const walk = (list) => { for (const t of list ?? []) { if (t.type === 'image' && t.attrGet) refs.push(String(t.attrGet('src') ?? '').trim()); if (Array.isArray(t.children)) walk(t.children) } }
        walk(tokens)
        const missing = []
        const inside = (root, candidate) => { const rel = path.relative(root, candidate); return rel === '' || (!rel.startsWith('..') && !path.isAbsolute(rel)) }
        for (const url of refs) {
          if (url === '' || /^(?:https?:|data:|javascript:|mailto:)/i.test(url)) continue
          const clean = url.split(/[?#]/)[0]
          const rel = clean.replace(/^\/+/, '')
          if (rel.split('/').some((seg) => seg === '..')) { missing.push(url); continue }
          const roots = clean.startsWith('/') ? [path.join(repo, 'public')] : [repo, path.join(repo, 'public')]
          const candidates = roots.map((root) => path.resolve(root, rel)).filter((candidate) => roots.some((root) => inside(root, candidate)))
          if (!candidates.some((candidate) => fs.existsSync(candidate) && fs.statSync(candidate).isFile())) missing.push(url)
        }
        if (missing.length > 0) {
          checks.push(makeCheck('site.assets.missing', 'block', ['site'], `站点图片不存在或无法读取（${missing.length}）`, { missing }))
        }
      }
      return { checks, gateStatus: buildGateStatus(checks) }
    },
    async prepare({ article, version, options = {}, job, log } = {}) {
      const repo = repoDir(options)
      if (!repo || !fs.existsSync(repo)) throw createError('config_invalid', 'blogRepoDir 不存在或未配置', { blogRepoDir: repo || null })
      await resolveToken() // fail-closed before any preview child process/clone
      const repoSnapBefore = await repoSnapshot(repo)
      const tempDir = await makeTempPreview(log)
      try {
        await clonePreview(repo, tempDir, log)
        const summary = await runSyncBuild({
          dir: tempDir, article, version, log, options,
          timeoutMs: Number(options.previewTimeoutMs ?? cfg().previewTimeoutMs ?? DEFAULT_PREVIEW_TIMEOUT),
        })
        const artifactsDir = artifactsRoot()
        fs.mkdirSync(artifactsDir, { recursive: true, mode: 0o700 })
        const fileBase = `site-preview-${summary.date}-${summary.slug}-${job?.id ?? crypto.randomBytes(4).toString('hex')}`
        const summaryFile = path.join(artifactsDir, `${fileBase}.json`)
        const artifactMeta = {
          channelId: 'site-vitepress', preview: true, versionId: version.id, contentHash: version.contentHash,
          commitBefore: summary.commitBefore, commitAfter: summary.commitAfter, changedFiles: summary.changedFiles,
          artifactPaths: summary.artifactPaths, review: summary.review,
          repoHeadBefore: repoSnapBefore.head, repoDirtyBefore: repoSnapBefore.dirty, repoStatusBefore: repoSnapBefore.status,
        }
        fs.writeFileSync(summaryFile, JSON.stringify(artifactMeta, null, 2) + '\n', 'utf8')
        const relativeSummary = toPosix(path.relative(dataRoot(), summaryFile))
        return {
          artifacts: [{
            kind: 'site_preview',
            title: `站点预览：${summary.date}-${summary.slug}`,
            path: relativeSummary,
            contentHash: version.contentHash,
            meta: artifactMeta,
          }],
          summary: {
            channelId: 'site-vitepress', preview: true, versionId: version.id, contentHash: version.contentHash,
            commitBefore: summary.commitBefore, commitAfter: summary.commitAfter,
            changedFiles: summary.changedFiles, artifactPaths: summary.artifactPaths, review: summary.review,
            repoHeadBefore: repoSnapBefore.head, repoDirtyBefore: repoSnapBefore.dirty, repoStatusBefore: repoSnapBefore.status,
            logPath: job?.logPath ?? null,
          },
        }
      } finally {
        try { fs.rmSync(tempDir, { recursive: true, force: true }) } catch { /* ignore cleanup */ }
      }
    },
    async gateA({ article, version, options = {}, job, log } = {}) {
      const repo = repoDir(options)
      if (!repo || !fs.existsSync(repo)) throw createError('config_invalid', 'blogRepoDir 不存在或未配置', { blogRepoDir: repo || null })
      await resolveToken() // fail-closed before Gate A child process
      const summary = await runSyncBuild({
        dir: repo, article, version, log, options,
        timeoutMs: Number(options.previewTimeoutMs ?? cfg().previewTimeoutMs ?? DEFAULT_PREVIEW_TIMEOUT),
      })
      return { ...summary, logPath: job?.logPath ?? null }
    },
    async publish({ article, version, publication, options = {}, job, log } = {}) {
      const repo = repoDir(options)
      if (!repo || !fs.existsSync(repo)) throw createError('config_invalid', 'blogRepoDir 不存在或未配置', { blogRepoDir: repo || null })
      const target = deriveTarget(article, version, config)
      const token = null
      const env = minimalEnv(null)
      const deployCommand = Array.isArray(cfg().deployCommand) && cfg().deployCommand.length >= 1 ? cfg().deployCommand : [npmPath(), ['run', 'deploy']]
      const command = options.deployCommand ? options.deployCommand[0] : deployCommand[0]
      const args = options.deployCommand ? options.deployCommand[1] : deployCommand[1]
      const timeoutMs = Number(options.deployTimeoutMs ?? cfg().deployTimeoutMs ?? DEFAULT_DEPLOY_TIMEOUT)
      await runCommand(command || npmPath(), Array.isArray(args) ? args : [], {
        cwd: repo, env, timeoutMs, log, label: 'deploy', timeoutCode: 'external_timeout',
      })
      let deploySha = null
      let deployShaSource = 'unavailable'
      const remote = pagesRepoUrl(options)
      if (remote) {
        try {
          const ls = await exec.run('git', ['ls-remote', remote, 'refs/heads/master'], { cwd: repo, env: minimalEnv(null), timeoutMs: 30000 })
          if ((ls.exitCode ?? 0) === 0) {
            const line = String(ls.stdout ?? '').split('\n').map((x) => x.trim()).find(Boolean)
            const sha = line ? line.split(/\s+/)[0] : ''
            if (/^[a-f0-9]{7,64}$/i.test(sha)) { deploySha = sha; deployShaSource = 'ls-remote' }
          }
        } catch { /* deploy_sha unavailable is explicit, not fake success */ }
      }
      const base = siteBaseUrl(options)
      const derivedUrl = base ? `${base}/ai/${target.date}-${target.slug}.html` : null
      const targetUrl = typeof options.targetUrl === 'string' && options.targetUrl.trim() ? options.targetUrl.trim() : derivedUrl
      return {
        ok: true,
        targetUrl,
        deploySha,
        meta: { logPath: job?.logPath ?? null, deployShaSource, articleId: article?.id ?? null, publicationId: publication?.id ?? null },
      }
    },
    async repoState({ options = {} } = {}) {
      const repo = repoDir(options)
      if (!repo || !fs.existsSync(repo)) return null
      const snap = await repoSnapshot(repo)
      return { repoHead: snap.head, repoDirty: snap.dirty, repoStatus: snap.status }
    },
    async healthCheck({ remote = false } = {}) {
      const checks = []
      let fatal = false
      const repo = repoDir()
      if (!repo || !fs.existsSync(repo) || !fs.statSync(repo).isDirectory()) {
        fatal = true
        checks.push(makeCheck('site.repo.missing', 'block', ['site'], `blogRepoDir 不存在：${repo || '(未配置)'}`))
      } else {
        checks.push(makeCheck('site.repo.exists', 'info', [], 'blogRepoDir 存在'))
        const syncFile = path.join(repo, syncScript())
        const reviewFile = path.join(repo, reviewScript())
        if (!fs.existsSync(syncFile)) { fatal = true; checks.push(makeCheck('site.sync_script.missing', 'block', ['site'], `缺少同步脚本：${syncScript()}`)) }
        if (!fs.existsSync(reviewFile)) { fatal = true; checks.push(makeCheck('site.review_script.missing', 'block', ['site'], `缺少审校脚本：${reviewScript()}`)) }
        let nodeOk = false
        try {
          const nodeV = await exec.run(nodePath(), ['--version'], { cwd: repo, env: minimalEnv(null), timeoutMs: 5000 })
          nodeOk = (nodeV.exitCode ?? 1) === 0
        } catch { nodeOk = false }
        if (!nodeOk) checks.push(makeCheck('site.node.unavailable', 'warn', [], 'nodePath 不可执行'))
        try {
          const gitV = await exec.run('git', ['--version'], { cwd: repo, env: minimalEnv(null), timeoutMs: 5000 })
          if ((gitV.exitCode ?? 0) !== 0) checks.push(makeCheck('site.git.unavailable', 'warn', [], 'git 命令不可用'))
        } catch { checks.push(makeCheck('site.git.unavailable', 'warn', [], 'git 命令不可用')) }
        try {
          const npmV = await exec.run(npmPath(), ['--version'], { cwd: repo, env: minimalEnv(null), timeoutMs: 5000 })
          if ((npmV.exitCode ?? 0) !== 0) checks.push(makeCheck('site.npm.unavailable', 'warn', [], 'npm 命令不可用'))
        } catch { checks.push(makeCheck('site.npm.unavailable', 'warn', [], 'npm 命令不可用')) }
        try {
          const status = await exec.run('git', ['status', '--porcelain'], { cwd: repo, env: minimalEnv(null), timeoutMs: 10000 })
          if ((status.exitCode ?? 0) === 0) {
            if (String(status.stdout ?? '').trim().length > 0) checks.push(makeCheck('site.repo.dirty', 'warn', [], '仓库存在未提交变更'))
            else checks.push(makeCheck('site.repo.clean', 'info', [], '仓库工作区干净'))
          }
          const branch = await exec.run('git', ['rev-parse', '--abbrev-ref', 'HEAD'], { cwd: repo, env: minimalEnv(null), timeoutMs: 5000 })
          if ((branch.exitCode ?? 0) === 0) {
            const name = String(branch.stdout ?? '').trim()
            checks.push(makeCheck('site.repo.branch', 'info', [], `当前分支：${name || 'unknown'}`, { branch: name || null }))
          }
        } catch { /* non-fatal health sub-check */ }
        if (remote) {
          const remoteUrl = pagesRepoUrl()
          if (!remoteUrl) {
            checks.push(makeCheck('site.remote.unavailable', 'warn', [], 'pagesRepoUrl 未配置，跳过远端只读检查'))
          } else {
            try {
              const ls = await exec.run('git', ['ls-remote', remoteUrl, 'refs/heads/master'], { cwd: repo, env: minimalEnv(null), timeoutMs: 15000 })
              if ((ls.exitCode ?? 0) === 0) checks.push(makeCheck('site.remote.reachable', 'info', [], '远端 Pages master 只读可达'))
              else checks.push(makeCheck('site.remote.unreachable', 'warn', [], '远端 Pages 只读不可达'))
            } catch {
              checks.push(makeCheck('site.remote.unreachable', 'warn', [], '远端 Pages 只读不可达'))
            }
          }
        }
      }
      return { ok: !fatal, checks, healthy: !fatal }
    },
  }
}
