import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
const WECHAT_DIR = path.join(ROOT, 'src', 'host', 'wechat')
const ADAPTER_FILE = path.join(ROOT, 'src', 'host', 'channels', 'wechat', 'adapter.js')
const COPY_COMPONENT = path.join(ROOT, 'src', 'client', 'components', 'WechatCopyPage.jsx')
const FIXTURE_IMAGES = path.join(ROOT, 'test', 'fixtures', 'wechat', 'images')

test('T9 contract: files/1 theme/1 cover template/fixtures; no WeChat API/credentials/network/timers/external export/docx', () => {
  for (const rel of ['assets.js', 'cover.js', 'export.js', 'templates/cover/default.svg']) {
    assert.equal(fs.existsSync(path.join(WECHAT_DIR, rel)), true, `missing ${rel}`)
  }
  const templateFiles = fs.readdirSync(path.join(WECHAT_DIR, 'templates', 'cover'))
  assert.deepEqual(templateFiles, ['default.svg'], 'exactly 1 cover template')
  const themeFiles = fs.readdirSync(path.join(WECHAT_DIR, 'themes')).filter((n) => n.endsWith('.json'))
  assert.deepEqual(themeFiles, ['default.json'], 'exactly 1 theme')
  assert.ok(fs.existsSync(path.join(FIXTURE_IMAGES, 'small.png')))
  assert.ok(fs.statSync(path.join(FIXTURE_IMAGES, 'small.png')).size <= 1024 * 1024)
  assert.ok(fs.statSync(path.join(FIXTURE_IMAGES, 'large.png')).size > 1024 * 1024)
  const urlFixture = fs.readFileSync(path.join(ROOT, 'test', 'fixtures', 'wechat', 'article-assets.md'), 'utf8')
  for (const needle of ['cdn.nlark.com', 'cdn.jsdelivr.net', '/images/', 'image_store/']) assert.equal(urlFixture.includes(needle), true, needle)
  const files = [
    ...['assets.js', 'cover.js', 'export.js'].map((name) => path.join(WECHAT_DIR, name)),
    ADAPTER_FILE,
    COPY_COMPONENT,
  ]
  const forbidden = /access_token|uploadimg|add_material|draft\/add|freepublish|api\.weixin\.qq\.com|appSecret|wechat-studio|dsh-wechat-studio|dsh-studio|yuque-mcp|@deepseek-ai|child_process|spawn\s*\(|execFile|\.docx\b|setInterval\(|(?<![\w.])setTimeout\(|ctx\.schedule|wechat\.export\.mjs|wechat_export\.mjs/i
  for (const file of files) {
    const text = fs.readFileSync(file, 'utf8')
    const match = forbidden.exec(text)
    assert.equal(match, null, `${path.relative(ROOT, file)} contains forbidden pattern ${match?.[0]}`)
  }
  const adapterText = fs.readFileSync(ADAPTER_FILE, 'utf8')
  assert.match(adapterText, /canDraft:\s*false/)
  assert.match(adapterText, /secretKeys:\s*\[\]/)
  assert.match(adapterText, /publish\(\)[\s\S]*capability_unavailable/)
  const copyText = fs.readFileSync(COPY_COMPONENT, 'utf8')
  assert.equal(/<iframe/i.test(copyText), false, 'copy page must not use iframe')
  assert.equal(/\b(?:appSecret|access_token|wechatToken|X-Auth-Token)\b/.test(copyText), false)
  assert.equal(/<input\b/i.test(copyText), false)
  assert.equal(copyText.includes('复制富文本'), true)
  assert.equal(copyText.includes('复制 Markdown'), true)
})
