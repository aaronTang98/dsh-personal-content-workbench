import test from 'node:test'
import assert from 'node:assert/strict'
import { createT5Host, createArticleWithVersion } from '../helpers/t5-fixtures.mjs'

function docSource({ blog, status, title = '门禁测试文章' }) {
  return {
    async fetchDocument({ article }) {
      const articleTitle = article?.title ?? title
      return {
        title: articleTitle,
        body: `---\nblog: ${blog}\nstatus: ${status}\ntopic: AI\ndate: 2026-12-16\nslug: ${article?.slug ?? 'gate-demo'}\n---\n\n# ${articleTitle}\n\n正文内容\n`,
        updated_at: '2026-12-16T08:00:00.000Z',
      }
    },
  }
}

function latestPreflightPayload(host, articleId) {
  const row = host.services.db.get(
    "SELECT payload_json FROM events WHERE action = 'preflight.completed' AND entity_id = ? ORDER BY created_at DESC, rowid DESC LIMIT 1",
    articleId,
  )
  return row ? JSON.parse(row.payload_json) : null
}

test('T5 preflight site gate: advance always evaluates site-vitepress; channelIds subsets/empty cannot bypass blog:false/status:draft blockers', async () => {
  const ctx = await createT5Host({
    useDefaultSiteAdapter: true,
    yuqueSource: docSource({ blog: false, status: 'draft' }),
  })
  const { host, api } = ctx
  try {
    const { article } = await createArticleWithVersion(ctx, { title: '站点阻断文章', slug: 'site-blocked' })
    const drafting = await api('POST', `/articles/${article.id}/status`, { to: 'drafting' })
    assert.equal(drafting.status, 200)

    // a1) drafting + site blocker: wechat-only advance must evaluate site-vitepress and NOT advance.
    const wechatAdvance = await api('POST', `/articles/${article.id}/preflight`, { channelIds: ['wechat'], advance: true })
    assert.equal(wechatAdvance.status, 200)
    const siteResult = wechatAdvance.json.data.results.find((result) => result.channelId === 'site-vitepress')
    assert.ok(siteResult, 'advance must merge site-vitepress into results')
    assert.equal(siteResult.gateStatus.site, false)
    assert.ok(siteResult.checks.some((check) => check.id === 'site.meta.draft' && check.severity === 'block'))
    assert.ok(wechatAdvance.json.data.results.some((result) => result.channelId === 'wechat'))
    assert.equal(host.services.articles.get(article.id).status, 'drafting')
    const eventAfterWechatAdvance = latestPreflightPayload(host, article.id)
    assert.ok(Array.isArray(eventAfterWechatAdvance.results) && eventAfterWechatAdvance.results.some((result) => result.channelId === 'site-vitepress'))
    assert.equal(eventAfterWechatAdvance.versionId, wechatAdvance.json.data.versionId)

    // a2) empty channelIds + advance must not advance (400 bad_request; stays drafting).
    const emptyAdvance = await api('POST', `/articles/${article.id}/preflight`, { channelIds: [], advance: true })
    assert.equal(emptyAdvance.status, 400)
    assert.equal(emptyAdvance.json.code, 'bad_request')
    assert.equal(host.services.articles.get(article.id).status, 'drafting')

    // b) complete preflight blocked by site -> wechat-only partial preflight -> ready still review_blocked.
    const fullBlocked = await api('POST', `/articles/${article.id}/preflight`, { channelIds: ['site-vitepress', 'wechat'], advance: false })
    assert.equal(fullBlocked.status, 200)
    assert.equal(fullBlocked.json.data.results.find((result) => result.channelId === 'site-vitepress').gateStatus.site, false)
    const wechatOnly = await api('POST', `/articles/${article.id}/preflight`, { channelIds: ['wechat'], advance: false })
    assert.equal(wechatOnly.status, 200)
    assert.deepEqual(wechatOnly.json.data.results.map((result) => result.channelId), ['wechat'], 'non-advance partial preflight returns requested channel only')
    const partialEvent = latestPreflightPayload(host, article.id)
    assert.equal(partialEvent.results.some((result) => result.channelId === 'site-vitepress'), false)
    await api('POST', `/articles/${article.id}/status`, { to: 'in_review' })
    const readyBlocked = await api('POST', `/articles/${article.id}/status`, { to: 'ready' })
    assert.equal(readyBlocked.status, 409)
    assert.equal(readyBlocked.json.code, 'review_blocked')
    assert.ok(readyBlocked.json.details.findings.some((finding) => finding.id === 'site.meta.draft'))
    assert.equal(host.services.articles.get(article.id).status, 'in_review')
  } finally {
    await host.close()
  }
})

