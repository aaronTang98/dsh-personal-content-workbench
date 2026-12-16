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

test('T9 assets security/fixes: reference-style images extracted/rewritten; redirects rejected + download size limit; local path jail (no sibling escape except image_store)', async () => {
  const root = fs.mkdtempSync(path.join('/tmp', 'pcw-t9-assets-sec-'))
  const blog = path.join(root, 'blog')
  const imageStore = path.join(root, 'image_store')
  const secretDir = path.join(root, 'secret')
  fs.mkdirSync(path.join(blog, 'public', 'images'), { recursive: true })
  fs.mkdirSync(path.join(blog, 'images'), { recursive: true })
  fs.mkdirSync(imageStore, { recursive: true })
  fs.mkdirSync(secretDir, { recursive: true })
  fs.writeFileSync(path.join(blog, 'public', 'images', 'blog.png'), SMALL)
  fs.writeFileSync(path.join(blog, 'images', 'local.png'), SMALL)
  fs.writeFileSync(path.join(imageStore, 'store.png'), SMALL)
  fs.writeFileSync(path.join(secretDir, 's.png'), SMALL)
  try {
    // reference-style images resolved & rewritten (remote + local)
    const refCalls = []
    const fetchPng = async (url, init) => { refCalls.push({ url, redirect: init?.redirect }); return new Response(SMALL, { status: 200, headers: { 'content-type': 'image/png' } }) }
    const refMd = '# 参考图\n\n![远程参考图][img]\n\n![本地参考图][local]\n\n[img]: https://cdn.nlark.com/yuque/ref.png "标题"\n[local]: /images/blog.png\n'
    assert.deepEqual(extractImageUrls(refMd), ['https://cdn.nlark.com/yuque/ref.png', '/images/blog.png'])
    const refResolved = await resolveWechatAssets({ markdown: refMd, blogRepoDir: blog, imageStoreDir: imageStore, fetchImpl: fetchPng })
    assert.equal(refResolved.unresolved.length, 0)
    assert.equal(refResolved.entries.length, 2)
    assert.equal(refCalls.length, 1)
    assert.equal(refCalls[0].redirect, 'manual')
    const refNamed = nameExportImages(refResolved.entries)
    const refMap = new Map(refNamed.map((e) => [e.originalUrl, e.localPath]))
    const refRewritten = rewriteMarkdownImages(refMd, refMap)
    assert.equal(refRewritten.includes('https://cdn.nlark.com'), false, 'reference definition external URL rewritten')
    assert.equal(refRewritten.includes('](/images/blog.png)') || refRewritten.includes('[local]: /images/blog.png'), false)
    assert.match(refRewritten, /^\[img\]: images\/001-[a-f0-9]{8}\.png "标题"$/m)
    assert.match(refRewritten, /^\[local\]: images\/002-[a-f0-9]{8}\.png$/m)
    assert.equal(refRewritten.includes('![远程参考图][img]'), true)
    // no external URLs in rendered HTML after rewrite
    const { renderWechatArticle } = await import('../../src/host/wechat/renderer.js')
    const rendered = renderWechatArticle(refRewritten)
    assert.equal(rendered.html.includes('cdn.nlark.com'), false)
    assert.equal(rendered.html.includes('src="images/001-'), true)
    // reference bad URL (unsafe scheme) rejected by preflight asset syntax check
    const { preflightWechat } = await import('../../src/host/wechat/preflight.js')
    const badRef = preflightWechat({ title: '参考坏图', markdown: '---\ndate: 2026-12-16\n---\n\n![x][bad]\n\n[bad]: javascript:alert(1)\n', cover: { ok: true } })
    assert.ok(badRef.checks.some((c) => c.id === 'wechat.assets.unresolved' && c.blocks.includes('export')))
    assert.equal(badRef.gateStatus.export, false)
    // reference remote 404 blocks export preflight (unresolved)
    const ref404 = await resolveWechatAssets({ markdown: refMd, blogRepoDir: blog, imageStoreDir: imageStore, fetchImpl: async () => new Response('missing', { status: 404 }) })
    assert.equal(ref404.entries.length, 1, 'only local resolved')
    assert.ok(ref404.unresolved.some((u) => u.url.includes('cdn.nlark.com') && u.reason === 'fetch_failed'))

    // redirect to internal/non-whitelist host: redirect:'manual' + reject 3xx, never followed
    let redirectInit = null
    const redirectResolved = await resolveWechatAssets({
      markdown: '![r](https://cdn.nlark.com/yuque/redirect.png)',
      blogRepoDir: blog,
      fetchImpl: async (url, init) => { redirectInit = init; return new Response(null, { status: 302, headers: { location: 'http://127.0.0.1:9999/secret.png' } }) },
    })
    assert.equal(redirectInit.redirect, 'manual')
    assert.equal(redirectResolved.entries.length, 0)
    assert.equal(redirectResolved.unresolved[0].reason, 'redirect_rejected')
    assert.equal(redirectResolved.unresolved[0].status, 302)
    // redirected flag also rejected even if fetch impl followed
    const flagged = await resolveWechatAssets({
      markdown: '![r](https://cdn.nlark.com/yuque/redirect.png)', blogRepoDir: blog,
      fetchImpl: async () => { const r = new Response(SMALL, { status: 200 }); Object.defineProperty(r, 'redirected', { value: true }); return r },
    })
    assert.equal(flagged.entries.length, 0)
    assert.equal(flagged.unresolved[0].reason, 'redirect_rejected')
    // download size limit: Content-Length declared too large and streaming body too large
    const declaredBig = await resolveWechatAssets({
      markdown: '![big](https://cdn.nlark.com/yuque/big.png)', blogRepoDir: blog, maxDownloadBytes: 1024,
      fetchImpl: async () => new Response(SMALL, { status: 200, headers: { 'content-length': '104857600' } }),
    })
    assert.equal(declaredBig.entries.length, 0)
    assert.equal(declaredBig.unresolved[0].reason, 'download_too_large')
    const streamBig = await resolveWechatAssets({
      markdown: '![big](https://cdn.nlark.com/yuque/big2.png)', blogRepoDir: blog, maxDownloadBytes: 1024,
      fetchImpl: async () => new Response(new ReadableStream({ start(controller) { controller.enqueue(new Uint8Array(2048)); controller.close() } }), { status: 200 }),
    })
    assert.equal(streamBig.entries.length, 0)
    assert.equal(streamBig.unresolved[0].reason, 'download_too_large')
    const bufBig = await resolveWechatAssets({
      markdown: '![big](https://cdn.nlark.com/yuque/big3.png)', blogRepoDir: blog, maxDownloadBytes: 10,
      fetchImpl: async () => ({ status: 200, ok: true, headers: new Headers(), arrayBuffer: async () => SMALL.buffer.slice(SMALL.byteOffset, SMALL.byteOffset + SMALL.byteLength) }),
    })
    assert.equal(bufBig.entries.length, 0)
    assert.equal(bufBig.unresolved[0].reason, 'download_too_large')

    // local path jail: allowed roots only blog, blog/public; image_store prefix only image_store dir
    const jailMd = [
      '![sib](secret/s.png)',
      '![up](../secret/s.png)',
      '![absup](/../secret/s.png)',
      '![imgtrav](image_store/../secret/s.png)',
      '![okstore](image_store/store.png)',
      '![okstoreup](../image_store/store.png)',
      '![okblog](/images/blog.png)',
      '![oklocal](./images/local.png)',
    ].join('\n\n')
    const jail = await resolveWechatAssets({ markdown: jailMd, blogRepoDir: blog, imageStoreDir: imageStore })
    assert.equal(jail.entries.length, 4, JSON.stringify(jail.unresolved))
    const jailUrls = jail.entries.map((e) => e.originalUrl)
    assert.deepEqual(jailUrls, ['image_store/store.png', '../image_store/store.png', '/images/blog.png', './images/local.png'])
    const jailUnresolved = jail.unresolved.map((u) => u.url)
    assert.equal(jailUnresolved.includes('secret/s.png'), true)
    assert.equal(jailUnresolved.includes('../secret/s.png'), true)
    assert.equal(jailUnresolved.includes('/../secret/s.png'), true)
    assert.equal(jailUnresolved.includes('image_store/../secret/s.png'), true)
    // symlink escape: link inside blog pointing to sibling secret file must be rejected; symlink inside root to allowed file may resolve
    fs.symlinkSync(path.join(secretDir, 's.png'), path.join(blog, 'evil-link.png'))
    fs.symlinkSync(path.join(blog, 'images', 'local.png'), path.join(blog, 'ok-link.png'))
    const symlink = await resolveWechatAssets({ markdown: '![evil](evil-link.png)\n\n![ok](ok-link.png)', blogRepoDir: blog, imageStoreDir: imageStore })
    assert.deepEqual(symlink.entries.map((e) => e.originalUrl), ['ok-link.png'])
    assert.ok(symlink.unresolved.some((u) => u.url === 'evil-link.png'))
    // absolute path traversal to sibling outside roots
    const absEscape = await resolveWechatAssets({ markdown: '![abs](/images/../../secret/s.png)', blogRepoDir: blog, imageStoreDir: imageStore })
    assert.equal(absEscape.entries.length, 0)
    assert.ok(absEscape.unresolved.some((u) => u.reason === 'path_forbidden'))
  } finally {
    fs.rmSync(root, { recursive: true, force: true })
  }
})

