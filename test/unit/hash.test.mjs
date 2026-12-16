import test from 'node:test'
import assert from 'node:assert/strict'
import {
  normalizeBody,
  parseGateMeta,
  buildCanonical,
  serializeCanonical,
  computeContentHash,
  extractImageUrls,
  countWords,
  canonicalJson,
  sha256Hex,
} from '../../src/host/domain/hash.js'

const META = { blog: true, status: 'draft', topic: 'ai', date: '2026-12-15', slug: 'demo', description: '简介' }
const TITLE = '示例标题'

test('canonical_json has fixed key order v/title/body/meta and meta fixed keys', () => {
  const canonical = buildCanonical({ title: TITLE, body: '# 正文\n\n内容\n\n\n', meta: META })
  assert.deepEqual(Object.keys(canonical), ['v', 'title', 'body', 'meta'])
  assert.deepEqual(Object.keys(canonical.meta), ['blog', 'status', 'topic', 'date', 'slug', 'description'])
  assert.equal(canonical.v, 1)
  assert.equal(canonical.title, TITLE)
  assert.equal(canonical.body, '# 正文\n\n内容')
  const json = serializeCanonical(canonical)
  assert.equal(json, '{"v":1,"title":"示例标题","body":"# 正文\\n\\n内容","meta":{"blog":true,"status":"draft","topic":"ai","date":"2026-12-15","slug":"demo","description":"简介"}}')
  assert.equal(computeContentHash({ title: TITLE, body: '# 正文\n\n内容', meta: META }), sha256Hex(json))
  assert.match(computeContentHash({ title: TITLE, body: '# 正文\n\n内容', meta: META }), /^[0-9a-f]{64}$/)
})

test('CRLF/LF and trailing blank lines normalize to the same hash; same input is stable', () => {
  const lf = computeContentHash({ title: TITLE, body: '第一行\n第二行\n\n', meta: META })
  const crlf = computeContentHash({ title: TITLE, body: '第一行\r\n第二行\r\n\r\n', meta: META })
  const cr = computeContentHash({ title: TITLE, body: '第一行\r第二行\r\r', meta: META })
  assert.equal(lf, crlf)
  assert.equal(lf, cr)
  assert.equal(lf, computeContentHash({ title: TITLE, body: '第一行\n第二行', meta: META }))
  assert.equal(normalizeBody('a\r\nb\r\n\r\n'), 'a\nb')
  assert.equal(normalizeBody('a\n\nb\n'), 'a\n\nb')
})

test('title, body, meta, and image URL changes all change hash', () => {
  const base = { title: TITLE, body: '![图](https://cdn.nlark.com/a.png)\n\n正文', meta: META }
  const h = computeContentHash(base)
  assert.notEqual(computeContentHash({ ...base, title: '改名' }), h)
  assert.notEqual(computeContentHash({ ...base, body: base.body + '。' }), h)
  assert.notEqual(computeContentHash({ ...base, body: base.body.replace('a.png', 'b.png') }), h)
  assert.notEqual(computeContentHash({ ...base, meta: { ...META, blog: false } }), h)
  assert.notEqual(computeContentHash({ ...base, meta: { ...META, topic: 'other' } }), h)
  assert.equal(computeContentHash(base), h)
})

test('parseGateMeta supports --- frontmatter and ```yaml code fence with same rules', () => {
  const front = `---\nblog: true\nstatus: draft\ntopic: ai\ndate: 2026-12-15\nslug: demo\ndescription: 简介\n---\n\n# 正文\n`
  const yamlBlock = '```yaml\nblog: false\nstatus: published\ntopic: 技术\ndate: "2026-12-16"\nslug: demo-2\ndescription: 描述\n```\n# 正文\n'
  const frontMeta = parseGateMeta(front)
  assert.deepEqual(frontMeta, { blog: true, status: 'draft', topic: 'ai', date: '2026-12-15', slug: 'demo', description: '简介' })
  const yamlMeta = parseGateMeta(yamlBlock)
  assert.deepEqual(yamlMeta, { blog: false, status: 'published', topic: '技术', date: '2026-12-16', slug: 'demo-2', description: '描述' })
  const none = parseGateMeta('# 没有元数据\n正文')
  assert.deepEqual(none, { blog: null, status: null, topic: null, date: null, slug: null, description: null })
  // body normalization does not strip metadata/content or localize image URLs
  const hashed = computeContentHash({ title: TITLE, body: front, meta: frontMeta })
  assert.match(hashed, /^[0-9a-f]{64}$/)
})

test('image URL extraction and word count helpers', () => {
  const body = '正文 ![alt](https://cdn.nlark.com/a.png) <img src="https://example.com/b.jpg"> ![dup](https://cdn.nlark.com/a.png)'
  const urls = extractImageUrls(body)
  assert.deepEqual(urls.map((item) => item.url), ['https://cdn.nlark.com/a.png', 'https://example.com/b.jpg'])
  assert.ok(countWords('hello world 你好世界') > 0)
  assert.equal(countWords(''), 0)
})

test('canonicalJson is deterministic for object key order; sha256Hex is utf8 sha256', () => {
  assert.equal(canonicalJson({ b: 1, a: { y: 2, x: 3 } }), canonicalJson({ a: { x: 3, y: 2 }, b: 1 }))
  assert.equal(canonicalJson({ a: 1 }), '{"a":1}')
  assert.equal(sha256Hex('abc'), 'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad')
})
