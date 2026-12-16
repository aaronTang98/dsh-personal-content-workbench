import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import sharp from 'sharp'
import {
  resolveWechatAssets, inspectWechatAssets, nameExportImages, rewriteMarkdownImages,
  rewriteHtmlImages, writeAssetCache, extractImageUrls, IMAGE_MAX_BYTES,
} from '../../src/host/wechat/assets.js'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
const SMALL = fs.readFileSync(path.join(ROOT, 'test', 'fixtures', 'wechat', 'images', 'small.png'))
const LARGE = fs.readFileSync(path.join(ROOT, 'test', 'fixtures', 'wechat', 'images', 'large.png'))

function makeTemp() {
  const root = fs.mkdtempSync(path.join('/tmp', 'pcw-t9-assets-'))
  const blog = path.join(root, 'blog')
  fs.mkdirSync(path.join(blog, 'public', 'images'), { recursive: true })
  fs.mkdirSync(path.join(blog, 'images'), { recursive: true })
  fs.mkdirSync(path.join(root, 'image_store'), { recursive: true })
  fs.writeFileSync(path.join(blog, 'public', 'images', 'blog.png'), SMALL)
  fs.writeFileSync(path.join(blog, 'images', 'local.png'), SMALL)
  fs.writeFileSync(path.join(root, 'image_store', 'store.png'), SMALL)
  return { root, blog, imageStore: path.join(root, 'image_store') }
}

