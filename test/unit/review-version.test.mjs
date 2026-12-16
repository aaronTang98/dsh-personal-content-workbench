import test from 'node:test'
import assert from 'node:assert/strict'
import { makeWorkbench } from '../helpers/make-workbench.mjs'

function reviewPass(services, articleId, version, extra = {}) {
  return services.events.emit({
    action: 'review.completed',
    entityType: 'article',
    entityId: articleId,
    actor: { type: 'ui', id: 'ui:local' },
    payload: { conclusion: 'pass', versionId: version.id, contentHash: version.contentHash, ...extra },
  })
}

test('P2 review version blind spot: v1 pass cannot approve v2 after refresh; v2 pass can; v1 manual_done becomes stale and article needs_revision', async () => {
  const { services, cleanup } = await makeWorkbench()
  try {
    const article = services.articles.create({ title: 'P2 审校版本', slug: 'p2-review' })
    services.articles.updateStatus(article.id, { to: 'drafting' })
    const v1 = services.versions.createVersion({ articleId: article.id, title: 'P2 审校版本', body: 'v1 正文', meta: { blog: true, topic: 'ai' } })
    services.articles.updateStatus(article.id, { to: 'in_review' })

    // No review event at all -> blocked
    assert.throws(
      () => services.articles.updateStatus(article.id, { to: 'ready' }),
      (error) => error?.code === 'review_blocked' && error?.status === 409,
    )

    // v1 reviewed pass -> ready allowed
    reviewPass(services, article.id, v1)
    assert.equal(services.articles.updateStatus(article.id, { to: 'ready' }).status, 'ready')

    // v1 has a manual_done publication
    services.db.transaction(() => {
      services.db.run(
        'INSERT INTO publications (id, article_id, version_id, channel_id, status, idempotency_key, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?)',
        'pub_p2_manual', article.id, v1.id, 'jianshu', 'manual_done', `${article.id}:${v1.contentHash}:jianshu`, services.clock.now(), services.clock.now(),
      )
    })

    // Refresh creates v2; v1 manual_done publication becomes stale; article moves to needs_revision
    const refreshed = await services.versions.refresh({
      articleId: article.id,
      document: { title: 'P2 审校版本', body: 'v2 正文（已修改）', updated_at: '2026-12-16T01:02:03.000Z' },
    })
    assert.equal(refreshed.changed, true)
    assert.equal(refreshed.staleCount, 1)
    assert.equal(refreshed.articleStatus, 'needs_revision')
    const v2 = refreshed.version
    assert.equal(services.articles.get(article.id).status, 'needs_revision')

    // Old v1 pass must NOT approve v2 (current version is v2 and has never been reviewed)
    assert.throws(
      () => services.articles.updateStatus(article.id, { to: 'ready' }),
      (error) => {
        if (error?.code !== 'review_blocked' || error?.status !== 409) return false
        return Array.isArray(error?.details?.findings) && error.details.findings.some((finding) => finding.id === 'review.stale_version')
      },
    )
    assert.equal(services.articles.get(article.id).status, 'needs_revision')

    // v2 reviewed pass -> needs_revision -> ready succeeds; event carries versionId + contentHash
    reviewPass(services, article.id, v2)
    assert.equal(services.articles.updateStatus(article.id, { to: 'ready' }).status, 'ready')
  } finally {
    await cleanup()
  }
})

