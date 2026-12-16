import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import {
  assertSafeRelativePath,
  resolveSafePath,
  isPathInside,
  createExportsService,
} from '../../src/host/domain/exports.js'
import { makeTempEnv } from '../helpers/temp-env.mjs'
import { makeWorkbench } from '../helpers/make-workbench.mjs'

const SENTINEL = 'SENTINEL_ARTIFACT_EXPORT_006'

test('safe path helpers reject .., absolute, null byte, backslash/Windows absolute and symlink escape', () => {
  const env = makeTempEnv()
  try {
    const root = path.join(env.root, 'root')
    const outside = path.join(env.root, 'outside')
    fs.mkdirSync(path.join(root, 'sub'), { recursive: true })
    fs.mkdirSync(outside, { recursive: true })
    fs.writeFileSync(path.join(outside, 'secret.txt'), 'outside')
    fs.writeFileSync(path.join(root, 'sub', 'ok.txt'), 'ok')
    fs.writeFileSync(path.join(root, 'inside.txt'), 'inside')

    assert.equal(assertSafeRelativePath('exports/a.html'), 'exports/a.html')
    assert.equal(assertSafeRelativePath('a/b/c.txt'), 'a/b/c.txt')
    for (const bad of ['', '   ', '../escape.txt', 'a/../../b.txt', '/etc/passwd', 'C:\\Windows\\win.ini', 'a\\b.txt', 'a\0b', null, 123, '.', '..']) {
      assert.throws(() => assertSafeRelativePath(bad), (error) => error?.code === 'bad_request', String(bad))
    }
    assert.equal(isPathInside(root, path.join(root, 'sub', 'ok.txt')), true)
    assert.equal(isPathInside(root, path.join(root, '..', 'outside', 'secret.txt')), false)
    assert.equal(isPathInside(root, root), true)
    assert.equal(resolveSafePath(root, 'sub/ok.txt'), path.join(root, 'sub', 'ok.txt'))
    assert.throws(() => resolveSafePath(root, '../outside/secret.txt'), (error) => error?.code === 'bad_request')
    assert.throws(() => resolveSafePath(root, '/etc/passwd'), (error) => error?.code === 'bad_request')

    const linkDir = path.join(root, 'linkdir')
    const linkFile = path.join(root, 'linkfile.txt')
    fs.symlinkSync(outside, linkDir)
    fs.symlinkSync(path.join(outside, 'secret.txt'), linkFile)
    assert.throws(() => resolveSafePath(root, 'linkdir/secret.txt'), (error) => error?.code === 'bad_request')
    assert.throws(() => resolveSafePath(root, 'linkfile.txt'), (error) => error?.code === 'bad_request')
    // symlink inside root pointing inside root is allowed
    fs.symlinkSync(path.join(root, 'inside.txt'), path.join(root, 'inside-link.txt'))
    assert.equal(resolveSafePath(root, 'inside-link.txt'), path.join(root, 'inside.txt'))
  } finally {
    env.cleanup()
  }
})

test('artifact registration: path safety, meta redaction, artifact.created event, resolveFile whitelist/roots/symlink checks', async () => {
  const { services, env, cleanup } = await makeWorkbench()
  try {
    services.secretsRegistry.register(SENTINEL)
    const exportDir = path.join(env.dataDir, 'exports', 'wechat', '2026-12-16-demo')
    fs.mkdirSync(exportDir, { recursive: true })
    const htmlPath = path.join(exportDir, 'article.html')
    fs.writeFileSync(htmlPath, `<h1>${SENTINEL}</h1>`)
    const artifact = services.artifacts.register({
      articleId: 'art_1',
      channelId: 'wechat',
      kind: 'wechat_export',
      title: '公众号导出',
      path: 'exports/wechat/2026-12-16-demo/article.html',
      contentHash: 'hash_1',
      meta: { note: `meta ${SENTINEL}`, token: 'secret-token' },
    })
    assert.equal(artifact.kind, 'wechat_export')
    assert.equal(artifact.path, 'exports/wechat/2026-12-16-demo/article.html')
    const meta = typeof artifact.meta === 'string' ? JSON.parse(artifact.meta) : artifact.meta
    assert.equal(JSON.stringify(meta).includes(SENTINEL), false)
    assert.equal(JSON.stringify(meta).includes('secret-token'), false)
    const event = services.db.get('SELECT * FROM events WHERE action = ? AND entity_id = ?', 'artifact.created', artifact.id)
    assert.ok(event)
    assert.equal(event.payload_json.includes(SENTINEL), false)
    const resolved = services.artifacts.resolveFile(artifact.id)
    assert.equal(resolved.path, htmlPath)
    assert.equal(resolved.mime, 'text/html; charset=utf-8')
    assert.ok(resolved.size > 0)

    // suffix whitelist
    fs.writeFileSync(path.join(exportDir, 'run.sh'), '#!/bin/sh\necho hi\n')
    const sh = services.artifacts.register({ kind: 'wechat_export', path: 'exports/wechat/2026-12-16-demo/run.sh' })
    assert.throws(() => services.artifacts.resolveFile(sh.id), (error) => error?.code === 'bad_request')
    // absolute / traversal rejected at register
    assert.throws(() => services.artifacts.register({ kind: 'wechat_export', path: '/etc/passwd' }), (error) => error?.code === 'bad_request')
    assert.throws(() => services.artifacts.register({ kind: 'wechat_export', path: '../outside.html' }), (error) => error?.code === 'bad_request')
    // path inside dataDir but outside artifacts/exports roots rejected on resolve
    services.db.transaction(() => {
      services.db.run('INSERT INTO artifacts (id, kind, title, path, created_at) VALUES (?,?,?,?,?)', 'art_outside', 'backup', 'outside', 'workbench.db', 1)
    })
    assert.throws(() => services.artifacts.resolveFile('art_outside'), (error) => error?.code === 'bad_request')
    // symlink escape inside exports rejected on resolve
    const outsideDir = path.join(env.root, 'outside-art')
    fs.mkdirSync(outsideDir, { recursive: true })
    fs.writeFileSync(path.join(outsideDir, 'secret.html'), 'secret')
    fs.symlinkSync(path.join(outsideDir, 'secret.html'), path.join(exportDir, 'escape.html'))
    const escape = services.artifacts.register({ kind: 'wechat_export', path: 'exports/wechat/2026-12-16-demo/escape.html' })
    assert.throws(() => services.artifacts.resolveFile(escape.id), (error) => error?.code === 'bad_request')
    // missing file / missing artifact
    const missing = services.artifacts.register({ kind: 'wechat_export', path: 'exports/wechat/2026-12-16-demo/missing.html' })
    assert.throws(() => services.artifacts.resolveFile(missing.id), (error) => error?.code === 'not_found')
    assert.throws(() => services.artifacts.resolveFile('missing-artifact'), (error) => error?.code === 'not_found')
  } finally {
    await cleanup()
  }
})

