import fs from 'node:fs'
import path from 'node:path'
import { createTestHost } from './create-test-host.mjs'
import { makeTempEnv } from './temp-env.mjs'
import { buildGateStatus } from '../../src/host/channels/shared.js'

export const TOPIC_POOL_FIXTURE = `# 选题池（AI 前沿）

## 本周优先

| # | 选题 | 栏目 | 核心角度 | 素材/切入点 | 视觉设计 | 状态 |
|---|---|---|---|---|---|---|
| 1 | 测试选题一：Agent 契约 | Agent 工程 | 角度一 | 素材一 | 图一 | idea |
| 2 | 测试选题二：已发布文章 | 工具与产品 | 角度二 | 已发布：https://example.test/ai/2026-12-06-agent.html；语雀 https://www.yuque.com/baitangcoffee/blog/abc（doc_id 294405402） | 图二 | published |
| 3 | 测试选题三：写作中 | 模型与评测 | 角度三 | 初稿 docs/drafts/x.md | 图三 | writing |

## 备选

| # | 选题 | 栏目 | 核心角度 | 素材/切入点 | 视觉设计 | 状态 |
|---|---|---|---|---|---|---|
| 4 | 测试选题四：想法二 | Agent 工程 | 角度四 | 素材四 | 图四 | idea |
`

export const LEGACY_AI_FILES = {
  '2026-12-06-agent-tool-contract.md': `---
title: "Agent 工具设计的契约"
date: 2026-12-06
topic: "Agent 工程"
author: leileitang
publish: true
source: yuque
yuque_url: "https://www.yuque.com/baitangcoffee/blog/legacy-agent-contract"
yuque_id: 294499901
yuque_slug: "pr97xk6vaha6e35b"
---

正文不应被导入
`,
  '2026-12-13-memory-checkpoint.md': `---
title: "长任务的记忆与状态"
date: 2026-12-13
topic: "Agent 工程"
author: leileitang
publish: true
source: yuque
yuque_url: "https://www.yuque.com/baitangcoffee/blog/memory-checkpoint"
yuque_id: 295170330
---

正文不应被导入
`,
}

export function writeBlogFixtures(env) {
  const blogRepoDir = path.join(env.root, 'blog')
  fs.mkdirSync(path.join(blogRepoDir, 'docs'), { recursive: true })
  fs.mkdirSync(path.join(blogRepoDir, 'ai'), { recursive: true })
  fs.writeFileSync(path.join(blogRepoDir, 'docs', 'topic-pool.md'), TOPIC_POOL_FIXTURE)
  for (const [name, content] of Object.entries(LEGACY_AI_FILES)) {
    fs.writeFileSync(path.join(blogRepoDir, 'ai', name), content)
  }
  return blogRepoDir
}

export function makeStubSiteAdapter(overrides = {}) {
  const calls = { preflight: 0, prepare: 0, gateA: 0, publish: 0, healthCheck: 0 }
  const state = { checks: overrides.checks ?? [], publishResult: overrides.publishResult ?? null, publishError: overrides.publishError ?? null, gateAResult: overrides.gateAResult ?? null }
  return {
    id: 'site-vitepress',
    name: 'Stub 站点',
    tier: 'auto',
    capabilities: { tier: 'auto', canPublish: true },
    configSchema: { type: 'object', properties: { blogRepoDir: { type: 'string' }, branch: { type: 'string' }, siteBaseUrl: { type: 'string' }, pagesRepoUrl: { type: 'string' } }, additionalProperties: false },
    calls,
    state,
    async preflight(ctx) {
      calls.preflight += 1
      const checks = typeof state.checks === 'function' ? state.checks(ctx) : state.checks
      return { checks, gateStatus: buildGateStatus(checks) }
    },
    async prepare(ctx) {
      calls.prepare += 1
      if (typeof overrides.prepare === 'function') return overrides.prepare(ctx)
      return { artifacts: [], summary: { stub: true } }
    },
    async gateA(ctx) {
      calls.gateA += 1
      if (typeof state.gateAResult === 'function') return state.gateAResult(ctx)
      if (state.gateAResult) return state.gateAResult
      if (typeof overrides.gateA === 'function') return overrides.gateA(ctx)
      return { commitBefore: 'aaaaaaa', commitAfter: 'bbbbbbb', changedFiles: ['docs/ai/demo.md', '.vitepress/dist/ai/demo.html'], artifactPaths: ['.vitepress/dist/ai/demo.html'], review: { ok: true } }
    },
    async publish(ctx) {
      calls.publish += 1
      if (state.publishError) throw state.publishError
      if (typeof state.publishResult === 'function') return state.publishResult(ctx)
      if (state.publishResult) return state.publishResult
      return { ok: true, targetUrl: ctx?.options?.targetUrl ?? 'https://example.test/ai/2026-12-16-demo.html', deploySha: 'deadbeef1234' }
    },
    async healthCheck() { calls.healthCheck += 1; return { ok: true, checks: [{ id: 'stub', severity: 'info', blocks: [], message: 'stub healthy' }] } },
  }
}

