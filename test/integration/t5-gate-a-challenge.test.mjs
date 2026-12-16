import test from 'node:test'
import assert from 'node:assert/strict'
import { createT5Host, createArticleWithVersion, makeReadyArticle, prepareSitePreview } from '../helpers/t5-fixtures.mjs'

async function pendingFromTool(ctx, options = {}) {
  const { host } = ctx
  const { article, version } = await makeReadyArticle(ctx, options)
  await prepareSitePreview(ctx, article.id)
  const tool = host.workbench.tools.find((item) => item.name === 'content_request_publish')
  const created = await tool.execute({ articleId: article.id, channelId: 'site-vitepress' })
  assert.equal(created.ok, true)
  return { article, version, publicationId: created.publicationId }
}

test('T5 gate-a-challenge: tool-created pending gets Gate A token via /gate-a-challenge; re-challenge invalidates old token; confirm A succeeds; no plaintext token', async () => {
  const ctx = await createT5Host()
  const { host, api } = ctx
  try {
    const { article, version, publicationId } = await pendingFromTool(ctx, { title: '工具 pending 补票文章', slug: 'tool-pending-challenge' })
    assert.equal(host.services.db.get('SELECT COUNT(*) AS n FROM confirm_tokens WHERE publication_id = ?', publicationId).n, 0)
    const before = await api('GET', `/publications/${publicationId}`)
    assert.equal(before.status, 200)
    assert.equal(before.json.data.status, 'pending')
    assert.equal(before.json.data.gateAChallengeAvailable, true)
    assert.equal(before.json.data.latestJobId !== undefined, true)

    const first = await api('POST', `/publications/${publicationId}/gate-a-challenge`, {})
    assert.equal(first.status, 200)
    assert.equal(first.json.data.gate, 'A')
    assert.equal(typeof first.json.data.token, 'string')
    assert.equal(typeof first.json.data.digest, 'string')
    assert.equal(first.json.data.expiresAt, ctx.getNow() + host.services.config.confirmTtlMs)
    assert.equal(typeof first.json.data.actionSummary, 'string')
    assert.equal(first.json.data.target.versionId, version.id)
    assert.equal(first.json.data.target.contentHash, version.contentHash)
    assert.equal(host.services.db.get('SELECT COUNT(*) AS n FROM confirm_tokens WHERE publication_id = ?', publicationId).n, 1)
    const issueEvent = host.services.db.get("SELECT payload_json FROM events WHERE action = 'publication.gate_a_challenge_issued' AND entity_id = ? ORDER BY rowid DESC LIMIT 1", publicationId)
    const issuePayload = JSON.parse(issueEvent.payload_json)
    assert.equal(issuePayload.gate, 'A')
    assert.equal(issuePayload.digest, first.json.data.digest)
    assert.equal(JSON.stringify(issuePayload).includes(first.json.data.token), false)

    // Re-challenge invalidates the old unused A token and issues a new one.
    const second = await api('POST', `/publications/${publicationId}/gate-a-challenge`, {})
    assert.equal(second.status, 200)
    assert.notEqual(second.json.data.token, first.json.data.token)
    const oldToken = await api('POST', `/publications/${publicationId}/confirm`, { gate: 'A', token: first.json.data.token })
    assert.equal(oldToken.status, 410)
    assert.equal(oldToken.json.code, 'confirm_invalid')

    const confirmA = await api('POST', `/publications/${publicationId}/confirm`, { gate: 'A', token: second.json.data.token })
    assert.equal(confirmA.status, 200)
    assert.equal(confirmA.json.data.publication.status, 'pending')
    assert.ok(confirmA.json.data.publication.gateAConfirmBy)
    assert.equal(confirmA.json.data.job.type, 'site.sync_build')
    await host.services.queue.waitForJob(confirmA.json.data.job.id, { timeoutMs: 5000 })
    const afterA = await api('GET', `/publications/${publicationId}`)
    assert.equal(afterA.json.data.status, 'pending')
    assert.ok(afterA.json.data.gateAResult)
    assert.equal(afterA.json.data.gateAChallengeAvailable, false)

    const afterConfirmed = await api('POST', `/publications/${publicationId}/gate-a-challenge`, {})
    assert.equal(afterConfirmed.status, 409)
    assert.equal(afterConfirmed.json.code, 'invalid_state_transition')

    const dump = JSON.stringify({
      tokens: host.services.db.query('SELECT * FROM confirm_tokens'),
      events: host.services.db.query('SELECT * FROM events'),
      jobs: host.services.db.query('SELECT * FROM jobs'),
      publications: host.services.db.query('SELECT * FROM publications'),
    })
    assert.equal(dump.includes(first.json.data.token), false)
    assert.equal(dump.includes(second.json.data.token), false)

    // Request conflict behavior is unchanged: active record still 409 conflict (no token via request).
    const duplicateRequest = await api('POST', '/publications/request', { articleId: article.id, channelId: 'site-vitepress' })
    assert.equal(duplicateRequest.status, 409)
    assert.equal(duplicateRequest.json.code, 'conflict')
    assert.equal(duplicateRequest.text.includes(second.json.data.token), false)
  } finally {
    await host.close()
  }
})

