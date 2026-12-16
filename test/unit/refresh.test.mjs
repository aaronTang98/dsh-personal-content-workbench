import test from 'node:test'
import assert from 'node:assert/strict'
import { makeWorkbench } from '../helpers/make-workbench.mjs'
import { createError } from '../../src/host/shared/errors.js'

function eventCollector() {
  const events = []
  return { events, emit(event) { events.push(event); return event }, record(event) { events.push(event); return event } }
}

const DOC_V1 = {
  title: '刷新文章',
  body: '---\nblog: true\nstatus: draft\ntopic: ai\ndate: 2026-12-15\nslug: refresh\n---\n\n# 标题\n\n原始正文\n',
  updated_at: '2026-12-15T17:10:39.000Z',
}
const DOC_V2 = {
  ...DOC_V1,
  body: '---\nblog: true\nstatus: draft\ntopic: ai\ndate: 2026-12-15\nslug: refresh\n---\n\n# 标题\n\n修改后的正文\n',
  updated_at: '2026-12-16T01:02:03.000Z',
}

test('refresh: first call creates version; same hash updates sync times only and emits changed:false', async () => {
  const collector = eventCollector()
  let now = 1797445600000
  const clock = { now: () => now, nowIso: () => new Date(now).toISOString() }
  const { services, cleanup } = await makeWorkbench({ deps: { events: collector, clock } })
  try {
    const article = services.articles.create({ title: '刷新文章', slug: 'refresh' })
    services.articles.updateStatus(article.id, { to: 'drafting' })

    const first = await services.versions.refresh({ articleId: article.id, document: DOC_V1 })
    assert.equal(first.changed, true)
    assert.equal(first.rollback, false)
    assert.equal(first.staleCount, 0)
    assert.deepEqual(first.stalePublicationIds, [])
    assert.equal(first.reviseTaskId, null)
    assert.equal(first.version.versionNo, 1)
    assert.equal(first.version.source, 'yuque')
    assert.equal(first.version.createdReason, 'refresh')
    assert.equal(first.version.yuqueUpdatedAt, DOC_V1.updated_at)
    assert.equal(first.articleStatus, 'drafting')
    assert.equal(first.article.currentVersionId, first.version.id)
    assert.equal(first.article.sourceHash, first.version.contentHash)
    assert.equal(first.article.sourceUpdated, false)
    assert.ok(collector.events.some((e) => e.action === 'version.created' && e.payload?.versionId === first.version.id))
    assert.ok(collector.events.some((e) => e.action === 'article.yuque_refreshed' && e.payload?.changed === true))

    const lastSynced1 = first.article.lastSyncedAt
    const revision1 = first.article.revision
    now += 5000
    const eventsBefore = collector.events.length
    const second = await services.versions.refresh({ articleId: article.id, document: { ...DOC_V1, updated_at: '2026-12-16T00:00:00.000Z' } })
    assert.equal(second.changed, false)
    assert.equal(second.rollback, false)
    assert.equal(second.version, null)
    assert.equal(second.staleCount, 0)
    assert.equal(second.reviseTaskId, null)
    assert.equal(services.versions.list(article.id).length, 1)
    const after = services.articles.get(article.id)
    assert.equal(after.currentVersionId, first.version.id)
    assert.equal(after.lastSyncedAt, now)
    assert.ok(after.lastSyncedAt > lastSynced1)
    assert.equal(after.yuqueUpdatedAt, '2026-12-16T00:00:00.000Z')
    assert.equal(after.sourceHash, first.version.contentHash)
    assert.ok(after.revision > revision1)
    const newEvents = collector.events.slice(eventsBefore)
    assert.ok(newEvents.some((e) => e.action === 'article.yuque_refreshed' && e.payload?.changed === false))
    assert.equal(newEvents.some((e) => e.action === 'version.created'), false)

    // CRLF/LF equivalence: same canonical content refresh does not create a version
    const lfDoc = { ...DOC_V1, body: DOC_V1.body.replace(/\n/g, '\r\n') + '\r\n\r\n' }
    const third = await services.versions.refresh({ articleId: article.id, document: lfDoc })
    assert.equal(third.changed, false)
    assert.equal(services.versions.list(article.id).length, 1)
  } finally {
    await cleanup()
  }
})

