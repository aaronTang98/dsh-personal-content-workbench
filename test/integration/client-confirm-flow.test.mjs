import test from 'node:test'
import assert from 'node:assert/strict'
import { createContentApi, executeGateConfirm } from '../../src/client/api.js'
import { createT5Host, createArticleWithVersion, makeReadyArticle, prepareSitePreview } from '../helpers/t5-fixtures.mjs'

function assertNoSnake(value, pathText = '$') {
  if (Array.isArray(value)) { value.forEach((item, idx) => assertNoSnake(item, `${pathText}[${idx}]`)); return }
  if (value && typeof value === 'object') {
    for (const [key, child] of Object.entries(value)) {
      if (key === 'draft_push') continue
      assert.equal(/_/.test(key), false, `snake_case key at ${pathText}.${key}`)
      assertNoSnake(child, `${pathText}.${key}`)
    }
  }
}

function makeClientApi(host) {
  return createContentApi({ origin: host.url, fetchImpl: (url, init) => globalThis.fetch(url, init) })
}

test('T6 client API against real HTTP host: /state ETag/304, write with X-PCW, Chinese 422 error, camelCase-only', async () => {
  const ctx = await createT5Host()
  const { host, api: rawApi } = ctx
  try {
    const api = makeClientApi(host)
    const first = await api.getState()
    assert.equal(first.ok, true)
    assert.equal(first.status, 200)
    assert.match(first.etag, /^W\/"\d+"$/)
    assert.ok(Array.isArray(first.data.channels))
    assertNoSnake(first.data)

    const cached = await api.getState({ ifNoneMatch: first.etag })
    assert.equal(cached.ok, true)
    assert.equal(cached.status, 304)
    assert.equal(cached.notModified, true)
    assert.equal(cached.data, null)

    const created = await api.createIdea({ title: '客户端 API 选题' })
    assert.equal(created.ok, true)
    assert.equal(created.data.title, '客户端 API 选题')
    assert.ok(created.revision > first.revision)
    const afterWrite = await api.getState({ ifNoneMatch: first.etag })
    assert.equal(afterWrite.ok, true)
    assert.equal(afterWrite.notModified, false)
    assert.notEqual(afterWrite.etag, first.etag)
    assert.ok(afterWrite.data.ideas.some((idea) => idea.title === '客户端 API 选题'))
    assertNoSnake(afterWrite.data)

    // 422 Chinese preflight error through real HTTP + client normalization.
    const { article } = await createArticleWithVersion(ctx, { title: '客户端预检阻断', slug: 'client-preflight-blocked' })
    await rawApi('POST', `/articles/${article.id}/status`, { to: 'drafting' })
    ctx.siteAdapter.state.checks = [{ id: 'site.client.block', severity: 'block', blocks: ['site'], message: '客户端阻断' }]
    const blocked = await api.prepareArticle(article.id, { channelId: 'site-vitepress' })
    assert.equal(blocked.ok, false)
    assert.equal(blocked.status, 422)
    assert.equal(blocked.code, 'preflight_failed')
    assert.match(blocked.message, /预检未通过/)
    assert.ok(Array.isArray(blocked.details.checks))
    ctx.siteAdapter.state.checks = []
  } finally {
    await host.close()
  }
})