test('T5 gate-a-challenge negatives: cancelled/no-preview/version-changed reject; non-current versionId request/mark-published rejected', async () => {
  const ctx = await createT5Host()
  const { host, api } = ctx
  try {
    // cancelled publication -> invalid_state_transition.
    const cancelledCtx = await pendingFromTool(ctx, { title: '取消后补票文章', slug: 'cancelled-challenge' })
    await api('POST', `/publications/${cancelledCtx.publicationId}/cancel`, { reason: 'test' })
    const cancelledChallenge = await api('POST', `/publications/${cancelledCtx.publicationId}/gate-a-challenge`, {})
    assert.equal(cancelledChallenge.status, 409)
    assert.equal(cancelledChallenge.json.code, 'invalid_state_transition')
    const cancelledDetail = await api('GET', `/publications/${cancelledCtx.publicationId}`)
    assert.equal(cancelledDetail.json.data.gateAChallengeAvailable, false)

    // preview removed -> preview_required; gateAChallengeAvailable false.
    const noPreview = await pendingFromTool(ctx, { title: '无预览补票文章', slug: 'no-preview-challenge' })
    host.services.db.run("UPDATE jobs SET status = 'failed' WHERE article_id = ? AND type = 'site.preview_build'", noPreview.article.id)
    const noPreviewDetail = await api('GET', `/publications/${noPreview.publicationId}`)
    assert.equal(noPreviewDetail.json.data.gateAChallengeAvailable, false)
    const noPreviewChallenge = await api('POST', `/publications/${noPreview.publicationId}/gate-a-challenge`, {})
    assert.equal(noPreviewChallenge.status, 409)
    assert.equal(noPreviewChallenge.json.code, 'preview_required')

    // version changed after tool pending + challenge -> challenge rejects confirm_digest_mismatch and old token unusable.
    const versioned = await pendingFromTool(ctx, { title: '版本变化补票文章', slug: 'version-changed-challenge' })
    const issued = await api('POST', `/publications/${versioned.publicationId}/gate-a-challenge`, {})
    assert.equal(issued.status, 200)
    ctx.setNow(ctx.getNow() + 1000)
    const refreshed = await api('POST', `/articles/${versioned.article.id}/yuque/refresh`, {})
    assert.equal(refreshed.status, 200)
    assert.equal(refreshed.json.data.changed, true)
    const versionDetail = await api('GET', `/publications/${versioned.publicationId}`)
    assert.equal(versionDetail.json.data.gateAChallengeAvailable, false)
    const versionChallenge = await api('POST', `/publications/${versioned.publicationId}/gate-a-challenge`, {})
    assert.equal(versionChallenge.status, 409)
    assert.equal(versionChallenge.json.code, 'confirm_digest_mismatch')
    const oldConfirm = await api('POST', `/publications/${versioned.publicationId}/confirm`, { gate: 'A', token: issued.json.data.token })
    assert.equal(oldConfirm.status, 409)
    assert.equal(oldConfirm.json.code, 'confirm_digest_mismatch')

    // P3: explicit non-current versionId on request is rejected (does not create stale/unconfirmable pending).
    const oldVersionId = refreshed.json.data.version.id === versioned.version.id ? null : versioned.version.id
    assert.ok(oldVersionId)
    const requestOld = await api('POST', '/publications/request', {
      articleId: versioned.article.id,
      channelId: 'site-vitepress',
      versionId: oldVersionId,
    })
    assert.equal(requestOld.status, 409)
    assert.equal(requestOld.json.code, 'preview_required')

    // P3: explicit non-current versionId on mark-published is rejected field=versionId.
    const manual = await createArticleWithVersion(ctx, { title: '旧版本回填拒绝', slug: 'mark-old-version' })
    await api('POST', `/articles/${manual.article.id}/status`, { to: 'drafting' })
    const manualV1 = manual.version
    ctx.setNow(ctx.getNow() + 1000)
    const manualRefresh = await api('POST', `/articles/${manual.article.id}/yuque/refresh`, {})
    assert.equal(manualRefresh.status, 200)
    assert.equal(manualRefresh.json.data.changed, true)
    const markOld = await api('POST', '/publications/mark-published', {
      articleId: manual.article.id,
      channelId: 'wechat',
      url: 'https://mp.weixin.qq.com/s/old-version',
      versionId: manualV1.id,
    })
    assert.equal(markOld.status, 400)
    assert.equal(markOld.json.code, 'bad_request')
    assert.equal(markOld.json.details.field, 'versionId')
    assert.equal(host.services.db.get('SELECT COUNT(*) AS n FROM publications WHERE article_id = ?', manual.article.id).n, 0)
  } finally {
    await host.close()
  }
})
