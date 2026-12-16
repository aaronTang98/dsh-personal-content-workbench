import test from 'node:test'
import assert from 'node:assert/strict'
import { makeWorkbench } from '../helpers/make-workbench.mjs'

function eventCollector() {
  const events = []
  return { events, emit(event) { events.push(event); return event }, record(event) { events.push(event); return event } }
}

const DOC_V1 = {
  title: '修订文章',
  body: '---\nblog: true\nstatus: draft\ntopic: ai\ndate: 2026-12-15\nslug: revise\n---\n\n# 标题\n\nv1 正文\n',
  updated_at: '2026-12-15T17:10:39.000Z',
}
const DOC_V2 = { ...DOC_V1, body: DOC_V1.body.replace('v1', 'v2'), updated_at: '2026-12-16T01:00:00.000Z' }
const DOC_V3 = { ...DOC_V1, body: DOC_V1.body.replace('v1', 'v3'), updated_at: '2026-12-17T01:00:00.000Z' }

function insertPub(services, { id, articleId, versionId, channelId, status, idempotencyKey }) {
  const now = services.clock.now()
  services.db.transaction(() => {
    services.db.run(
      'INSERT INTO publications (id, article_id, version_id, channel_id, status, idempotency_key, attempt_no, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?,?)',
      id, articleId, versionId, channelId, status, idempotencyKey ?? `${articleId}:${versionId}:${channelId}:${id}`, 1, now, now,
    )
  })
}