test('T5 preflight site gate: clean site advance works with single drafting→ready event; wechat-only event alone cannot clear ready; no version never advances', async () => {
  const ctx = await createT5Host({
    useDefaultSiteAdapter: true,
    yuqueSource: docSource({ blog: true, status: 'ready' }),
  })
  const { host, api } = ctx
  try {
    // c) clean article: wechat-only advance merges site-vitepress, advances drafting -> ready with site evidence.
    const { article } = await createArticleWithVersion(ctx, { title: '预检通过文章', slug: 'site-clean' })
    await api('POST', `/articles/${article.id}/status`, { to: 'drafting' })
    const advance = await api('POST', `/articles/${article.id}/preflight`, { channelIds: ['wechat'], advance: true })
    assert.equal(advance.status, 200)
    const results = advance.json.data.results
    assert.ok(results.some((result) => result.channelId === 'site-vitepress' && result.gateStatus.site === true))
    assert.ok(results.some((result) => result.channelId === 'wechat'))
    assert.equal(host.services.articles.get(article.id).status, 'ready')
    const advanceEvent = latestPreflightPayload(host, article.id)
    assert.ok(advanceEvent.results.some((result) => result.channelId === 'site-vitepress' && result.gateStatus.site === true))
    const statusEvents = host.services.db.query("SELECT payload_json FROM events WHERE action = 'article.status_changed' AND entity_id = ? ORDER BY rowid ASC", article.id).map((row) => JSON.parse(row.payload_json))
    const lastStatus = statusEvents[statusEvents.length - 1]
    assert.equal(lastStatus.from, 'drafting')
    assert.equal(lastStatus.to, 'ready')
    assert.equal(lastStatus.reason, 'preflight.advance')

    // d) wechat-only partial preflight without site evidence cannot clear ready.
    const second = await createArticleWithVersion(ctx, { title: '部分预检不可放行', slug: 'partial-only' })
    await api('POST', `/articles/${second.article.id}/status`, { to: 'drafting' })
    const wechatOnly = await api('POST', `/articles/${second.article.id}/preflight`, { channelIds: ['wechat'], advance: false })
    assert.equal(wechatOnly.status, 200)
    assert.deepEqual(wechatOnly.json.data.results.map((result) => result.channelId), ['wechat'])
    await api('POST', `/articles/${second.article.id}/status`, { to: 'in_review' })
    const readyBlocked = await api('POST', `/articles/${second.article.id}/status`, { to: 'ready' })
    assert.equal(readyBlocked.status, 409)
    assert.equal(readyBlocked.json.code, 'review_blocked')
    assert.equal(host.services.articles.get(second.article.id).status, 'in_review')
    // A complete site preflight for current version then allows ready.
    const siteOnly = await api('POST', `/articles/${second.article.id}/preflight`, { channelIds: ['site-vitepress'], advance: false })
    assert.equal(siteOnly.status, 200)
    const readyOk = await api('POST', `/articles/${second.article.id}/status`, { to: 'ready' })
    assert.equal(readyOk.status, 200)
    assert.equal(host.services.articles.get(second.article.id).status, 'ready')

    // No current version: advance must never advance.
    const raw = await api('POST', '/articles', { title: '无版本推进', slug: 'no-version-advance' })
    await api('POST', `/articles/${raw.json.data.id}/status`, { to: 'drafting' })
    const noVersionAdvance = await api('POST', `/articles/${raw.json.data.id}/preflight`, { channelIds: ['wechat'], advance: true })
    assert.equal(noVersionAdvance.status, 200)
    const missing = noVersionAdvance.json.data.results.find((result) => result.channelId === 'site-vitepress')
    assert.ok(missing && missing.checks.some((check) => check.id === 'meta.version.missing'))
    assert.equal(host.services.articles.get(raw.json.data.id).status, 'drafting')
  } finally {
    await host.close()
  }
})