test('P2 review version blind spot: review/preflight events missing version identity or mismatched contentHash are treated as no review; matching contentHash-only event allows ready', async () => {
  const { services, cleanup } = await makeWorkbench()
  try {
    const article = services.articles.create({ title: 'P2 preflight 版本', slug: 'p2-preflight' })
    services.articles.updateStatus(article.id, { to: 'drafting' })
    const v1 = services.versions.createVersion({ articleId: article.id, title: 'P2 preflight 版本', body: '正文', meta: {} })
    services.articles.updateStatus(article.id, { to: 'in_review' })
    const emitReview = (payload) => services.events.emit({
      action: 'review.completed', entityType: 'article', entityId: article.id, actor: { type: 'ui', id: 'ui:local' }, payload,
    })
    const emitPreflight = (payload) => services.events.emit({
      action: 'preflight.completed', entityType: 'article', entityId: article.id, actor: { type: 'ui', id: 'ui:local' }, payload,
    })

    // Missing both versionId and contentHash -> review.missing block
    emitReview({ conclusion: 'pass' })
    assert.throws(
      () => services.articles.updateStatus(article.id, { to: 'ready' }),
      (error) => error?.code === 'review_blocked' && error.details.findings.some((finding) => finding.id === 'review.missing'),
    )

    // Version id of another version / wrong contentHash -> stale_version block
    emitReview({ conclusion: 'pass', versionId: 'some-old-version', contentHash: '0'.repeat(64) })
    assert.throws(
      () => services.articles.updateStatus(article.id, { to: 'ready' }),
      (error) => error?.code === 'review_blocked' && error.details.findings.some((finding) => finding.id === 'review.stale_version'),
    )

    // versionId matches but contentHash mismatches -> still blocked (contradictory identity)
    emitReview({ conclusion: 'pass', versionId: v1.id, contentHash: 'f'.repeat(64) })
    assert.throws(
      () => services.articles.updateStatus(article.id, { to: 'ready' }),
      (error) => error?.code === 'review_blocked' && error.details.findings.some((finding) => finding.id === 'review.stale_version'),
    )

    // preflight.completed with versionId + contentHash matching current version and no blockers -> allowed
    emitPreflight({ versionId: v1.id, contentHash: v1.contentHash, checks: [], blockers: [], gateStatus: { site: true }, results: [{ channelId: 'site-vitepress', checks: [], gateStatus: { site: true, export: true, manual: true, draft_push: true } }] })
    assert.equal(services.articles.updateStatus(article.id, { to: 'ready' }).status, 'ready')

    // preflight.completed contentHash-only matching current version also allowed
    const article2 = services.articles.create({ title: 'P2 preflight hash-only', slug: 'p2-preflight-hash' })
    services.articles.updateStatus(article2.id, { to: 'drafting' })
    const v2 = services.versions.createVersion({ articleId: article2.id, title: 'P2 preflight hash-only', body: '正文 2', meta: {} })
    services.articles.updateStatus(article2.id, { to: 'in_review' })
    services.events.emit({
      action: 'preflight.completed', entityType: 'article', entityId: article2.id, actor: { type: 'ui', id: 'ui:local' },
      payload: { contentHash: v2.contentHash, checks: [], gateStatus: { site: true }, results: [{ channelId: 'site-vitepress', checks: [], gateStatus: { site: true, export: true, manual: true, draft_push: true } }] },
    })
    assert.equal(services.articles.updateStatus(article2.id, { to: 'ready' }).status, 'ready')

    // review.completed contentHash-only matching current version also allowed
    const article3 = services.articles.create({ title: 'P2 review hash-only', slug: 'p2-review-hash' })
    services.articles.updateStatus(article3.id, { to: 'drafting' })
    const v3 = services.versions.createVersion({ articleId: article3.id, title: 'P2 review hash-only', body: '正文 3', meta: {} })
    services.articles.updateStatus(article3.id, { to: 'in_review' })
    services.events.emit({
      action: 'review.completed', entityType: 'article', entityId: article3.id, actor: { type: 'ui', id: 'ui:local' },
      payload: { conclusion: 'pass', contentHash: v3.contentHash },
    })
    assert.equal(services.articles.updateStatus(article3.id, { to: 'ready' }).status, 'ready')

    // preflight with version mismatch + blockers still blocked; matching preflight with blockers stays blocked
    const article4 = services.articles.create({ title: 'P2 preflight blocked', slug: 'p2-preflight-blocked' })
    services.articles.updateStatus(article4.id, { to: 'drafting' })
    const v4 = services.versions.createVersion({ articleId: article4.id, title: 'P2 preflight blocked', body: '正文 4', meta: {} })
    services.articles.updateStatus(article4.id, { to: 'in_review' })
    services.events.emit({
      action: 'preflight.completed', entityType: 'article', entityId: article4.id, actor: { type: 'ui', id: 'ui:local' },
      payload: { versionId: v4.id, contentHash: v4.contentHash, checks: [{ id: 'site.review.error', severity: 'block', blocks: ['site'], message: '审校错误' }], gateStatus: { site: false }, results: [{ channelId: 'site-vitepress', checks: [{ id: 'site.review.error', severity: 'block', blocks: ['site'], message: '审校错误' }], gateStatus: { site: false, export: true, manual: true, draft_push: true } }] },
    })
    assert.throws(
      () => services.articles.updateStatus(article4.id, { to: 'ready' }),
      (error) => error?.code === 'review_blocked' && error.details.findings.some((finding) => finding.id === 'site.review.error'),
    )
  } finally {
    await cleanup()
  }
})
