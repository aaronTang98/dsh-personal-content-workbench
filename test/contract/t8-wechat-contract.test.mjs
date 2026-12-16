import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
const WECHAT_DIR = path.join(ROOT, 'src', 'host', 'wechat')
const FIXTURES = path.join(ROOT, 'test', 'fixtures', 'wechat')

function listFiles(dir) {
  const out = []
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name)
    if (entry.isDirectory()) out.push(...listFiles(full))
    else out.push(full)
  }
  return out
}

test('T8 contract: required pure modules/fixtures exist, single 1 theme, no WeChat API/credentials/network/other-plugin deps', () => {
  for (const rel of ['design-tokens.js', 'renderer.js', 'gate.js', 'preflight.js', 'themes/default.json']) {
    assert.equal(fs.existsSync(path.join(WECHAT_DIR, rel)), true, `missing ${rel}`)
  }
  const themeFiles = fs.readdirSync(path.join(WECHAT_DIR, 'themes')).filter((name) => name.endsWith('.json'))
  assert.deepEqual(themeFiles, ['default.json'])
  const rawTheme = JSON.parse(fs.readFileSync(path.join(WECHAT_DIR, 'themes', 'default.json'), 'utf8'))
  assert.equal(rawTheme.schema_version, 1)
  assert.equal(rawTheme.themeId, 'default')
  assert.ok(rawTheme.fontSize.body >= 15)
  const fixtureFiles = fs.readdirSync(FIXTURES)
  for (const required of ['article-positive.md', 'article-positive.html', 'bad-div.html', 'bad-style-tag.html', 'bad-style-attr.html', 'bad-script.html', 'bad-event-attr.html', 'bad-iframe.html', 'bad-form.html', 'bad-external-stylesheet.html', 'bad-fixed-dimension.html', 'bad-root-centered.html', 'bad-residual-fence.html', 'bad-empty.html', 'bad-internal.html', 'bad-counts.html', 'bad-duplicate-style.html', 'bad-style-injection.html']) {
    assert.ok(fixtureFiles.includes(required), `missing fixture ${required}`)
  }
  const sourceFiles = [...listFiles(WECHAT_DIR).filter((file) => file.endsWith('.js')), path.join(ROOT, 'scripts', 'check-wechat-html.mjs')]
  const forbidden = /access_token|uploadimg|add_material|draft\/add|freepublish|api\.weixin\.qq\.com|appSecret|wechat-studio|dsh-wechat-studio|dsh-studio|yuque-mcp|@deepseek-ai|setInterval\(|(?<![\w.])setTimeout\(|ctx\.schedule|\.docx\b|fetch\s*\(|https\.request|http\.request|child_process|spawn\s*\(/i
  for (const file of sourceFiles) {
    const text = fs.readFileSync(file, 'utf8')
    const match = forbidden.exec(text)
    assert.equal(match, null, `${path.relative(ROOT, file)} contains forbidden pattern ${match?.[0]}`)
  }
  const cliText = fs.readFileSync(path.join(ROOT, 'scripts', 'check-wechat-html.mjs'), 'utf8')
  assert.equal(/from\s+['"]node:(?!fs|url)/.test(cliText), false, 'CLI should only need node:fs/node:url')
  for (const plugin of ['dsh-studio', 'wechat-studio', 'yuque-mcp']) assert.equal(cliText.includes(plugin), false)
})

test('T8 contract: check-wechat-html CLI standalone exit codes and preflight gate schema/short-title contract', async () => {
  const cli = path.join(ROOT, 'scripts', 'check-wechat-html.mjs')
  const run = (args) => spawnSync(process.execPath, [cli, ...args], { encoding: 'utf8' })
  const pass = run([path.join(FIXTURES, 'article-positive.html')])
  assert.equal(pass.status, 0, pass.stderr)
  const fail = run([path.join(FIXTURES, 'bad-style-tag.html')])
  assert.equal(fail.status, 1)
  assert.deepEqual(JSON.parse(fail.stdout).violations.map((v) => v.id), ['forbidden_tag_style'])
  const usage = run([])
  assert.equal(usage.status, 2)
  const { preflightWechat, WECHAT_CHECK_IDS } = await import('../../src/host/wechat/preflight.js')
  assert.ok(WECHAT_CHECK_IDS.length >= 17)
  const r = preflightWechat({ title: 'x'.repeat(53), markdown: '# t\n\nbody', author: 'a'.repeat(17), digest: 'd'.repeat(121), cover: { ok: true } })
  const title = r.checks.find((c) => c.id === 'wechat.title.length')
  assert.equal(title.severity, 'block')
  assert.deepEqual(title.blocks, ['draft_push'])
  assert.deepEqual(Object.keys(r.gateStatus), ['export', 'manual', 'draft_push'])
  assert.equal(r.gateStatus.export, true)
  assert.equal(r.gateStatus.manual, true)
  assert.equal(r.gateStatus.draft_push, false)
  assert.equal(title.detail.limit, 32)
  assert.equal(title.detail.currentLength, 53)
  assert.equal(title.detail.suggestedShortTitle, 'x'.repeat(32))
})
