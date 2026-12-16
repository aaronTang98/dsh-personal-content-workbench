import test from 'node:test'
import assert from 'node:assert/strict'
import { makeWorkbench } from '../helpers/make-workbench.mjs'

function emitPreflight(services, articleId, version, payload) {
  return services.events.emit({
    action: 'preflight.completed',
    entityType: 'article',
    entityId: articleId,
    actor: { type: 'ui', id: 'ui:local' },
    payload: { versionId: version.id, contentHash: version.contentHash, ...payload },
  })
}

async function setupArticle(services, title, slug) {
  const article = services.articles.create({ title, slug })
  services.articles.updateStatus(article.id, { to: 'drafting' })
  const version = services.versions.createVersion({ articleId: article.id, title, body: '正文', meta: { blog: true, status: 'ready' } })
  services.articles.updateStatus(article.id, { to: 'in_review' })
  return { article, version }
}

test('preflight.completed site gate completeness: partial events without site-vitepress result cannot allow ready nor clear existing site blocker', async () => {
  const { services, cleanup } = await makeWorkbench()
  try {
    const { article, version } = await setupArticle(services, '站点门禁完整性', 'site-gate-completeness')

    // Only a wechat partial preflight (no site-vitepress result) -> cannot serve as ready evidence.
    emitPreflight(services, article.id, version, {
      checks: [],
      results: [{ channelId: 'wechat', checks: [], gateStatus: { site: true, export: true, manual: true, draft_push: true } }],
    })
    assert.throws(
      () => services.articles.updateStatus(article.id, { to: 'ready' }),
      (error) => error?.code === 'review_blocked' && error?.details?.findings?.some((finding) => finding.id === 'review.missing'),
    )
    assert.equal(services.articles.get(article.id).status, 'in_review')

    // Complete preflight with site-vitepress blocked by site.meta.draft -> blocked with that finding.
    const siteBlocked = { id: 'site.meta.draft', severity: 'block', blocks: ['site'], message: 'frontmatter 为 blog:false/status:draft' }
    emitPreflight(services, article.id, version, {
      checks: [siteBlocked],
      results: [
        { channelId: 'wechat', checks: [], gateStatus: { site: true, export: true, manual: true, draft_push: true } },
        { channelId: 'site-vitepress', checks: [siteBlocked], gateStatus: { site: false, export: true, manual: true, draft_push: true } },
      ],
    })
    assert.throws(
      () => services.articles.updateStatus(article.id, { to: 'ready' }),
      (error) => error?.code === 'review_blocked' && error?.details?.findings?.some((finding) => finding.id === 'site.meta.draft'),
    )

    // A later wechat-only partial preflight must NOT clear the existing site blocker.
    emitPreflight(services, article.id, version, {
      checks: [],
      results: [{ channelId: 'wechat', checks: [], gateStatus: { site: true, export: true, manual: true, draft_push: true } }],
    })
    assert.throws(
      () => services.articles.updateStatus(article.id, { to: 'ready' }),
      (error) => error?.code === 'review_blocked' && error?.details?.findings?.some((finding) => finding.id === 'site.meta.draft'),
    )
    assert.equal(services.articles.get(article.id).status, 'in_review')

    // Complete preflight with clean site-vitepress result allows ready.
    emitPreflight(services, article.id, version, {
      checks: [],
      results: [
        { channelId: 'wechat', checks: [{ id: 'wechat.draft.capability', severity: 'info', blocks: [], message: '仅导出' }], gateStatus: { site: true, export: true, manual: true, draft_push: true } },
        { channelId: 'site-vitepress', checks: [], gateStatus: { site: true, export: true, manual: true, draft_push: true } },
      ],
    })
    assert.equal(services.articles.updateStatus(article.id, { to: 'ready' }).status, 'ready')
  } finally {
    await cleanup()
  }
})

test('preflight.completed without results (legacy/partial payload) cannot allow ready; review.completed pass remains valid', async () => {
  const { services, cleanup } = await makeWorkbench()
  try {
    const { article, version } = await setupArticle(services, '旧预检负载不放行', 'legacy-preflight-payload')
    emitPreflight(services, article.id, version, {
      checks: [],
      blockers: [],
      gateStatus: { site: true },
    })
    assert.throws(
      () => services.articles.updateStatus(article.id, { to: 'ready' }),
      (error) => error?.code === 'review_blocked' && error?.details?.findings?.some((finding) => finding.id === 'review.missing'),
    )
    assert.equal(services.articles.get(article.id).status, 'in_review')

    services.events.emit({
      action: 'review.completed',
      entityType: 'article',
      entityId: article.id,
      actor: { type: 'ui', id: 'ui:local' },
      payload: { conclusion: 'pass', versionId: version.id, contentHash: version.contentHash },
    })
    assert.equal(services.articles.updateStatus(article.id, { to: 'ready' }).status, 'ready')
  } finally {
    await cleanup()
  }
})
