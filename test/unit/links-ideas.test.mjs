import test from 'node:test'
import assert from 'node:assert/strict'
import { makeWorkbench } from '../helpers/make-workbench.mjs'
import { normalizeExternalLinks } from '../../src/host/domain/links.js'

function eventCollector() {
  const events = []
  return { events, emit(event) { events.push(event); return event }, record(event) { events.push(event); return event } }
}

test('ideas CRUD: create/get/list/update/remove, fields/column/sourceRefs/visualNote, events and soft delete', async () => {
  const collector = eventCollector()
  let now = 1797445600000
  const clock = { now: () => now, nowIso: () => new Date(now).toISOString() }
  const { services, cleanup } = await makeWorkbench({ deps: { events: collector, clock } })
  try {
    const idea = services.ideas.create({
      title: '选题一',
      column: '技术',
      angle: '核心角度',
      sourceRefs: '素材原文',
      visualNote: '视觉设计',
      sourceRow: 'row-1',
      externalLinks: [{ kind: 'requirement', label: '需求', url: 'https://example.com/req' }],
    })
    assert.equal(idea.title, '选题一')
    assert.equal(idea.column, '技术')
    assert.equal(idea.angle, '核心角度')
    assert.equal(idea.sourceRefs, '素材原文')
    assert.equal(idea.visualNote, '视觉设计')
    assert.equal(idea.status, 'idea')
    assert.equal(idea.sourceRow, 'row-1')
    assert.equal(idea.externalLinks.length, 1)
    assert.equal(idea.externalLinks[0].label, '需求')
    assert.equal(idea.externalLinks[0].kind, 'requirement')
    assert.equal(idea.externalLinks[0].url, 'https://example.com/req')
    assert.match(idea.externalLinks[0].id, /[A-Za-z0-9_-]+/)
    assert.equal(idea.createdAt, now)
    assert.equal(collector.events.at(-1).action, 'idea.created')
    assert.equal(collector.events.at(-1).entityType, 'idea')
    assert.equal(collector.events.at(-1).entityId, idea.id)

    assert.equal(services.ideas.get(idea.id).id, idea.id)
    assert.equal(services.ideas.list().length, 1)
    assert.throws(() => services.ideas.create({ title: '   ' }), (error) => error?.code === 'bad_request')
    assert.throws(() => services.ideas.create({ title: '坏状态', status: 'bogus' }), (error) => error?.code === 'bad_request')

    now += 1000
    const updated = services.ideas.update(idea.id, { title: '选题一改', visualNote: '新视觉', status: 'writing' })
    assert.equal(updated.title, '选题一改')
    assert.equal(updated.visualNote, '新视觉')
    assert.equal(updated.status, 'writing')
    assert.equal(updated.updatedAt, now)
    assert.equal(collector.events.at(-1).action, 'idea.updated')

    assert.equal(services.ideas.list({ status: 'writing' }).length, 1)
    assert.equal(services.ideas.list({ status: 'idea' }).length, 0)
    const removed = services.ideas.remove(idea.id)
    assert.equal(removed.deletedAt, now)
    assert.equal(services.ideas.list().length, 0)
    assert.throws(() => services.ideas.get(idea.id), (error) => error?.code === 'not_found')
  } finally {
    await cleanup()
  }
})