test('export directory resolver matches <exportDir>/<channelId>/<date>-<slug>, rejects traversal/invalid parts/symlink escape, writes redacted meta', async () => {
  const { services, env, cleanup } = await makeWorkbench()
  try {
    services.secretsRegistry.register(SENTINEL)
    const exportDir = env.exportDir
    const dir = services.exports.resolveDir({ channelId: 'wechat', date: '2026-12-16', slug: 'orca-vs-multica' })
    assert.equal(dir, path.join(exportDir, 'wechat', '2026-12-16-orca-vs-multica'))
    assert.equal(services.exports.resolveFile({ channelId: 'wechat', date: '2026-12-16', slug: 'orca-vs-multica', filename: 'images/001-abc.png' }), path.join(dir, 'images', '001-abc.png'))
    for (const bad of [
      { channelId: '../wechat', date: '2026-12-16', slug: 's' },
      { channelId: 'wechat/x', date: '2026-12-16', slug: 's' },
      { channelId: '', date: '2026-12-16', slug: 's' },
      { channelId: 'wechat', date: '2026/12/16', slug: 's' },
      { channelId: 'wechat', date: 'not-a-date', slug: 's' },
      { channelId: 'wechat', date: '2026-02-31', slug: 's' },
      { channelId: 'wechat', date: '2026-12-16', slug: '../escape' },
      { channelId: 'wechat', date: '2026-12-16', slug: 'a/b' },
      { channelId: 'wechat', date: '2026-12-16', slug: '/abs' },
      { channelId: 'wechat', date: '2026-12-16', slug: '' },
    ]) {
      assert.throws(() => services.exports.resolveDir(bad), (error) => error?.code === 'bad_request', JSON.stringify(bad))
    }
    const written = services.exports.ensureDir({ channelId: 'wechat', date: '2026-12-16', slug: 'orca-vs-multica' })
    assert.equal(written, dir)
    assert.equal(fs.statSync(dir).isDirectory(), true)
    const metaPath = services.exports.writeMeta(
      { channelId: 'wechat', date: '2026-12-16', slug: 'orca-vs-multica' },
      { title: '标题', nested: { note: `${SENTINEL} secret=shh` }, token: 'plain-token', channelId: 'wechat' },
    )
    assert.equal(metaPath, path.join(dir, 'meta.json'))
    const metaText = fs.readFileSync(metaPath, 'utf8')
    assert.equal(metaText.includes(SENTINEL), false)
    assert.equal(metaText.includes('plain-token'), false)
    assert.equal(metaText.includes('shh'), false)
    assert.equal(JSON.parse(metaText).nested.note.includes('[REDACTED]'), true)
    const html = services.exports.writeTextFile({ channelId: 'wechat', date: '2026-12-16', slug: 'orca-vs-multica', filename: 'article.html' }, `<p>${SENTINEL}</p>`)
    assert.equal(fs.readFileSync(html, 'utf8').includes(SENTINEL), false)
    assert.throws(() => services.exports.resolveFile({ channelId: 'wechat', date: '2026-12-16', slug: 'orca-vs-multica', filename: '../escape.html' }), (error) => error?.code === 'bad_request')
    assert.throws(() => services.exports.resolveFile({ channelId: 'wechat', date: '2026-12-16', slug: 'orca-vs-multica', filename: 'run.exe' }), (error) => error?.code === 'bad_request')

    // symlink escape under exportDir channel path rejected
    const outsideDir = path.join(env.root, 'outside-export')
    fs.mkdirSync(outsideDir, { recursive: true })
    fs.symlinkSync(outsideDir, path.join(exportDir, 'evilch'))
    assert.throws(() => services.exports.resolveDir({ channelId: 'evilch', date: '2026-12-16', slug: 'demo' }), (error) => error?.code === 'bad_request')
    assert.equal(fs.existsSync(path.join(outsideDir, '2026-12-16-demo')), false)

    // direct exports service with custom root works too
    const directRoot = path.join(env.root, 'direct-exports')
    fs.mkdirSync(directRoot, { recursive: true })
    const direct = createExportsService({ exportDir: directRoot, secretsRegistry: services.secretsRegistry })
    assert.equal(direct.resolveDir({ channelId: 'jianshu', date: '2026-12-17', slug: 'post' }), path.join(directRoot, 'jianshu', '2026-12-17-post'))
  } finally {
    await cleanup()
  }
})
