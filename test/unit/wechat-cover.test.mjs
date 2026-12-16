import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import sharp from 'sharp'
import {
  generateWechatCovers, resolveFontFiles, normalizeCoverSubtitle, formatBrandLine, COVER_TEMPLATE_ID, COVER_SIZES,
} from '../../src/host/wechat/cover.js'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
const COVER_TEMPLATE_DIR = path.join(ROOT, 'src', 'host', 'wechat', 'templates', 'cover')
const LONG_TITLE = '一个人指挥一群 Agent，一个团队与一群 Agent 共事：Orca 和 Multica 差的不只是人数'

test('T9 cover: single default template; outputs 900x383 and 900x900 PNG valid via sharp; deterministic same input/hash', async () => {
  const templates = fs.readdirSync(COVER_TEMPLATE_DIR)
  assert.deepEqual(templates, ['default.svg'])
  assert.equal(COVER_TEMPLATE_ID, 'default')
  assert.deepEqual(COVER_SIZES.cover235, { width: 900, height: 383, ratio: '2.35:1' })
  assert.deepEqual(COVER_SIZES.cover11, { width: 900, height: 900, ratio: '1:1' })
  const fontFiles = resolveFontFiles()
  assert.ok(fontFiles.length >= 1)
  const input = {
    title: LONG_TITLE,
    digest: '这是摘要，用于封面副标题。',
    author: 'leileitang',
    brandName: '测试品牌',
    now: 1797445600000,
    generatedAt: '2026-12-17T00:00:00.000Z',
  }
  const a = generateWechatCovers(input)
  const b = generateWechatCovers(input)
  assert.equal(a.cover235.width, 900)
  assert.equal(a.cover235.height, 383)
  assert.equal(a.cover11.width, 900)
  assert.equal(a.cover11.height, 900)
  assert.equal(a.cover235.mime, 'image/png')
  assert.equal(a.cover235.buffer.slice(0, 8).toString('hex'), '89504e470d0a1a0a')
  assert.equal(a.cover11.buffer.slice(0, 8).toString('hex'), '89504e470d0a1a0a')
  assert.equal(a.cover235.sha256, b.cover235.sha256)
  assert.equal(a.cover11.sha256, b.cover11.sha256)
  assert.deepEqual(a.cover235.buffer, b.cover235.buffer)
  const m235 = await sharp(a.cover235.buffer).metadata()
  const m11 = await sharp(a.cover11.buffer).metadata()
  assert.equal(m235.width, 900); assert.equal(m235.height, 383); assert.equal(m235.format, 'png')
  assert.equal(m11.width, 900); assert.equal(m11.height, 900); assert.equal(m11.format, 'png')
  assert.equal(a.templateId, 'default')
  assert.equal(a.brandLine, '测试品牌 · 2026.12')
  assert.equal(a.brandName, '测试品牌')
  assert.deepEqual(a.covers.cover235.sha256, a.cover235.sha256)
  assert.equal(a.subtitle.includes('这是摘要'), true)
})

test('T9 cover: empty/long mixed title deterministic truncation; brand missing placeholder warning; subtitle de-markdown; font injection missing explicit error', () => {
  const fixed = { now: 1797445600000, generatedAt: '2026-12-17T00:00:00.000Z', author: '作者' }
  const emptyTitle = generateWechatCovers({ ...fixed, title: '' })
  assert.equal(emptyTitle.cover235.width, 900)
  assert.equal(emptyTitle.cover235.sha256, generateWechatCovers({ ...fixed, title: '' }).cover235.sha256)
  const long = generateWechatCovers({ ...fixed, title: LONG_TITLE + ' Extra English Words '.repeat(20), brandName: '' })
  const long2 = generateWechatCovers({ ...fixed, title: LONG_TITLE + ' Extra English Words '.repeat(20), brandName: '' })
  assert.equal(long.cover235.sha256, long2.cover235.sha256)
  assert.equal(long.brandName, '公众号')
  assert.equal(long.brandLine.includes('公众号'), true)
  assert.ok(long.warnings.some((w) => w.id === 'wechat.brand.missing' || w.id === 'wechat.brand.missing'))
  assert.equal(long.cover11.width, 900)
  assert.equal(normalizeCoverSubtitle({ digest: '> 引用摘要 **加粗** [链接](https://e.com)', title: 'x' }), '引用摘要 加粗 链接')
  assert.equal(formatBrandLine('', null, { yearMonth: '2026.12' }).brandLine, '公众号 · 2026.12')
  assert.equal(formatBrandLine('品牌A', '{brand}/{YYYY.MM}', { yearMonth: '2026.12' }).brandLine, '品牌A/2026.12')
  assert.throws(() => generateWechatCovers({ ...fixed, title: 'x', fontPaths: ['/tmp/definitely-no-such-font.ttf'] }), (error) => /字体/.test(error.message))
  assert.throws(() => generateWechatCovers({ ...fixed, title: 'x', fontPath: '/tmp/definitely-no-such-font.ttf' }), (error) => /字体/.test(error.message))
})
