import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import { createRequire } from 'node:module'
import os from 'node:os'
import path from 'node:path'
import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..')
const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'))

test('UI v2 pack: exact files whitelist contains required runtime/metadata/docs and excludes tests/dev scripts/internal docs/secrets; tarball unpacks and resolves exports/locale/detail/icon', () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'pcw-ui2-pack-'))
  try {
    const cache = path.join(tmp, 'npm-cache')
    const dest = path.join(tmp, 'out')
    fs.mkdirSync(dest, { recursive: true })
    const res = spawnSync('npm', ['pack', '--json', '--pack-destination', dest, '--cache', cache], { cwd: ROOT, encoding: 'utf8', timeout: 60000 })
    assert.equal(res.status, 0, `npm pack failed: ${res.stderr}`)
    const info = JSON.parse(res.stdout.trim())
    const packed = info[0]
    const files = packed.files.map((item) => item.path)
    const required = ['package.json', 'dist/client.js', 'locale/zh.json', 'locale/en.json', 'detail/DETAIL.zh.md', 'detail/DETAIL.md', 'icon.svg', 'cordis.patch.yml', 'README.md', 'LICENSE', 'src/host/index.js', 'src/client/ui.css', 'src/client/ui.jsx', 'src/client/components/Button.jsx', 'src/client/components/IconButton.jsx', 'scripts/snapshot-export.mjs', 'scripts/snapshot-restore.mjs']
    for (const rel of required) assert.ok(files.includes(rel), `pack missing ${rel}`)
    for (const file of files) {
      assert.equal(/^test\//.test(file), false, `pack must not include test file ${file}`)
      assert.equal(/^docs\//.test(file), false, `pack must not include internal docs ${file}`)
      assert.equal(/^scripts\/(build-client|probe-dsh|probe-meta|smoke-ui|run-tests|check-|secret-scan)/.test(file), false, `pack must not include dev script ${file}`)
      assert.equal(/^node_modules\//.test(file) || /node_modules/.test(file), false, `pack must not include node_modules ${file}`)
      assert.equal(/(^|\/)\.env|(^|\/)secrets|\.log$|\.db$|\.DS_Store$|(^|\/)tmp\//.test(file), false, `pack must not include sensitive/temp file ${file}`)
    }
    assert.deepEqual(Object.keys(pkg.dependencies ?? {}).sort(), ['@resvg/resvg-js', 'markdown-it', 'sharp'])
    assert.equal(pkg.files.includes('test/**'), false)
    const tarball = path.join(dest, packed.filename)
    const extract = path.join(tmp, 'unpacked')
    fs.mkdirSync(extract, { recursive: true })
    const tar = spawnSync('tar', ['-xzf', tarball, '-C', extract], { encoding: 'utf8' })
    assert.equal(tar.status, 0, tar.stderr)
    const root = path.join(extract, 'package')
    const packedPkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'))
    for (const rel of ['.', './client', './icon', './cordis.patch.yml', './locale/*.json', './package.json']) assert.ok(typeof packedPkg.exports[rel] === 'string', `missing export ${rel}`)
    const packRequire = createRequire(path.join(root, 'package.json'))
    for (const id of ['dsh-personal-content-workbench/locale/zh.json', 'dsh-personal-content-workbench/locale/en.json', 'dsh-personal-content-workbench/icon', 'dsh-personal-content-workbench/client', 'dsh-personal-content-workbench/cordis.patch.yml']) {
      const resolved = packRequire.resolve(id)
      assert.ok(fs.existsSync(resolved), `unpacked Node exports resolve failed: ${id}`)
    }
    const zh = JSON.parse(fs.readFileSync(path.join(root, 'locale/zh.json'), 'utf8'))
    const en = JSON.parse(fs.readFileSync(path.join(root, 'locale/en.json'), 'utf8'))
    assert.ok(fs.existsSync(path.join(root, zh.meta.detail)))
    assert.ok(fs.existsSync(path.join(root, en.meta.detail)))
    assert.ok(fs.existsSync(path.join(root, packedPkg.icon)))
    const dist = fs.readFileSync(path.join(root, 'dist/client.js'), 'utf8')
    assert.ok(dist.includes('stylesheets') && dist.includes('src/client/ui.css'))
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true })
  }
})
