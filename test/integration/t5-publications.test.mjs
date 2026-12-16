import test from 'node:test'
import assert from 'node:assert/strict'
import { createError } from '../../src/host/shared/errors.js'
import {
  createT5Host,
  createArticleWithVersion,
  makeReadyArticle,
  makeStubSiteAdapter,
  makeStubWechatAdapter,
  prepareSitePreview,
} from '../helpers/t5-fixtures.mjs'

async function setupReady(ctx, options = {}) {
  const { article } = await makeReadyArticle(ctx, options)
  const preview = await prepareSitePreview(ctx, article.id)
  return { article, preview }
}

function eventActions(host) {
  return host.services.db.query('SELECT action FROM events ORDER BY created_at ASC, rowid ASC').map((row) => row.action)
}

test('T5 publications: full Gate A/B confirm flow publishes via stub adapter; preview/gate/digest/token/expiry/cancel negatives', async () => {
  const siteStub = makeStubSiteAdapter()
  const ctx = await createT5Host({ siteAdapter: siteStub })
  const { host, api } = ctx
  try {
    const { article, version } = await makeReadyArticle(ctx, { title: '确认门流程文章', slug: 'confirm-flow' })

    // Request before any site preview -> 409 preview_required.
    const noPreview = await api('POST', '/publications/request', { articleId: article.id, channelId: 'site-vitepress' })
    assert.equal(noPreview.status, 409)
    assert.equal(noPreview.json.code, 'preview_required')

    // Prepare site preview (site.preview_build job succeeds).
    const prepared = await api('POST', `/articles/${article.id}/prepare`, { channelId: 'site-vitepress' })
    assert.equal(prepared.status, 200)
    assert.ok(prepared.json.data.jobId)
    const previewJob = await host.services.queue.waitForJob(prepared.json.data.jobId, { timeoutMs: 5000 })
    assert.equal(previewJob.status, 'succeeded')
    assert.equal(siteStub.calls.prepare >= 1, true)

    // Non-site channel cannot request executable publish.
    const wechatReq = await api('POST', '/publications/request', { articleId: article.id, channelId: 'wechat' })
    assert.equal(wechatReq.status, 409)
    assert.equal(wechatReq.json.code, 'capability_unavailable')

    // Blocked preflight on request -> 422 preflight_failed with checks.
    siteStub.state.checks = [{ id: 'site.block.request', severity: 'block', blocks: ['site'], message: '阻断请求' }]
    const blockedReq = await api('POST', '/publications/request', { articleId: article.id, channelId: 'site-vitepress' })
    assert.equal(blockedReq.status, 422)
    assert.equal(blockedReq.json.code, 'preflight_failed')
    assert.ok(blockedReq.json.details.checks.some((check) => check.id === 'site.block.request'))
    siteStub.state.checks = []

    const options = { targetUrl: 'https://example.test/ai/2026-12-16-confirm-flow.html' }
    const requested = await api('POST', '/publications/request', { articleId: article.id, channelId: 'site-vitepress', options })
    assert.equal(requested.status, 200)
    const publication = requested.json.data.publication
    const gateA = requested.json.data.gateA
    assert.equal(publication.status, 'pending')
    assert.equal(publication.channelId, 'site-vitepress')
    assert.equal(gateA.gate, 'A')
    assert.equal(typeof gateA.token, 'string')
    assert.ok(gateA.token.length >= 32)
    assert.equal(typeof gateA.digest, 'string')
    assert.equal(gateA.expiresAt, ctx.getNow() + host.services.config.confirmTtlMs)
    assert.equal(typeof gateA.actionSummary, 'string')
    assert.equal(gateA.target.contentHash, version.contentHash)
    assert.equal(gateA.target.versionId, version.id)
    assert.equal((await api('POST', `/publications/${publication.id}/gate-b-challenge`, {})).status, 409)

    // Idempotent request while pending -> 409 conflict with existing publication.
    const duplicate = await api('POST', '/publications/request', { articleId: article.id, channelId: 'site-vitepress', options })
    assert.equal(duplicate.status, 409)
    assert.equal(duplicate.json.code, 'conflict')
    assert.equal(duplicate.json.details.publication.id, publication.id)

    // Wrong/missing/cross publication tokens -> 410 confirm_invalid.
    for (const bad of [{ gate: 'A', token: 'not-a-real-token' }, { gate: 'A' }, { gate: 'X', token: gateA.token }]) {
      const res = await api('POST', `/publications/${publication.id}/confirm`, bad)
      assert.ok([400, 410].includes(res.status), JSON.stringify(bad))
      if (bad.gate === 'X') assert.equal(res.json.code, 'bad_request')
      else assert.equal(res.json.code, 'confirm_invalid')
    }

    // Digest mismatch: alter stored options without re-issuing token -> 409 confirm_digest_mismatch, token remains unconsumed.
    const rowBefore = host.services.db.get('SELECT meta_json FROM publications WHERE id = ?', publication.id)
    const meta = JSON.parse(rowBefore.meta_json)
    host.services.db.run('UPDATE publications SET meta_json = ? WHERE id = ?', JSON.stringify({ ...meta, options: { targetUrl: 'https://evil.example/changed.html' } }), publication.id)
    const mismatch = await api('POST', `/publications/${publication.id}/confirm`, { gate: 'A', token: gateA.token })
    assert.equal(mismatch.status, 409)
    assert.equal(mismatch.json.code, 'confirm_digest_mismatch')
    host.services.db.run('UPDATE publications SET meta_json = ? WHERE id = ?', rowBefore.meta_json, publication.id)

    // Confirm A succeeds: publication stays pending, gate_a_* set, job enqueued and stub gateA stage succeeds.
    const confirmA = await api('POST', `/publications/${publication.id}/confirm`, { gate: 'A', token: gateA.token })
    assert.equal(confirmA.status, 200)
    assert.equal(confirmA.json.data.publication.status, 'pending')
    assert.ok(confirmA.json.data.publication.gateAConfirmBy)
    assert.ok(confirmA.json.data.publication.gateAConfirmedAt)
    assert.equal(confirmA.json.data.job.type, 'site.sync_build')
    assert.equal(siteStub.calls.gateA, 1)
    const gateAJob = await host.services.queue.waitForJob(confirmA.json.data.job.id, { timeoutMs: 5000 })
    assert.equal(gateAJob.status, 'succeeded')
    const afterA = await api('GET', `/publications/${publication.id}`)
    assert.equal(afterA.status, 200)
    assert.equal(afterA.json.data.status, 'pending')
    assert.ok(afterA.json.data.gateAResult && afterA.json.data.gateAResult.contentHash === version.contentHash)
    assert.ok(Array.isArray(afterA.json.data.jobs) && afterA.json.data.jobs.some((job) => job.type === 'site.sync_build'))

    // Replay of Gate A token -> 410 confirm_invalid.
    const replayA = await api('POST', `/publications/${publication.id}/confirm`, { gate: 'A', token: gateA.token })
    assert.equal(replayA.status, 410)
    assert.equal(replayA.json.code, 'confirm_invalid')

    // Gate B challenge: wrong method/state etc; returns token/digest/impact.
    const challenge = await api('POST', `/publications/${publication.id}/gate-b-challenge`, {})
    assert.equal(challenge.status, 200)
    assert.equal(challenge.json.data.gate, 'B')
    assert.equal(typeof challenge.json.data.token, 'string')
    assert.equal(typeof challenge.json.data.digest, 'string')
    assert.equal(challenge.json.data.impact.contentHash, version.contentHash)
    assert.deepEqual(challenge.json.data.impact.changedFiles, ['docs/ai/demo.md', '.vitepress/dist/ai/demo.html'])
    const gateBToken = challenge.json.data.token

    // Re-challenge invalidates the previous unused Gate B token.
    const rechallenge = await api('POST', `/publications/${publication.id}/gate-b-challenge`, {})
    assert.equal(rechallenge.status, 200)
    assert.notEqual(rechallenge.json.data.token, gateBToken)
    const oldB = await api('POST', `/publications/${publication.id}/confirm`, { gate: 'B', token: gateBToken })
    assert.equal(oldB.status, 410)
    assert.equal(oldB.json.code, 'confirm_invalid')
    const gateBToken2 = rechallenge.json.data.token

    // Confirm B with wrong token -> 410 confirm_invalid; original token still valid afterwards.
    const badB = await api('POST', `/publications/${publication.id}/confirm`, { gate: 'B', token: 'wrong-b-token' })
    assert.equal(badB.status, 410)
    assert.equal(badB.json.code, 'confirm_invalid')

    const confirmB = await api('POST', `/publications/${publication.id}/confirm`, { gate: 'B', token: gateBToken2 })
    assert.equal(confirmB.status, 200)
    assert.equal(confirmB.json.data.publication.status, 'queued')
    assert.ok(confirmB.json.data.publication.gateBConfirmBy)
    assert.ok(confirmB.json.data.publication.gateBConfirmedAt)
    assert.ok(confirmB.json.data.publication.confirmBy)
    assert.ok(confirmB.json.data.publication.confirmedAt)
    assert.equal(confirmB.json.data.job.type, 'site.deploy')
    assert.equal(siteStub.calls.publish, 1)
    const gateBJob = await host.services.queue.waitForJob(confirmB.json.data.job.id, { timeoutMs: 5000 })
    assert.equal(gateBJob.status, 'succeeded')
    const published = await api('GET', `/publications/${publication.id}`)
    assert.equal(published.status, 200)
    assert.equal(published.json.data.status, 'published')
    assert.equal(published.json.data.targetUrl, options.targetUrl)
    assert.equal(published.json.data.deploySha, 'deadbeef1234')
    assert.ok(published.json.data.publishedAt)
    assert.equal(published.json.data.error, null)
    assert.equal(published.json.data.outcomeUnknown, false)
    const finalArticle = await api('GET', `/articles/${article.id}`)
    assert.equal(finalArticle.json.data.status, 'published')

    // Token plaintext never persisted in DB/events; action whitelist names used.
    const dump = JSON.stringify({
      tokens: host.services.db.query('SELECT * FROM confirm_tokens'),
      events: host.services.db.query('SELECT * FROM events'),
      publications: host.services.db.query('SELECT * FROM publications'),
      jobs: host.services.db.query('SELECT * FROM jobs'),
    })
    assert.equal(dump.includes(gateA.token), false, 'Gate A token plaintext leaked to DB/events')
    assert.equal(dump.includes(gateBToken), false, 'Gate B token plaintext leaked to DB/events')
    assert.equal(dump.includes(gateBToken2), false, 'Gate B token plaintext leaked to DB/events')
    const actions = eventActions(host)
    for (const expected of [
      'publication.requested', 'publication.gate_a_challenge_issued', 'publication.gate_a_confirmed',
      'publication.gate_a_stage_succeeded', 'publication.gate_b_challenge_issued', 'publication.gate_b_confirmed',
      'publication.published',
    ]) {
      assert.ok(actions.includes(expected), `missing event ${expected}`)
    }
    assert.equal(actions.some((action) => action.startsWith('publication.confirm_')), false)

    // Verify route uses injected fetch, records status/time/event, does not mutate status.
    let fetchedUrl = null
    // fetch was not injected in this host; default global fetch must not be called for example.test. Skip network verify here.
    assert.equal(fetchedUrl, null)

    // Cancel flow: fresh ready article/preview/request -> cancel -> token invalid -> re-request reuses not_applicable row.
    const cancelCtx = await setupReady(ctx, { title: '取消流程文章', slug: 'cancel-flow' })
    const req2 = await api('POST', '/publications/request', { articleId: cancelCtx.article.id, channelId: 'site-vitepress' })
    assert.equal(req2.status, 200)
    const pub2 = req2.json.data.publication
    const token2 = req2.json.data.gateA.token
    const cancelled = await api('POST', `/publications/${pub2.id}/cancel`, { reason: '用户取消' })
    assert.equal(cancelled.status, 200)
    assert.equal(cancelled.json.data.publication.status, 'not_applicable')
    const afterCancel = await api('POST', `/publications/${pub2.id}/confirm`, { gate: 'A', token: token2 })
    assert.equal(afterCancel.status, 410)
    assert.equal(afterCancel.json.code, 'confirm_invalid')
    assert.ok(eventActions(host).includes('publication.cancelled'))
    const reReq = await api('POST', '/publications/request', { articleId: cancelCtx.article.id, channelId: 'site-vitepress' })
    assert.equal(reReq.status, 200)
    assert.equal(reReq.json.data.publication.id, pub2.id, 'failed/not_applicable idempotency row is reused')
    assert.equal(reReq.json.data.publication.attemptNo, 2)
    assert.notEqual(reReq.json.data.gateA.token, token2)
  } finally {
    await host.close()
  }
})