test('T9 assets: resolves 4 sources (nlark/jsDelivr/blog-root/local+image_store), compresses >1MB <=1MB, cache naming, rewrite images', async () => {
  const { root, blog, imageStore } = makeTemp()
  try {
    const md = [
      '# 图源',
      '![nlark](https://cdn.nlark.com/yuque/a.png)',
      '![jsdelivr](https://cdn.jsdelivr.net/gh/x/y/b.png)',
      '![blog](/images/blog.png)',
      '![local](./images/local.png)',
      '![store](image_store/store.png)',
      '![big](/images/large.png)',
    ].join('\n\n')
    fs.writeFileSync(path.join(blog, 'public', 'images', 'large.png'), LARGE)
    const fetchCalls = []
    const fetchImpl = async (url, init) => {
      fetchCalls.push({ url, method: init?.method })
      if (url.includes('nlark')) return new Response(SMALL, { status: 200, headers: { 'content-type': 'image/png' } })
      if (url.includes('jsdelivr')) return new Response(SMALL, { status: 200, headers: { 'content-type': 'image/png' } })
      return new Response('not found', { status: 404 })
    }
    const resolved = await resolveWechatAssets({ markdown: md, blogRepoDir: blog, imageStoreDir: imageStore, fetchImpl, sharpImpl: sharp })
    assert.equal(resolved.unresolved.length, 0)
    assert.equal(resolved.oversized.length, 0)
    assert.equal(resolved.entries.length, 6)
    assert.deepEqual(fetchCalls.map((c) => c.method), ['GET', 'GET'], 'only two remote images fetched, local not fetched')
    assert.equal(resolved.entries[0].source, 'remote')
    assert.equal(resolved.entries[2].source, 'blog-root')
    assert.equal(resolved.entries[3].source, 'local-relative')
    assert.equal(resolved.entries[4].source, 'image-store')
    const big = resolved.byUrl.get('/images/large.png')
    assert.ok(big)
    assert.equal(big.bytes > IMAGE_MAX_BYTES, true)
    assert.equal(big.compressedBytes <= IMAGE_MAX_BYTES, true, 'sharp compression must bring >1MB image <=1MB')
    for (const entry of resolved.entries) {
      assert.equal(entry.ok, true)
      assert.equal(/^[a-f0-9]{64}\.(png|jpg)$/.test(entry.cacheFileName), true)
      assert.equal(entry.cacheFileName.startsWith(entry.sha256), true)
      assert.ok(entry.width > 0 && entry.height > 0)
      assert.equal(entry.mime.startsWith('image/'), true)
    }
    const named = nameExportImages(resolved.entries)
    assert.equal(named[0].localName, `001-${named[0].hash8}.${named[0].ext}`)
    assert.equal(named[1].localName, `002-${named[1].hash8}.${named[1].ext}`)
    assert.equal(named.every((item, idx) => item.order === idx + 1 && item.localPath === `images/${item.localName}`), true)
    const mapping = new Map(named.map((entry) => [entry.originalUrl, entry.localPath]))
    const rewritten = rewriteMarkdownImages(md, mapping)
    assert.equal(/https?:\/\//.test(rewritten), false, 'no external image URLs remain after rewrite')
    assert.equal(rewritten.includes('](/images/') || rewritten.includes('](image_store/') || rewritten.includes('](./images/'), false)
    assert.equal(rewritten.includes('images/001-'), true)
    const htmlRewritten = rewriteHtmlImages('<p><img src="https://cdn.nlark.com/yuque/a.png" alt="x"></p>', mapping)
    assert.equal(htmlRewritten.includes('https://cdn.nlark.com'), false)
    assert.equal(htmlRewritten.includes('images/001-'), true)
    // cache write under cacheDir/wechat-images? writeAssetCache writes to given cacheDir directly
    const cacheDir = path.join(root, 'cache', 'wechat-images')
    const written = writeAssetCache(named, { cacheDir })
    assert.equal(written.length, named.length)
    for (const file of written) assert.equal(fs.existsSync(file), true)
    assert.equal(fs.readdirSync(cacheDir).includes(named[0].cacheFileName), true)
    assert.deepEqual(extractImageUrls(md).length, 6)
  } finally {
    fs.rmSync(root, { recursive: true, force: true })
  }
})

test('T9 assets: fetch 404/unresolved/missing local/unsupported URL/oversized/unconvertible covered; pure inspect does not fetch', async () => {
  const { root, blog, imageStore } = makeTemp()
  try {
    let fetchCount = 0
    const fetch404 = async () => { fetchCount += 1; return new Response('missing', { status: 404 }) }
    const md = [
      '![bad404](https://cdn.nlark.com/yuque/missing.png)',
      '![missing](/images/missing.png)',
      '![evil](https://evil.example.com/a.png)',
      '![empty]()',
      '![js](javascript:alert(1))',
    ].join('\n\n')
    const resolved = await resolveWechatAssets({ markdown: md, blogRepoDir: blog, imageStoreDir: imageStore, fetchImpl: fetch404 })
    assert.equal(resolved.entries.length, 0)
    assert.ok(resolved.unresolved.some((item) => item.url.includes('missing.png') && item.reason === 'fetch_failed' && item.status === 404))
    assert.ok(resolved.unresolved.some((item) => item.url === '/images/missing.png' && item.reason === 'file_missing'))
    assert.ok(resolved.unresolved.some((item) => item.reason === 'unsupported_source'))
    assert.ok(resolved.unresolved.some((item) => item.reason === 'empty_url'))
    assert.ok(resolved.unresolved.some((item) => item.reason === 'unsupported_scheme'))
    assert.equal(fetchCount, 1, 'only supported remote image fetched')
    // pure inspect with remote only: no network, skippedRemote listed but not unresolved
    fetchCount = 0
    const remoteMd = '![ok](https://cdn.nlark.com/yuque/a.png)'
    const inspected = await inspectWechatAssets({ markdown: remoteMd, blogRepoDir: blog, imageStoreDir: imageStore, fetchImpl: fetch404, allowNetwork: false })
    assert.equal(fetchCount, 0)
    assert.deepEqual(inspected.skippedRemote, ['https://cdn.nlark.com/yuque/a.png'])
    assert.equal(inspected.unresolved.length, 0)
    // local missing caught by pure inspect
    const missingInspect = await inspectWechatAssets({ markdown: '![m](/images/nope.png)', blogRepoDir: blog, imageStoreDir: imageStore, allowNetwork: false })
    assert.equal(missingInspect.unresolved.length, 1)
    // oversized/unconvertible via fake sharp: cannot compress below max
    const bigBuffer = Buffer.alloc(IMAGE_MAX_BYTES + 10, 1)
    const fakeChain = { toBuffer: async () => bigBuffer }
    const fakeSharp = () => ({
      metadata: async () => ({ format: 'png', width: 10, height: 10, hasAlpha: true }),
      png: () => fakeChain,
      jpeg: () => fakeChain,
      flatten: () => fakeSharp(),
      resize: () => fakeSharp(),
      stats: async () => ({}),
    })
    const localBig = path.join(blog, 'public', 'images', 'fakebig.png')
    fs.writeFileSync(localBig, bigBuffer)
    const oversized = await resolveWechatAssets({ markdown: '![big](/images/fakebig.png)', blogRepoDir: blog, imageStoreDir: imageStore, sharpImpl: fakeSharp })
    assert.equal(oversized.entries.length, 0)
    assert.equal(oversized.oversized.length, 1)
    assert.equal(oversized.oversized[0].reason, 'too_large')
    // invalid image bytes => unresolved
    fs.writeFileSync(path.join(blog, 'public', 'images', 'broken.png'), 'not-an-image')
    const broken = await resolveWechatAssets({ markdown: '![b](/images/broken.png)', blogRepoDir: blog, imageStoreDir: imageStore })
    assert.ok(broken.unresolved.some((item) => item.reason === 'invalid_image'))
  } finally {
    fs.rmSync(root, { recursive: true, force: true })
  }
})