test('external links normalize http/https, reject invalid URL/label/kind, roundtrip via entity_links + external_links_json and emit link.added/link.removed', async () => {
  const collector = eventCollector()
  const { services, cleanup } = await makeWorkbench({ deps: { events: collector } })
  try {
    assert.equal(normalizeExternalLinks([{ kind: 'external', label: ' Orca ', url: ' https://orca.example/path?x=1 ' }]).length, 1)
    for (const bad of [
      [{ kind: 'external', label: 'x', url: 'ftp://example.com' }],
      [{ kind: 'external', label: 'x', url: 'javascript:alert(1)' }],
      [{ kind: 'external', label: '   ', url: 'https://example.com' }],
      [{ kind: 'bogus', label: 'x', url: 'https://example.com' }],
    ]) {
      assert.throws(() => normalizeExternalLinks(bad), (error) => error?.code === 'bad_request')
    }
    assert.throws(() => normalizeExternalLinks('not-array'), (error) => error?.code === 'bad_request')

    const idea = services.ideas.create({ title: '链接选题' })
    const article = services.articles.create({ title: '链接文章', slug: 'links' })
    const added = services.links.add({ entityType: 'article', entityId: article.id, kind: 'engineering', label: '设计稿', url: 'https://example.com/design' })
    assert.equal(added.kind, 'engineering')
    assert.equal(added.label, '设计稿')
    assert.equal(added.url, 'https://example.com/design')
    assert.equal(collector.events.at(-1).action, 'link.added')
    assert.equal(collector.events.at(-1).entityType, 'article')
    const listed = services.links.list('article', article.id)
    assert.equal(listed.length, 1)
    assert.equal(listed[0].id, added.id)
    const articleRow = services.db.get('SELECT external_links_json FROM articles WHERE id = ?', article.id)
    assert.equal(JSON.parse(articleRow.external_links_json).length, 1)
    assert.equal(services.articles.get(article.id).externalLinks.length, 1)

    // duplicate URL on same entity rejected without corrupting existing link
    assert.throws(() => services.links.add({ entityType: 'article', entityId: article.id, kind: 'external', label: '重复', url: 'https://example.com/design' }), (error) => error?.code === 'conflict' || error?.code === 'bad_request')
    assert.equal(services.links.list('article', article.id).length, 1)

    const removed = services.links.removeById(added.id)
    assert.equal(removed.id, added.id)
    assert.equal(collector.events.at(-1).action, 'link.removed')
    assert.equal(services.links.list('article', article.id).length, 0)
    assert.equal(JSON.parse(services.db.get('SELECT external_links_json FROM articles WHERE id = ?', article.id).external_links_json).length, 0)
    assert.equal(services.articles.get(article.id).externalLinks.length, 0)

    // replace roundtrip on idea/update
    const links = [
      { kind: 'requirement', label: '需求', url: 'https://example.com/r' },
      { kind: 'external', label: '参考', url: 'https://example.com/e' },
    ]
    const updated = services.articles.update(article.id, { externalLinks: links })
    assert.equal(updated.externalLinks.length, 2)
    assert.deepEqual(updated.externalLinks.map((l) => l.url), ['https://example.com/r', 'https://example.com/e'])
    assert.equal(services.links.list('article', article.id).length, 2)
    assert.equal(JSON.parse(services.db.get('SELECT external_links_json FROM articles WHERE id = ?', article.id).external_links_json).length, 2)

    // links on task entity supported for T5
    services.db.transaction(() => {
      services.db.run("INSERT INTO tasks (id, type, status, title, created_at, updated_at) VALUES ('task_link', 'content', 'todo', '任务', 1, 1)")
    })
    services.links.add({ entityType: 'task', entityId: 'task_link', kind: 'external', label: 'Orca', url: 'https://example.com/t' })
    assert.equal(services.links.list('task', 'task_link').length, 1)
    assert.equal(JSON.parse(services.db.get("SELECT external_links_json FROM tasks WHERE id = 'task_link'").external_links_json).length, 1)
    assert.throws(() => services.links.add({ entityType: 'article', entityId: 'missing', kind: 'external', label: 'x', url: 'https://example.com' }), (error) => error?.code === 'not_found')
    assert.ok(idea.id.length > 0)
  } finally {
    await cleanup()
  }
})

test('article metadata update: channelOverrides/short title validation/codepoint limit, alias, ifRevision conflict, sourceUpdated derivation', async () => {
  const collector = eventCollector()
  const { services, cleanup } = await makeWorkbench({ deps: { events: collector } })
  try {
    const article = services.articles.create({
      title: '元数据文章',
      slug: 'meta',
      channelOverrides: { wechat: { title: '短标题', subtitle: '副标题' } },
      externalLinks: [{ kind: 'external', label: 'Orca', url: 'https://example.com/article' }],
    })
    assert.deepEqual(article.channelOverrides, { wechat: { title: '短标题', subtitle: '副标题' } })
    assert.equal(article.externalLinks.length, 1)
    assert.equal(article.sourceUpdated, false)

    const updated = services.articles.update(article.id, { channelTitleOverrides: { wechat: { title: '新短标题' } } })
    assert.deepEqual(updated.channelOverrides, { wechat: { title: '新短标题' } })
    assert.equal(updated.channelTitleOverrides, undefined)
    assert.equal(updated.revision, article.revision + 1)
    assert.equal(collector.events.at(-1).action, 'article.updated')
    assert.match(collector.events.at(-1).actor.type, /ui|agent/)

    assert.throws(() => services.articles.update(article.id, { channelOverrides: { wechat: { title: '   ' } } }), (error) => error?.code === 'bad_request' && error?.details?.field === 'channelOverrides.wechat.title')
    assert.throws(() => services.articles.update(article.id, { channelOverrides: { wechat: { title: '一'.repeat(33) } } }), (error) => error?.code === 'bad_request')
    const ok32 = services.articles.update(article.id, { channelOverrides: { wechat: { title: '一'.repeat(32) } } })
    assert.equal(ok32.channelOverrides.wechat.title.length, 32)
    assert.throws(() => services.articles.update(article.id, { channelOverrides: { wechat: { title: '一'.repeat(32) + '😀' } } }), (error) => error?.code === 'bad_request')

    const currentRevision = services.articles.get(article.id).revision
    assert.throws(
      () => services.articles.update(article.id, { title: 'X', ifRevision: currentRevision - 1 }),
      (error) => error?.code === 'conflict' && error?.status === 409 && error?.details?.current?.id === article.id,
    )
    assert.equal(services.articles.get(article.id).title, '元数据文章')
    const ok = services.articles.update(article.id, { title: '改标题', ifRevision: currentRevision })
    assert.equal(ok.title, '改标题')
    assert.equal(services.articles.get(article.id).revision, currentRevision + 1)
    assert.throws(() => services.articles.update(article.id, { externalLinks: [{ kind: 'external', label: 'x', url: 'ftp://bad' }] }), (error) => error?.code === 'bad_request')
    assert.throws(() => services.articles.update(article.id, { status: 'published' }), (error) => error?.code === 'bad_request')
    assert.throws(() => services.articles.update('missing', { title: 'x' }), (error) => error?.code === 'not_found')
  } finally {
    await cleanup()
  }
})