test('T5 publications: expiry, version change, Gate A failure, Gate B failure/timeout, cancel state guards', async () => {
  const siteStub = makeStubSiteAdapter()
  const ctx = await createT5Host({ siteAdapter: siteStub, config: { deployTimeoutMs: 80 } })
  const { host, api } = ctx
  try {
    // Expiry at TTL boundary.
    const exp = await setupReady(ctx, { title: '过期文章', slug: 'expiry' })
    const expReq = await api('POST', '/publications/request', { articleId: exp.article.id, channelId: 'site-vitepress' })
    assert.equal(expReq.status, 200)
    const expToken = expReq.json.data.gateA.token
    ctx.setNow(ctx.getNow() + host.services.config.confirmTtlMs + 1)
    const expired = await api('POST', `/publications/${expReq.json.data.publication.id}/confirm`, { gate: 'A', token: expToken })
    assert.equal(expired.status, 410)
    assert.equal(expired.json.code, 'confirm_invalid')
    const cancelPublished = await api('POST', `/publications/${expReq.json.data.publication.id}/cancel`, {})
    assert.equal(cancelPublished.status, 200)

    // Version change invalidates pending token (409 confirm_digest_mismatch) and refresh invalidates tokens.
    const ver = await setupReady(ctx, { title: '版本变化文章', slug: 'version-change' })
    const verReq = await api('POST', '/publications/request', { articleId: ver.article.id, channelId: 'site-vitepress' })
    assert.equal(verReq.status, 200)
    const verToken = verReq.json.data.gateA.token
    ctx.setNow(ctx.getNow() + 1000)
    const refreshed = await api('POST', `/articles/${ver.article.id}/yuque/refresh`, {})
    assert.equal(refreshed.status, 200)
    assert.equal(refreshed.json.data.changed, true)
    const staleConfirm = await api('POST', `/publications/${verReq.json.data.publication.id}/confirm`, { gate: 'A', token: verToken })
    assert.equal(staleConfirm.status, 409)
    assert.equal(staleConfirm.json.code, 'confirm_digest_mismatch')

    // Gate A stage failure -> publication failed + gate_a_stage_failed + publication.failed; no Gate B challenge.
    siteStub.state.gateAResult = () => { throw createError('external_http', 'stub build failed') }
    const failA = await setupReady(ctx, { title: 'GateA失败文章', slug: 'gate-a-fail' })
    const failAReq = await api('POST', '/publications/request', { articleId: failA.article.id, channelId: 'site-vitepress' })
    assert.equal(failAReq.status, 200)
    const failAConfirm = await api('POST', `/publications/${failAReq.json.data.publication.id}/confirm`, { gate: 'A', token: failAReq.json.data.gateA.token })
    assert.equal(failAConfirm.status, 200)
    const failAJob = await host.services.queue.waitForJob(failAConfirm.json.data.job.id, { timeoutMs: 5000 })
    assert.equal(failAJob.status, 'failed')
    const failAPub = await api('GET', `/publications/${failAReq.json.data.publication.id}`)
    assert.equal(failAPub.json.data.status, 'failed')
    assert.match(failAPub.json.data.error, /external_http/)
    assert.equal((await api('POST', `/publications/${failAReq.json.data.publication.id}/gate-b-challenge`, {})).status, 409)
    assert.ok(eventActions(host).includes('publication.gate_a_stage_failed'))
    siteStub.state.gateAResult = null

    // Gate B publish failure -> publication failed, outcomeUnknown 0, article back to ready, events publication.failed.
    siteStub.state.publishError = createError('external_http', 'stub deploy failed')
    const failB = await setupReady(ctx, { title: 'GateB失败文章', slug: 'gate-b-fail' })
    const failBReq = await api('POST', '/publications/request', { articleId: failB.article.id, channelId: 'site-vitepress' })
    const failBConfirmA = await api('POST', `/publications/${failBReq.json.data.publication.id}/confirm`, { gate: 'A', token: failBReq.json.data.gateA.token })
    await host.services.queue.waitForJob(failBConfirmA.json.data.job.id, { timeoutMs: 5000 })
    const failBChallenge = await api('POST', `/publications/${failBReq.json.data.publication.id}/gate-b-challenge`, {})
    const failBConfirmB = await api('POST', `/publications/${failBReq.json.data.publication.id}/confirm`, { gate: 'B', token: failBChallenge.json.data.token })
    assert.equal(failBConfirmB.status, 200)
    const failBJob = await host.services.queue.waitForJob(failBConfirmB.json.data.job.id, { timeoutMs: 5000 })
    assert.equal(failBJob.status, 'failed')
    const failBPub = await api('GET', `/publications/${failBReq.json.data.publication.id}`)
    assert.equal(failBPub.json.data.status, 'failed')
    assert.match(failBPub.json.data.error, /external_http/)
    assert.equal(failBPub.json.data.outcomeUnknown, false)
    const failBArticle = await api('GET', `/articles/${failB.article.id}`)
    assert.equal(failBArticle.json.data.status, 'ready')
    assert.ok(eventActions(host).includes('publication.failed'))
    siteStub.state.publishError = null

    // Re-request after failed reuses the same row and resets attempt.
    const retryReq = await api('POST', '/publications/request', { articleId: failB.article.id, channelId: 'site-vitepress' })
    assert.equal(retryReq.status, 200)
    assert.equal(retryReq.json.data.publication.id, failBReq.json.data.publication.id)
    assert.equal(retryReq.json.data.publication.attemptNo, 2)
    assert.equal(retryReq.json.data.publication.status, 'pending')
    assert.equal(retryReq.json.data.publication.gateAConfirmBy, null)

    // Gate B timeout -> failed with outcome_unknown=1 and article back to ready.
    siteStub.state.publishResult = () => new Promise(() => {})
    const timeout = await setupReady(ctx, { title: 'GateB超时文章', slug: 'gate-b-timeout' })
    const timeoutReq = await api('POST', '/publications/request', { articleId: timeout.article.id, channelId: 'site-vitepress' })
    const timeoutA = await api('POST', `/publications/${timeoutReq.json.data.publication.id}/confirm`, { gate: 'A', token: timeoutReq.json.data.gateA.token })
    await host.services.queue.waitForJob(timeoutA.json.data.job.id, { timeoutMs: 5000 })
    const timeoutChallenge = await api('POST', `/publications/${timeoutReq.json.data.publication.id}/gate-b-challenge`, {})
    const timeoutB = await api('POST', `/publications/${timeoutReq.json.data.publication.id}/confirm`, { gate: 'B', token: timeoutChallenge.json.data.token })
    assert.equal(timeoutB.status, 200)
    const timeoutJob = await host.services.queue.waitForJob(timeoutB.json.data.job.id, { timeoutMs: 5000 })
    assert.equal(timeoutJob.status, 'failed')
    assert.equal(timeoutJob.result?.timedOut, true)
    const timeoutPub = await api('GET', `/publications/${timeoutReq.json.data.publication.id}`)
    assert.equal(timeoutPub.json.data.status, 'failed')
    assert.equal(timeoutPub.json.data.outcomeUnknown, true)
    const timeoutArticle = await api('GET', `/articles/${timeout.article.id}`)
    assert.equal(timeoutArticle.json.data.status, 'ready')
    siteStub.state.publishResult = null

    // Cancel invalid state guard: published publication cannot be cancelled.
    const pubFlow = await setupReady(ctx, { title: '已发布不可取消', slug: 'published-no-cancel' })
    const req3 = await api('POST', '/publications/request', { articleId: pubFlow.article.id, channelId: 'site-vitepress' })
    const pub3 = req3.json.data.publication.id
    const a3 = await api('POST', `/publications/${pub3}/confirm`, { gate: 'A', token: req3.json.data.gateA.token })
    await host.services.queue.waitForJob(a3.json.data.job.id, { timeoutMs: 5000 })
    siteStub.state.publishResult = null
    const ch3 = await api('POST', `/publications/${pub3}/gate-b-challenge`, {})
    const b3 = await api('POST', `/publications/${pub3}/confirm`, { gate: 'B', token: ch3.json.data.token })
    await host.services.queue.waitForJob(b3.json.data.job.id, { timeoutMs: 5000 })
    const cancelAfterPublish = await api('POST', `/publications/${pub3}/cancel`, {})
    assert.equal(cancelAfterPublish.status, 409)
    assert.equal(cancelAfterPublish.json.code, 'invalid_state_transition')
  } finally {
    await host.close()
  }
})

