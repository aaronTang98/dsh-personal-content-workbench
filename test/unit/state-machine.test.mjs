import test from 'node:test'
import assert from 'node:assert/strict'
import { makeWorkbench } from '../helpers/make-workbench.mjs'
import {
  ARTICLE_TRANSITIONS,
  canTransitionArticle,
  assertArticleTransition,
  IDEA_TO_ARTICLE_STATUS,
  mapIdeaStatusToArticleStatus,
} from '../../src/host/shared/statuses.js'

function eventCollector() {
  const events = []
  return { events, emit(event) { events.push(event); return event }, record(event) { events.push(event); return event } }
}

function seedVersion(services, articleId, id = 'ver_manual') {
  const now = services.clock.now()
  services.db.transaction(() => {
    services.db.run('INSERT INTO article_versions (id, article_id, version_no, content_hash, source, word_count, image_manifest_json, canonical_json, gate_meta_json, fetched_at, created_reason) VALUES (?,?,?,?,?,?,?,?,?,?,?)',
      id, articleId, 1, 'hash-1', 'local', 10, '[]', '{}', '{}', now, 'manual')
    services.db.run('UPDATE articles SET current_version_id = ?, source_hash = ?, last_synced_at = ? WHERE id = ?', id, 'hash-1', now, articleId)
  })
  return id
}

test('article transition table covers every allowed edge and rejects all others without writing', async () => {
  const collector = eventCollector()
  const { services, cleanup } = await makeWorkbench({ deps: { events: collector, reviewProvider: () => ({ ok: true, findings: [] }) } })
  try {
    const expected = {
      idea: ['outline'],
      outline: ['drafting'],
      drafting: ['in_review'],
      in_review: ['drafting', 'ready'],
      ready: ['publishing', 'in_review', 'archived'],
      publishing: ['published', 'ready'],
      published: ['needs_revision', 'archived'],
      needs_revision: ['in_review', 'ready', 'archived'],
      archived: [],
    }
    for (const [from, tos] of Object.entries(expected)) {
      for (const to of tos) {
        assert.equal(canTransitionArticle(from, to), true, `${from} -> ${to}`)
        assert.equal(assertArticleTransition(from, to), true)
      }
    }
    // illegal edges
    assert.equal(canTransitionArticle('idea', 'ready'), false)
    assert.equal(canTransitionArticle('outline', 'ready'), false)
    assert.equal(canTransitionArticle('drafting', 'ready'), false)
    assert.equal(canTransitionArticle('published', 'drafting'), false)
    assert.equal(canTransitionArticle('archived', 'published'), false)
    assert.throws(() => assertArticleTransition('idea', 'ready'), (error) => error?.code === 'invalid_state_transition' && error?.status === 409)

    const article = services.articles.create({ title: '状态机文章', slug: 'sm' })
    assert.equal(article.status, 'outline')
    services.articles.updateStatus(article.id, { to: 'drafting' })
    seedVersion(services, article.id)
    const beforeStatus = services.db.get('SELECT status, revision FROM articles WHERE id = ?', article.id)
    const beforeEvents = collector.events.length
    assert.throws(() => services.articles.updateStatus(article.id, { to: 'published' }), (error) => error?.code === 'invalid_state_transition' && error?.status === 409)
    const after = services.db.get('SELECT status, revision FROM articles WHERE id = ?', article.id)
    assert.deepEqual(after, beforeStatus)
    assert.equal(collector.events.length, beforeEvents, 'illegal transition must not write events')

    services.articles.updateStatus(article.id, { to: 'in_review' })
    assert.equal(services.articles.get(article.id).status, 'in_review')
    assert.equal(services.articles.get(article.id).status, 'in_review')
    assert.ok(collector.events.some((event) => event.action === 'article.status_changed' && event.payload?.from === 'drafting' && event.payload?.to === 'in_review'))
    services.articles.updateStatus(article.id, { to: 'ready' })
    assert.equal(services.articles.get(article.id).status, 'ready')
    services.articles.updateStatus(article.id, { to: 'publishing' })
    services.articles.updateStatus(article.id, { to: 'published' })
    services.articles.updateStatus(article.id, { to: 'needs_revision' })
    services.articles.updateStatus(article.id, { to: 'in_review' })
    services.articles.updateStatus(article.id, { to: 'drafting' })
    assert.equal(services.articles.get(article.id).status, 'drafting')
  } finally {
    await cleanup()
  }
})

