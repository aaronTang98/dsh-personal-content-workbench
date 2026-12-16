import test from 'node:test'
import assert from 'node:assert/strict'
import { makeWorkbench } from '../helpers/make-workbench.mjs'

function eventCollector() {
  const events = []
  return { events, emit(event) { events.push(event); return event }, record(event) { events.push(event); return event } }
}

test('local versions: version_no increments, canonical/content hash/word count/image manifest persisted, current pointer/source_hash updated, history retained', async () => {
  const collector = eventCollector()
  let now = 1797445600000
  const clock = { now: () => now, nowIso: () => new Date(now).toISOString() }
  const { services, cleanup } = await makeWorkbench({ deps: { events: collector, clock } })
  try {
    const article = services.articles.create({ title: '版本文章', slug: 'versions' })
    const v1 = services.versions.createVersion({ articleId: article.id, title: '版本文章', body: '第一行\r\n第二行\r\n\r\n![图](https://cdn.nlark.com/a.png)', meta: { blog: true, topic: 'ai' }, source: 'local', createdReason: 'manual' })
    assert.equal(v1.versionNo, 1)
    assert.equal(v1.articleId, article.id)
    assert.match(v1.contentHash, /^[0-9a-f]{64}$/)
    assert.equal(v1.source, 'local')
    assert.equal(v1.createdReason, 'manual')
    assert.equal(v1.fetchedAt, now)
    assert.ok(v1.wordCount > 0)
    assert.deepEqual(JSON.parse(v1.imageManifestJson).map((item) => item.url), ['https://cdn.nlark.com/a.png'])
    const canonical = JSON.parse(v1.canonicalJson)
    assert.deepEqual(Object.keys(canonical), ['v', 'title', 'body', 'meta'])
    assert.equal(canonical.body, '第一行\n第二行\n\n![图](https://cdn.nlark.com/a.png)')
    assert.equal(JSON.parse(v1.gateMetaJson).blog, true)

    let row = services.articles.get(article.id)
    assert.equal(row.currentVersionId, v1.id)
    assert.equal(row.sourceHash, v1.contentHash)
    assert.equal(row.sourceUpdated, false)
    assert.equal(row.currentVersion.id, v1.id)
    assert.equal(row.revision, 2)

    now += 1000
    const v2 = services.versions.createVersion({ articleId: article.id, title: '版本文章', body: '改过内容\n', meta: { blog: true, topic: 'ai' }, source: 'local' })
    assert.equal(v2.versionNo, 2)
    assert.notEqual(v2.contentHash, v1.contentHash)
    assert.equal(services.versions.list(article.id).length, 2)
    assert.deepEqual(services.versions.list(article.id).map((v) => v.versionNo).sort(), [1, 2])
    assert.equal(services.versions.get(v1.id).contentHash, v1.contentHash)
    assert.equal(services.versions.getCurrent(article.id).id, v2.id)
    row = services.articles.get(article.id)
    assert.equal(row.currentVersionId, v2.id)
    assert.equal(row.sourceHash, v2.contentHash)
    assert.ok(collector.events.filter((e) => e.action === 'version.created').length >= 2)
    assert.throws(() => services.versions.get('missing-version'), (error) => error?.code === 'not_found')
  } finally {
    await cleanup()
  }
})

test('empty/missing body is rejected as unsupported_document and does not create a version or move current', async () => {
  const { services, cleanup } = await makeWorkbench({ deps: { events: eventCollector() } })
  try {
    const article = services.articles.create({ title: '空正文', slug: 'empty' })
    const good = services.versions.createVersion({ articleId: article.id, title: '空正文', body: '有内容', meta: {} })
    for (const body of ['', '   \n\n', null, undefined]) {
      assert.throws(
        () => services.versions.createVersion({ articleId: article.id, title: '空正文', body, meta: {} }),
        (error) => error?.code === 'unsupported_document',
        `body=${JSON.stringify(body)}`,
      )
    }
    assert.equal(services.versions.list(article.id).length, 1)
    assert.equal(services.articles.get(article.id).currentVersionId, good.id)
  } finally {
    await cleanup()
  }
})