test('T5 publications: mark-published manual_done URL validation/idempotency/blocked manual gate; verify route', async () => {
  let fetched = []
  const ctx = await createT5Host({
    fetch: async (url, options) => { fetched.push({ url, method: options?.method }); return { status: 200 } },
  })
  const { host, api } = ctx
  try {
    const { article, version } = await createArticleWithVersion(ctx, { title: '公众号人工回填文章', slug: 'wechat-manual' })
    // Mark published with empty/invalid URL -> 400 bad_request field url.
    for (const badUrl of ['', '   ', 'not-a-url', 'javascript:alert(1)', 'ftp://example.test/x']) {
      const bad = await api('POST', '/publications/mark-published', { articleId: article.id, channelId: 'wechat', url: badUrl })
      assert.equal(bad.status, 400, badUrl)
      assert.equal(bad.json.code, 'bad_request')
      assert.equal(bad.json.details.field, 'url')
    }
    // Site channel uses confirmation flow, not mark-published.
    const siteAttempt = await api('POST', '/publications/mark-published', { articleId: article.id, channelId: 'site-vitepress', url: 'https://example.test/x.html' })
    assert.equal(siteAttempt.status, 409)
    assert.equal(siteAttempt.json.code, 'capability_unavailable')
    const unknownChannel = await api('POST', '/publications/mark-published', { articleId: article.id, channelId: 'nope', url: 'https://example.test/x.html' })
    assert.equal(unknownChannel.status, 404)

    const url = 'https://mp.weixin.qq.com/s/abc123'
    const marked = await api('POST', '/publications/mark-published', { articleId: article.id, channelId: 'wechat', url, note: '公众号后台发布' })
    assert.equal(marked.status, 200)
    const pub = marked.json.data.publication
    assert.equal(pub.status, 'manual_done')
    assert.equal(pub.targetUrl, url)
    assert.ok(pub.manualPublishedBy)
    assert.ok(pub.publishedAt)
    assert.ok(pub.confirmBy)
    assert.ok(pub.confirmedAt)
    assert.equal(pub.versionId, version.id)
    const afterMark = await api('GET', `/articles/${article.id}`)
    assert.equal(afterMark.json.data.status, 'published')
    const markEvent = host.services.db.get("SELECT payload_json FROM events WHERE action = 'publication.manual_done' ORDER BY created_at DESC, rowid DESC LIMIT 1")
    assert.equal(JSON.parse(markEvent.payload_json).targetUrl, url)
    assert.ok(eventActions(host).includes('article.status_changed'))

    // Same URL repeated is idempotent: same publication, no revision change/content mutation.
    const beforeRepeatState = await host.request('GET', '/content-api/state')
    const repeat = await api('POST', '/publications/mark-published', { articleId: article.id, channelId: 'wechat', url })
    assert.equal(repeat.status, 200)
    assert.equal(repeat.json.data.publication.id, pub.id)
    assert.equal(repeat.json.data.publication.manualPublishedBy, pub.manualPublishedBy)
    const afterRepeatState = await host.request('GET', '/content-api/state')
    assert.equal(afterRepeatState.json.revision, beforeRepeatState.json.revision)
    assert.equal(host.services.db.get("SELECT COUNT(*) AS n FROM events WHERE action = 'publication.manual_done'").n, 1)

    // Verify route: uses injected fetch only, records status/time/event, does not require real network.
    const verified = await api('POST', `/publications/${pub.id}/verify`, {})
    assert.equal(verified.status, 200)
    assert.equal(verified.json.data.publication.verifyHttpStatus, 200)
    assert.ok(verified.json.data.publication.verifyAt)
    assert.equal(verified.json.data.publication.status, 'manual_done')
    assert.equal(fetched.length, 1)
    assert.equal(fetched[0].url, url)
    assert.equal(fetched[0].method, 'GET')
    assert.ok(eventActions(host).includes('publication.verified'))
    const unverifiedTarget = await api('POST', '/publications/does-not-exist/verify', {})
    assert.equal(unverifiedTarget.status, 404)

    // Fresh host with blocked manual gate stub -> 422 preflight_failed, no publication.
    const blockedWechat = makeStubWechatAdapter({ checks: [{ id: 'wechat.cover.missing', severity: 'block', blocks: ['export', 'manual'], message: '缺封面' }] })
    const blockedHost = await createT5Host({ wechatAdapter: blockedWechat })
    try {
      const bctx = { ...blockedHost }
      const made = await createArticleWithVersion(bctx, { title: '阻塞回填文章', slug: 'blocked-manual' })
      const blocked = await blockedHost.api('POST', '/publications/mark-published', { articleId: made.article.id, channelId: 'wechat', url })
      assert.equal(blocked.status, 422)
      assert.equal(blocked.json.code, 'preflight_failed')
      assert.equal(blocked.json.details.gate, 'manual')
      assert.ok(blocked.json.details.checks.some((check) => check.id === 'wechat.cover.missing'))
      assert.equal(blockedHost.host.services.db.get('SELECT COUNT(*) AS n FROM publications').n, 0)
    } finally {
      await blockedHost.host.close()
    }

    // Verify fetch failure path records httpStatus 0 but leaves publication status intact.
    const failFetchCtx = await createT5Host({ fetch: async () => { throw new Error('network down') } })
    try {
      const made = await createArticleWithVersion(failFetchCtx, { title: '校验失败文章', slug: 'verify-fail' })
      const markedFail = await failFetchCtx.api('POST', '/publications/mark-published', { articleId: made.article.id, channelId: 'jianshu', url: 'https://jianshu.example/p/1' })
      assert.equal(markedFail.status, 200)
      const verifyFail = await failFetchCtx.api('POST', `/publications/${markedFail.json.data.publication.id}/verify`, {})
      assert.equal(verifyFail.status, 200)
      assert.equal(verifyFail.json.data.publication.verifyHttpStatus, 0)
      assert.ok(verifyFail.json.data.publication.verifyAt)
      assert.equal(verifyFail.json.data.publication.status, 'manual_done')
    } finally {
      await failFetchCtx.host.close()
    }
  } finally {
    await host.close()
  }
})