test('T9 assets symlink jail: outward symlink in blog/public/image_store/parent-dir/absolute/dangling/circular rejected without reading; internal symlinks allowed', async () => {
  const root = fs.mkdtempSync(path.join('/tmp', 'pcw-t9-symlink-'))
  const blog = path.join(root, 'blog')
  const imageStore = path.join(root, 'image_store')
  const secret = path.join(root, 'secret')
  fs.mkdirSync(path.join(blog, 'public', 'images'), { recursive: true })
  fs.mkdirSync(path.join(blog, 'images'), { recursive: true })
  fs.mkdirSync(imageStore, { recursive: true })
  fs.mkdirSync(secret, { recursive: true })
  fs.writeFileSync(path.join(blog, 'public', 'images', 'pub.png'), SMALL)
  fs.writeFileSync(path.join(blog, 'images', 'local.png'), SMALL)
  fs.writeFileSync(path.join(imageStore, 'store.png'), SMALL)
  fs.writeFileSync(path.join(secret, 's.png'), SMALL)
  try {
    // outward symlinks in all allowed roots
    fs.symlinkSync(path.join(secret, 's.png'), path.join(blog, 'evil-blog.png'))
    fs.symlinkSync(path.join(secret, 's.png'), path.join(blog, 'public', 'images', 'evil-pub.png'))
    fs.symlinkSync(path.join(secret, 's.png'), path.join(imageStore, 'evil-store.png'))
    // parent directory symlink pointing outside
    fs.symlinkSync(secret, path.join(blog, 'evil-dir'))
    // absolute-path reference through public symlink
    fs.symlinkSync(path.join(secret, 's.png'), path.join(blog, 'public', 'images', 'evil-abs.png'))
    // dangling and circular symlinks
    fs.symlinkSync(path.join(secret, 'does-not-exist.png'), path.join(blog, 'dangling.png'))
    fs.symlinkSync('loop-b.png', path.join(blog, 'loop-a.png'))
    fs.symlinkSync('loop-a.png', path.join(blog, 'loop-b.png'))
    // internal symlinks targeting inside allowed roots (allowed only if realpath stays inside root)
    fs.symlinkSync(path.join(blog, 'images', 'local.png'), path.join(blog, 'internal-link.png'))
    fs.symlinkSync(path.join(imageStore, 'store.png'), path.join(imageStore, 'internal-store-link.png'))
    const md = [
      '![out-blog](evil-blog.png)',
      '![out-pub](/images/evil-pub.png)',
      '![out-store](image_store/evil-store.png)',
      '![parent](evil-dir/s.png)',
      '![abs](/images/evil-abs.png)',
      '![dangling](dangling.png)',
      '![loop](loop-a.png)',
      '![ok-blog](internal-link.png)',
      '![ok-store](image_store/internal-store-link.png)',
      '![ok-pub](/images/pub.png)',
      '![ok-local](./images/local.png)',
    ].join('\n\n')
    const resolved = await resolveWechatAssets({ markdown: md, blogRepoDir: blog, imageStoreDir: imageStore })
    assert.deepEqual(resolved.entries.map((e) => e.originalUrl), ['internal-link.png', 'image_store/internal-store-link.png', '/images/pub.png', './images/local.png'])
    for (const bad of ['evil-blog.png', '/images/evil-pub.png', 'image_store/evil-store.png', 'evil-dir/s.png', '/images/evil-abs.png', 'dangling.png', 'loop-a.png']) {
      assert.equal(resolved.entries.some((e) => e.originalUrl === bad), false, `${bad} must not resolve`)
      assert.equal(resolved.unresolved.some((u) => u.url === bad), true, `${bad} must be unresolved`)
    }
    assert.equal(resolved.unresolved.every((u) => typeof u.reason === 'string'), true)
  } finally {
    fs.rmSync(root, { recursive: true, force: true })
  }
})