test('T6 ConfirmDialog API flow against real HTTP host: tool pending → gate-a-challenge → confirm A → poll job → gate-b-challenge → confirm B → poll → published; replay 410 Chinese', async () => {
  const ctx = await createT5Host()
  const { host, api: rawApi } = ctx
  try {
    const api = makeClientApi(host)
    const { article } = await makeReadyArticle(ctx, { title: 'T6 确认弹窗文章', slug: 't6-confirm-dialog' })
    await prepareSitePreview(ctx, article.id)
    const tool = host.workbench.tools.find((item) => item.name === 'content_request_publish')
    const pending = await tool.execute({ articleId: article.id, channelId: 'site-vitepress' })
    assert.equal(pending.ok, true)
    assert.equal(host.services.db.get('SELECT COUNT(*) AS n FROM confirm_tokens WHERE publication_id = ?', pending.publicationId).n, 0)

    const events = []
    const flowA = await executeGateConfirm({
      api,
      publicationId: pending.publicationId,
      gate: 'A',
      intervalMs: 2,
      sleep: async () => {},
      onChallenge: (challenge) => events.push(`challengeA:${challenge.target?.versionId}`),
      onConfirmed: (data) => events.push(`confirmA:${data.job?.type}`),
      onJobUpdate: (job) => events.push(`jobA:${job.status}`),
    })
    assert.equal(flowA.ok, true, JSON.stringify(flowA.error))
    assert.equal(flowA.stage, 'poll')
    assert.ok(events[0].startsWith('challengeA:'))
    assert.equal(events[1], 'confirmA:site.sync_build')
    assert.equal(flowA.publication.status, 'pending')
    assert.ok(flowA.publication.gateAConfirmBy)
    assert.ok(flowA.publication.gateAResult)

    const flowB = await executeGateConfirm({ api, publicationId: pending.publicationId, gate: 'B', intervalMs: 2, sleep: async () => {} })
    assert.equal(flowB.ok, true, JSON.stringify(flowB.error))
    assert.equal(flowB.confirmed.job.type, 'site.deploy')
    assert.equal(flowB.publication.status, 'published')
    assert.equal(flowB.publication.targetUrl, 'https://example.test/ai/2026-12-16-demo.html')
    const articleAfter = await api.getArticle(article.id)
    assert.equal(articleAfter.ok, true)
    assert.equal(articleAfter.data.status, 'published')
    assertNoSnake(articleAfter.data)

    // Replay of the consumed Gate A token via API client → 410 confirm_invalid with Chinese message.
    const replay = await api.confirmGate(pending.publicationId, 'A', flowA.challenge.token)
    assert.equal(replay.ok, false)
    assert.equal(replay.status, 410)
    assert.equal(replay.code, 'confirm_invalid')
    assert.match(replay.message, /过期|失效/)
    assert.ok(host.services.db.query("SELECT action FROM events WHERE action = 'publication.gate_a_challenge_issued'").length >= 1)

    // Request-created publication (already has Gate A token) also completes via ConfirmDialog flow (gate-a-challenge re-sign).
    const second = await makeReadyArticle(ctx, { title: 'T6 请求后确认文章', slug: 't6-confirm-request' })
    await prepareSitePreview(ctx, second.article.id)
    const requested = await api.requestPublication({ articleId: second.article.id, channelId: 'site-vitepress' })
    assert.equal(requested.ok, true)
    const reqFlowA = await executeGateConfirm({ api, publicationId: requested.data.publication.id, gate: 'A', intervalMs: 2, sleep: async () => {} })
    assert.equal(reqFlowA.ok, true, JSON.stringify(reqFlowA.error))
    assert.equal(reqFlowA.publication.status, 'pending')
    const state = await api.getState()
    assert.equal(state.ok, true)
    assertNoSnake(state.data)
  } finally {
    await host.close()
  }
})

test('T6 publication availability decorations: /state and /articles/:id expose gate A/B challenge availability and latestJobId through Gate A→B lifecycle', async () => {
  const ctx = await createT5Host()
  const { host } = ctx
  try {
    const api = makeClientApi(host)
    const { article } = await makeReadyArticle(ctx, { title: 'T6 发布单装饰字段', slug: 't6-decorations' })
    await prepareSitePreview(ctx, article.id)
    const tool = host.workbench.tools.find((item) => item.name === 'content_request_publish')
    const pending = await tool.execute({ articleId: article.id, channelId: 'site-vitepress' })
    assert.equal(pending.ok, true)
    const pubId = pending.publicationId

    const state1 = await api.getState()
    const pub1 = state1.data.articles.find((item) => item.id === article.id).publications.find((item) => item.id === pubId)
    assert.ok(pub1)
    assert.equal(pub1.gateAChallengeAvailable, true)
    assert.equal(pub1.gateBChallengeAvailable, false)
    assert.equal(pub1.latestJobId, null)
    const detail1 = await api.getArticle(article.id)
    const detailPub1 = detail1.data.publications.find((item) => item.id === pubId)
    assert.equal(detailPub1.gateAChallengeAvailable, true)
    assert.equal(detailPub1.gateBChallengeAvailable, false)
    assert.equal(detailPub1.latestJobId, null)

    const flowA = await executeGateConfirm({ api, publicationId: pubId, gate: 'A', intervalMs: 2, sleep: async () => {} })
    assert.equal(flowA.ok, true, JSON.stringify(flowA.error))
    const state2 = await api.getState()
    const pub2 = state2.data.articles.find((item) => item.id === article.id).publications.find((item) => item.id === pubId)
    assert.equal(pub2.status, 'pending')
    assert.equal(pub2.gateAChallengeAvailable, false)
    assert.equal(pub2.gateBChallengeAvailable, true)
    assert.equal(pub2.latestJobId, flowA.job.id)
    const detail2 = await api.getArticle(article.id)
    const detailPub2 = detail2.data.publications.find((item) => item.id === pubId)
    assert.equal(detailPub2.gateAChallengeAvailable, false)
    assert.equal(detailPub2.gateBChallengeAvailable, true)
    assert.equal(detailPub2.latestJobId, flowA.job.id)

    const flowB = await executeGateConfirm({ api, publicationId: pubId, gate: 'B', intervalMs: 2, sleep: async () => {} })
    assert.equal(flowB.ok, true, JSON.stringify(flowB.error))
    assert.equal(flowB.publication.status, 'published')
    const state3 = await api.getState()
    const pub3 = state3.data.articles.find((item) => item.id === article.id).publications.find((item) => item.id === pubId)
    assert.equal(pub3.status, 'published')
    assert.equal(pub3.gateAChallengeAvailable, false)
    assert.equal(pub3.gateBChallengeAvailable, false)
    assert.equal(pub3.latestJobId, flowB.job.id)
  } finally {
    await host.close()
  }
})