export function makeStubWechatAdapter(overrides = {}) {
  const calls = { preflight: 0, prepare: 0, publish: 0 }
  const state = { checks: overrides.checks ?? [] }
  return {
    id: 'wechat',
    name: 'Stub 微信',
    tier: 'export',
    capabilities: { tier: 'export', canDraft: false, canPublish: false, canUpdate: false, draftPushImplemented: false, verifiedAt: null },
    configSchema: { type: 'object', properties: { themeId: { type: 'string' }, brandName: { type: 'string' } }, additionalProperties: false },
    calls,
    state,
    async preflight() {
      calls.preflight += 1
      const checks = typeof state.checks === 'function' ? state.checks() : state.checks
      return { checks, gateStatus: buildGateStatus(checks) }
    },
    async prepare(ctx) { calls.prepare += 1; return { artifacts: [], summary: { stub: true, channel: 'wechat' } } },
    async publish() { calls.publish += 1; throw new Error('wechat publish must not be called') },
    async healthCheck() { return { ok: true, checks: [] } },
  }
}

export async function createT5Host(overrides = {}) {
  const env = overrides.env ?? makeTempEnv('pcw-test-t5-')
  const blogRepoDir = overrides.blogRepoDir ?? writeBlogFixtures(env)
  const adapters = {
    ...(overrides.useDefaultSiteAdapter ? {} : { 'site-vitepress': overrides.siteAdapter ?? makeStubSiteAdapter() }),
    ...(overrides.wechatAdapter ? { wechat: overrides.wechatAdapter } : {}),
    ...(overrides.adapters ?? {}),
  }
  const config = {
    blogRepoDir,
    siteBaseUrl: 'https://example.test',
    ...(overrides.config ?? {}),
  }
  let now = overrides.startTime ?? 1797445600000
  const clock = overrides.clock ?? { now: () => now, nowIso: () => new Date(now).toISOString() }
  let yuqueSource = overrides.yuqueSource
  if (yuqueSource === undefined && overrides.useRealYuqueSource !== true) {
    yuqueSource = {
      async fetchDocument({ article }) {
        const title = article?.title ?? '默认标题'
        return {
          title,
          body: `---\nblog: true\nstatus: draft\ntopic: AI\ndate: 2026-12-16\nslug: ${article?.slug ?? 'demo'}\n---\n\n# ${title}\n\n正文内容 ${now}\n`,
          updated_at: '2026-12-16T08:00:00.000Z',
        }
      },
    }
  }
  const deps = {
    clock,
    ...(yuqueSource !== undefined ? { yuqueSource } : {}),
    ...(overrides.fetch ? { fetch: overrides.fetch } : {}),
    ...(overrides.deps ?? {}),
    adapters,
  }
  const host = await createTestHost({ env, config, deps, ...(overrides.hostOptions ?? {}) })
  const api = (method, subpath, body, extraHeaders = {}) => host.request(method, `/content-api${subpath}`, body, {
    headers: { origin: host.url, 'x-pcw': '1', ...extraHeaders },
  })
  return { host, env, api, clock, setNow: (value) => { now = value }, getNow: () => now, blogRepoDir, siteAdapter: adapters['site-vitepress'] ?? host.services.defaultAdapters?.['site-vitepress'] ?? null }
}

export async function createArticleWithVersion(ctx, { title = 'T5 测试文章', slug = 't5-demo', body, refresh = true } = {}) {
  const { api, host } = ctx
  const created = await api('POST', '/articles', { title, slug })
  if (created.status !== 200) throw new Error(`create article failed: ${created.status} ${created.text}`)
  let article = created.json.data
  let version = null
  if (refresh) {
    const refreshed = await api('POST', `/articles/${article.id}/yuque/refresh`, {})
    if (refreshed.status !== 200) throw new Error(`refresh failed: ${refreshed.status} ${refreshed.text}`)
    const result = refreshed.json.data
    version = result.version
    article = result.article
  }
  return { article, version }
}

export async function makeReadyArticle(ctx, options = {}) {
  const { api, host } = ctx
  const { article, version } = await createArticleWithVersion(ctx, options)
  const drafting = await api('POST', `/articles/${article.id}/status`, { to: 'drafting', reason: 'test' })
  if (drafting.status !== 200) throw new Error(`status drafting failed: ${drafting.status} ${drafting.text}`)
  const preflight = await api('POST', `/articles/${article.id}/preflight`, { advance: true })
  if (preflight.status !== 200) throw new Error(`preflight failed: ${preflight.status} ${preflight.text}`)
  const detail = await api('GET', `/articles/${article.id}`)
  return { article: detail.json.data, version }
}

export async function prepareSitePreview(ctx, articleId) {
  const { api, host } = ctx
  const prepared = await api('POST', `/articles/${articleId}/prepare`, { channelId: 'site-vitepress' })
  if (prepared.status !== 200) throw new Error(`prepare failed: ${prepared.status} ${prepared.text}`)
  const jobId = prepared.json.data.jobId
  await host.services.queue.waitForJob(jobId, { timeoutMs: 5000 })
  const job = await host.services.jobs.get(jobId)
  return { jobId, job }
}