test('new version marks only published/draft_pushed/manual_done publications stale; creates exactly one revise task with checklist; moves ready/published article to needs_revision', async () => {
  const collector = eventCollector()
  let now = 1797445600000
  const clock = { now: () => now, nowIso: () => new Date(now).toISOString() }
  const { services, cleanup } = await makeWorkbench({ deps: { events: collector, clock } })
  try {
    const article = services.articles.create({ title: '修订文章', slug: 'revise' })
    // move to ready with a passing review provider
    services.articles.updateStatus(article.id, { to: 'drafting' })
    const first = await services.versions.refresh({ articleId: article.id, document: DOC_V1 })
    const v1 = first.version
    // Need review provider? default no review -> inject via separate workbench below? Use direct DB set status? For stale test, set status directly to 'ready' to isolate stale/revise behavior.
    services.db.transaction(() => {
      services.db.run('UPDATE articles SET status = ? WHERE id = ?', 'ready', article.id)
    })
    insertPub(services, { id: 'pub_site', articleId: article.id, versionId: v1.id, channelId: 'site-vitepress', status: 'published', idempotencyKey: `${article.id}:${v1.contentHash}:site-vitepress` })
    insertPub(services, { id: 'pub_wechat', articleId: article.id, versionId: v1.id, channelId: 'wechat', status: 'draft_pushed' })
    insertPub(services, { id: 'pub_jianshu', articleId: article.id, versionId: v1.id, channelId: 'jianshu', status: 'manual_done' })
    insertPub(services, { id: 'pub_pending', articleId: article.id, versionId: v1.id, channelId: 'generic', status: 'pending' })
    insertPub(services, { id: 'pub_queued', articleId: article.id, versionId: v1.id, channelId: 'generic', status: 'queued' })
    insertPub(services, { id: 'pub_failed', articleId: article.id, versionId: v1.id, channelId: 'generic', status: 'failed' })
    insertPub(services, { id: 'pub_na', articleId: article.id, versionId: v1.id, channelId: 'generic', status: 'not_applicable' })
    insertPub(services, { id: 'pub_old_stale', articleId: article.id, versionId: v1.id, channelId: 'generic', status: 'stale' })
    const beforeStatuses = Object.fromEntries(services.db.query('SELECT id, status, stale_at, stale_to_version_id FROM publications').map((row) => [row.id, row]))

    now += 1000
    const eventsBefore = collector.events.length
    const second = await services.versions.refresh({ articleId: article.id, document: DOC_V2 })
    const v2 = second.version
    assert.equal(second.changed, true)
    assert.equal(second.staleCount, 3)
    assert.deepEqual(second.stalePublicationIds.sort(), ['pub_jianshu', 'pub_site', 'pub_wechat'])
    assert.equal(second.articleStatus, 'needs_revision')
    assert.equal(services.articles.get(article.id).status, 'needs_revision')

    const statuses = Object.fromEntries(services.db.query('SELECT id, status, stale_at, stale_to_version_id FROM publications').map((row) => [row.id, row]))
    for (const id of ['pub_site', 'pub_wechat', 'pub_jianshu']) {
      assert.equal(statuses[id].status, 'stale', id)
      assert.equal(statuses[id].stale_at, now, id)
      assert.equal(statuses[id].stale_to_version_id, v2.id, id)
    }
    for (const id of ['pub_pending', 'pub_queued', 'pub_failed', 'pub_na']) {
      assert.equal(statuses[id].status, beforeStatuses[id].status, id)
      assert.equal(statuses[id].stale_at, beforeStatuses[id].stale_at, id)
      assert.equal(statuses[id].stale_to_version_id, beforeStatuses[id].stale_to_version_id, id)
    }
    assert.equal(statuses.pub_old_stale.status, 'stale')
    assert.equal(statuses.pub_old_stale.stale_at, beforeStatuses.pub_old_stale.stale_at)

    const tasks = services.db.query('SELECT * FROM tasks')
    assert.equal(tasks.length, 1)
    const task = tasks[0]
    assert.equal(task.type, 'revise')
    assert.equal(task.article_id, article.id)
    assert.equal(task.related_version_id, v2.id)
    assert.equal(task.from_version_id, v1.id)
    assert.equal(task.idempotency_key, `revise:${article.id}:${v2.id}`)
    assert.equal(task.title, `修订：修订文章（v2）`)
    assert.equal(task.status, 'todo')
    assert.deepEqual(JSON.parse(task.channel_ids_json).sort(), ['jianshu', 'site-vitepress', 'wechat'])
    const checklist = JSON.parse(task.checklist_json)
    assert.equal(checklist.length, 3)
    assert.deepEqual(checklist.map((item) => item.channelId).sort(), ['jianshu', 'site-vitepress', 'wechat'])
    assert.ok(checklist.every((item) => item.done === false && typeof item.text === 'string' && item.text.length > 0))
    assert.equal(second.reviseTaskId, task.id)
    // DB UNIQUE(idempotency_key) guards revise uniqueness as the final backstop
    assert.throws(() => {
      services.db.transaction(() => {
        services.db.run("INSERT INTO tasks (id, type, status, title, idempotency_key, created_at, updated_at) VALUES ('dup_task', 'revise', 'todo', 'dup', ?, 1, 1)", task.idempotency_key)
      })
    })

    const newEvents = collector.events.slice(eventsBefore)
    assert.equal(newEvents.filter((e) => e.action === 'version.created').length, 1)
    assert.equal(newEvents.filter((e) => e.action === 'publication.stale').length, 3)
    assert.equal(newEvents.filter((e) => e.action === 'revise.created').length, 1)
    const reviseEvent = newEvents.find((e) => e.action === 'revise.created')
    assert.equal(reviseEvent.payload.taskId, task.id)
    assert.equal(reviseEvent.payload.relatedVersionId, v2.id)
    assert.equal(reviseEvent.payload.fromVersionId, v1.id)

    // repeat refresh with same v2 content: unchanged, no duplicate stale/task/event
    const eventsBeforeRepeat = collector.events.length
    const repeat = await services.versions.refresh({ articleId: article.id, document: DOC_V2 })
    assert.equal(repeat.changed, false)
    assert.equal(repeat.rollback, false)
    assert.equal(services.db.get('SELECT COUNT(*) AS n FROM tasks').n, 1)
    assert.equal(collector.events.slice(eventsBeforeRepeat).filter((e) => e.action === 'revise.created').length, 0)

    // rollback to v1 hash after stale: no version, no new stale/task; only rollback event
    const eventsBeforeRollback = collector.events.length
    const rollback = await services.versions.refresh({ articleId: article.id, document: DOC_V1 })
    assert.equal(rollback.changed, false)
    assert.equal(rollback.rollback, true)
    assert.equal(rollback.version, null)
    assert.equal(rollback.staleCount, 0)
    assert.equal(rollback.reviseTaskId, null)
    assert.equal(services.db.get('SELECT COUNT(*) AS n FROM tasks').n, 1)
    assert.equal(services.versions.list(article.id).length, 2)
    assert.equal(services.articles.get(article.id).currentVersionId, v2.id)
    const rollbackEvents = collector.events.slice(eventsBeforeRollback)
    assert.deepEqual(rollbackEvents.map((e) => e.action), ['version.rollback_detected'])
  } finally {
    await cleanup()
  }
})