test('idea-to-article mapping: idea/writing/ready/published map correctly; dropped rejected 409; direct defaults outline', async () => {
  const collector = eventCollector()
  const reviews = []
  const reviewProvider = ({ article }) => {
    const verdict = reviews.find((item) => item.articleId === article.id)
    return verdict ?? { ok: false, findings: [{ id: 'review.missing', severity: 'block', message: '尚无审校记录' }] }
  }
  const { services, cleanup } = await makeWorkbench({ deps: { events: collector, reviewProvider } })
  try {
    assert.deepEqual(IDEA_TO_ARTICLE_STATUS, { idea: 'idea', writing: 'drafting', ready: 'ready', published: 'published' })
    assert.equal(mapIdeaStatusToArticleStatus('idea'), 'idea')
    assert.equal(mapIdeaStatusToArticleStatus('writing'), 'drafting')
    assert.equal(mapIdeaStatusToArticleStatus('ready'), 'ready')
    assert.equal(mapIdeaStatusToArticleStatus('published'), 'published')
    assert.throws(() => mapIdeaStatusToArticleStatus('dropped'), (error) => error?.code === 'invalid_state_transition')

    const cases = [
      ['idea', 'idea', null],
      ['writing', 'drafting', null],
      ['ready', 'ready', null],
      ['published', 'published', 'https://example.com/old-post'],
    ]
    for (const [ideaStatus, expectedArticleStatus, sourceUrl] of cases) {
      const idea = services.ideas.create({ title: `选题-${ideaStatus}`, column: '技术', angle: '角度', status: ideaStatus, sourceRefs: sourceUrl ? `素材 ${sourceUrl} 参考` : '素材' })
      const article = services.articles.create({ ideaId: idea.id, title: `文章-${ideaStatus}`, slug: `slug-${ideaStatus}` })
      assert.equal(article.status, expectedArticleStatus)
      assert.equal(article.ideaId, idea.id)
      if (sourceUrl) assert.equal(article.canonicalUrl, sourceUrl)
      assert.equal(services.ideas.get(idea.id).status, ideaStatus, 'idea status preserved')
    }

    const dropped = services.ideas.create({ title: '放弃选题', status: 'dropped' })
    const countBefore = services.db.get('SELECT COUNT(*) AS n FROM articles').n
    assert.throws(() => services.articles.create({ ideaId: dropped.id, title: '不该创建', slug: 'no' }), (error) => error?.code === 'invalid_state_transition' && error?.status === 409)
    assert.equal(services.db.get('SELECT COUNT(*) AS n FROM articles').n, countBefore)
    assert.throws(() => services.articles.create({ ideaId: 'missing-idea', title: 'x', slug: 'x' }), (error) => error?.code === 'not_found')

    const directDefault = services.articles.create({ title: '直接创建默认', slug: 'default' })
    assert.equal(directDefault.status, 'outline')
    assert.equal(directDefault.currentVersion, null)
    assert.equal(directDefault.revision, 1)
    assert.deepEqual(directDefault.externalLinks, [])
    assert.deepEqual(directDefault.publications, [])
    assert.deepEqual(directDefault.channelOverrides, {})
    const directIdea = services.articles.create({ title: '直接创建 idea', slug: 'direct-idea', status: 'idea' })
    assert.equal(directIdea.status, 'idea')
    assert.throws(() => services.articles.create({ title: '非法初始状态', slug: 'bad', status: 'drafting' }), (error) => error?.code === 'bad_request')
  } finally {
    await cleanup()
  }
})

test('transition to ready requires current version and review provider without blocker; findings returned on 409', async () => {
  const collector = eventCollector()
  let verdict = { ok: false, findings: [{ id: 'review.ai_generated', severity: 'block', blocks: ['site'], message: '仍有阻断项' }] }
  const reviewProvider = () => verdict
  const { services, cleanup } = await makeWorkbench({ deps: { events: collector, reviewProvider } })
  try {
    const article = services.articles.create({ title: '审校文章', slug: 'review' })
    services.articles.updateStatus(article.id, { to: 'drafting' })
    services.articles.updateStatus(article.id, { to: 'in_review' })
    // no version -> blocked
    assert.throws(
      () => services.articles.updateStatus(article.id, { to: 'ready' }),
      (error) => error?.code === 'review_blocked' && error?.status === 409 && Array.isArray(error?.details?.findings),
    )
    assert.equal(services.articles.get(article.id).status, 'in_review')
    seedVersion(services, article.id)
    // provider reports blocker
    assert.throws(
      () => services.articles.updateStatus(article.id, { to: 'ready' }),
      (error) => error?.code === 'review_blocked' && error.details.findings.some((f) => f.id === 'review.ai_generated'),
    )
    assert.equal(services.articles.get(article.id).status, 'in_review')
    verdict = { ok: false, findings: [{ id: 'note', severity: 'info', message: '仅提示' }] }
    const ready = services.articles.updateStatus(article.id, { to: 'ready' })
    assert.equal(ready.status, 'ready')
    assert.ok(collector.events.some((e) => e.action === 'article.status_changed' && e.payload?.to === 'ready'))
  } finally {
    await cleanup()
  }
})