test('refresh: changed content creates v2 and keeps v1; rollback to historical hash creates no version/stale/task and emits only version.rollback_detected', async () => {
  const collector = eventCollector()
  let now = 1797445600000
  const clock = { now: () => now, nowIso: () => new Date(now).toISOString() }
  const { services, cleanup } = await makeWorkbench({ deps: { events: collector, clock } })
  try {
    const article = services.articles.create({ title: '刷新文章', slug: 'refresh' })
    services.articles.updateStatus(article.id, { to: 'drafting' })
    const first = await services.versions.refresh({ articleId: article.id, document: DOC_V1 })
    const v1 = first.version
    now += 1000
    const second = await services.versions.refresh({ articleId: article.id, document: DOC_V2 })
    const v2 = second.version
    assert.equal(second.changed, true)
    assert.equal(v2.versionNo, 2)
    assert.notEqual(v2.contentHash, v1.contentHash)
    assert.equal(services.versions.list(article.id).length, 2)
    assert.equal(services.articles.get(article.id).currentVersionId, v2.id)
    assert.equal(services.versions.get(v1.id).contentHash, v1.contentHash)

    now += 1000
    const eventsBefore = collector.events.length
    const versionCountBefore = services.versions.list(article.id).length
    const rollback = await services.versions.refresh({ articleId: article.id, document: { ...DOC_V1, updated_at: '2026-12-16T03:00:00.000Z' } })
    assert.equal(rollback.changed, false)
    assert.equal(rollback.rollback, true)
    assert.equal(rollback.version, null)
    assert.equal(rollback.staleCount, 0)
    assert.equal(rollback.stalePublicationIds.length, 0)
    assert.equal(rollback.reviseTaskId, null)
    const after = services.articles.get(article.id)
    assert.equal(after.currentVersionId, v2.id, 'current version unchanged on rollback')
    assert.equal(after.sourceHash, v1.contentHash, 'source_hash tracks rolled-back doc hash')
    assert.equal(after.lastSyncedAt, now)
    assert.equal(after.yuqueUpdatedAt, '2026-12-16T03:00:00.000Z')
    assert.equal(services.versions.list(article.id).length, versionCountBefore)
    const newEvents = collector.events.slice(eventsBefore)
    assert.equal(newEvents.length, 1)
    assert.equal(newEvents[0].action, 'version.rollback_detected')
    assert.equal(newEvents[0].payload.matched_version_id, v1.id)
    assert.equal(newEvents.some((e) => e.action === 'version.created'), false)
    assert.equal(newEvents.some((e) => e.action === 'publication.stale'), false)
    assert.equal(newEvents.some((e) => e.action === 'revise.created'), false)
    assert.equal(services.db.get('SELECT COUNT(*) AS n FROM tasks').n, 0)
  } finally {
    await cleanup()
  }
})

test('refresh failures and empty body preserve current version/current pointer/last_synced_at and emit article.yuque_refresh_failed', async () => {
  const collector = eventCollector()
  let now = 1797445600000
  const clock = { now: () => now, nowIso: () => new Date(now).toISOString() }
  const { services, cleanup } = await makeWorkbench({ deps: { events: collector, clock } })
  try {
    const article = services.articles.create({ title: '刷新失败', slug: 'fail' })
    services.articles.updateStatus(article.id, { to: 'drafting' })
    const first = await services.versions.refresh({ articleId: article.id, document: DOC_V1 })
    const before = services.articles.get(article.id)
    const priorVersionCount = services.versions.list(article.id).length

    now += 6000
    const failureCases = [
      [createError('external_auth', 'yuque token invalid'), 'external_auth'],
      [createError('not_found', 'doc not found'), 'not_found'],
      [new Error('socket hang up'), 'external_http'],
    ]
    for (const [error, expectedCode] of failureCases) {
      await assert.rejects(
        () => services.versions.refresh({ articleId: article.id, fetchDocument: async () => { throw error } }),
        (thrown) => thrown?.code === expectedCode,
      )
      const after = services.articles.get(article.id)
      assert.equal(after.currentVersionId, before.currentVersionId)
      assert.equal(after.sourceHash, before.sourceHash)
      assert.equal(after.lastSyncedAt, before.lastSyncedAt)
      assert.equal(services.versions.list(article.id).length, priorVersionCount)
      const lastEvent = collector.events.at(-1)
      assert.equal(lastEvent.action, 'article.yuque_refresh_failed')
      assert.equal(lastEvent.payload.code, expectedCode)
    }

    // empty body / unsupported_document
    await assert.rejects(
      () => services.versions.refresh({ articleId: article.id, document: { ...DOC_V1, body: '   \n' } }),
      (error) => error?.code === 'unsupported_document',
    )
    assert.equal(services.versions.list(article.id).length, priorVersionCount)
    assert.equal(services.articles.get(article.id).currentVersionId, before.currentVersionId)
    assert.equal(collector.events.at(-1).action, 'article.yuque_refresh_failed')
    assert.equal(collector.events.at(-1).payload.code, 'unsupported_document')

    // missing body field
    await assert.rejects(
      () => services.versions.refresh({ articleId: article.id, document: { ...DOC_V1, body: undefined } }),
      (error) => error?.code === 'unsupported_document',
    )
    await assert.rejects(() => services.versions.refresh({ articleId: 'missing-article', document: DOC_V1 }), (error) => error?.code === 'not_found')
    assert.equal(first.changed, true)
  } finally {
    await cleanup()
  }
})