test('published article also moves to needs_revision; drafting/ready without stale and no-stale refresh create no revise task', async () => {
  const collector = eventCollector()
  const clock = { now: () => 1797445600000, nowIso: () => '2026-12-17T00:00:00.000Z' }
  const { services, cleanup } = await makeWorkbench({ deps: { events: collector, clock } })
  try {
    // no publications: ready article stays ready, no task
    const readyArticle = services.articles.create({ title: '无发布', slug: 'no-pub' })
    services.db.transaction(() => services.db.run('UPDATE articles SET status = ? WHERE id = ?', 'ready', readyArticle.id))
    const r1 = await services.versions.refresh({ articleId: readyArticle.id, document: { ...DOC_V1, title: '无发布' } })
    assert.equal(r1.changed, true)
    assert.equal(r1.staleCount, 0)
    assert.equal(r1.reviseTaskId, null)
    assert.equal(services.articles.get(readyArticle.id).status, 'ready')
    assert.equal(services.db.get('SELECT COUNT(*) AS n FROM tasks').n, 0)

    // pending only: staleCount 0, no task
    const pendingArticle = services.articles.create({ title: '仅pending', slug: 'pending' })
    const p1 = await services.versions.refresh({ articleId: pendingArticle.id, document: { ...DOC_V1, title: '仅pending' } })
    insertPub(services, { id: 'pub_only_pending', articleId: pendingArticle.id, versionId: p1.version.id, channelId: 'site-vitepress', status: 'pending' })
    const eventsBefore = collector.events.length
    const p2 = await services.versions.refresh({ articleId: pendingArticle.id, document: { ...DOC_V1, title: '仅pending', body: DOC_V1.body + '\n新增' } })
    assert.equal(p2.staleCount, 0)
    assert.equal(p2.reviseTaskId, null)
    assert.equal(collector.events.slice(eventsBefore).some((e) => e.action === 'publication.stale'), false)

    // published article with stale-published channel -> needs_revision
    const pubArticle = services.articles.create({ title: '已发布', slug: 'published' })
    const v1 = (await services.versions.refresh({ articleId: pubArticle.id, document: { ...DOC_V1, title: '已发布' } })).version
    services.db.transaction(() => services.db.run('UPDATE articles SET status = ? WHERE id = ?', 'published', pubArticle.id))
    insertPub(services, { id: 'pub_published', articleId: pubArticle.id, versionId: v1.id, channelId: 'site-vitepress', status: 'published' })
    const eventsBefore2 = collector.events.length
    const v2 = (await services.versions.refresh({ articleId: pubArticle.id, document: { ...DOC_V2, title: '已发布' } })).version
    assert.equal(services.articles.get(pubArticle.id).status, 'needs_revision')
    assert.equal(collector.events.slice(eventsBefore2).filter((e) => e.action === 'publication.stale').length, 1)
    assert.ok(v2.versionNo === 2)
  } finally {
    await cleanup()
  }
})

test('concurrent duplicate refresh creates exactly one version and one revise task; revise task helper is idempotent by (article,newVersion)', async () => {
  const collector = eventCollector()
  const clock = { now: () => 1797445600000, nowIso: () => '2026-12-17T00:00:00.000Z' }
  const { services, cleanup } = await makeWorkbench({ deps: { events: collector, clock } })
  try {
    const article = services.articles.create({ title: '并发文章', slug: 'concurrency' })
    const first = await services.versions.refresh({ articleId: article.id, document: DOC_V1 })
    const v1 = first.version
    services.db.transaction(() => services.db.run('UPDATE articles SET status = ? WHERE id = ?', 'ready', article.id))
    insertPub(services, { id: 'pub_c_site', articleId: article.id, versionId: v1.id, channelId: 'site-vitepress', status: 'published' })

    const fetchDocument = async () => { await new Promise((resolve) => process.nextTick(resolve)); return DOC_V2 }
    const results = await Promise.all([
      services.versions.refresh({ articleId: article.id, fetchDocument }),
      services.versions.refresh({ articleId: article.id, fetchDocument }),
    ])
    assert.equal(results.filter((r) => r.changed === true).length, 1)
    assert.equal(results.filter((r) => r.changed === false).length, 1)
    assert.equal(services.versions.list(article.id).length, 2)
    assert.equal(services.db.get('SELECT COUNT(*) AS n FROM tasks').n, 1)
    const task = services.db.get('SELECT * FROM tasks')
    const v2Id = services.articles.get(article.id).currentVersionId
    const again = services.versions.ensureReviseTaskForVersion({
      articleId: article.id,
      newVersionId: v2Id,
      oldCurrentVersionId: v1.id,
      channelIds: ['site-vitepress'],
      title: task.title,
    })
    assert.equal(again.id, task.id)
    assert.equal(again.created, false)
    assert.equal(services.db.get('SELECT COUNT(*) AS n FROM tasks').n, 1)
  } finally {
    await cleanup()
  }
})
