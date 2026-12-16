import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { wrapClient, assertDynamicModuleId } from '../../scripts/build-client.mjs'
import { scanClientSources } from '../helpers/client-static-scan.mjs'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')

function listClientFiles(dir) {
  const out = []
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name)
    if (entry.isDirectory()) out.push(...listClientFiles(full))
    else if (entry.isFile()) out.push(full)
  }
  return out
}

test('T6 static checks: no credential/secret inputs, no wechat credential entry/draft-push button, no snake_case field dependency', () => {
  const files = listClientFiles(path.join(ROOT, 'src', 'client')).map((file) => ({ path: path.relative(ROOT, file), text: fs.readFileSync(file, 'utf8') }))
  assert.ok(files.length >= 12, 'T6 client files present')
  const scan = scanClientSources(files)
  assert.deepEqual(scan.violations, [], JSON.stringify(scan.violations))
  assert.equal(files.some((file) => file.path.endsWith('api.js')), true)
  assert.equal(files.filter((file) => file.path.includes('/pages/')).length, 6, 'six view pages')
  for (const component of ['PreflightList.jsx', 'ConfirmDialog.jsx', 'JobLog.jsx', 'ChannelSettings.jsx']) {
    assert.equal(files.some((file) => file.path.endsWith(`components/${component}`)), true, `missing ${component}`)
  }
  // Negative control built-in: the static scanner must catch an injected wechat credential input.
  const injected = scanClientSources([{ path: 'Injected.jsx', text: 'export function X(){ return <input name="wechat.appSecret" type="password" /> }' }])
  assert.equal(injected.ok, false)
  assert.ok(injected.violations.some((item) => item.id === 'wechat-credential-input' || item.id === 'password-input' || item.id === 'secret-literal-field'))
  const snakeInjected = scanClientSources([{ path: 'Bad.jsx', text: 'const x = article.content_hash' }])
  assert.equal(snakeInjected.ok, false)
  const publishRun = files.find((file) => file.path.endsWith('pages/PublishRun.jsx')).text
  assert.ok(publishRun.includes('cancelPublication(publication.id)'), 'cancel must pass explicit publication id')
  assert.ok(publishRun.includes('gateAChallengeAvailable') && publishRun.includes('gateBChallengeAvailable'), 'PublishRun consumes decorated availability')
  const dashboard = files.find((file) => file.path.endsWith('pages/Dashboard.jsx')).text
  assert.ok(dashboard.includes('onOpenPublish?.(job.articleId, job.publicationId)'), 'Dashboard must pass articleId + publicationId')
})

test('T6 build: dist/client.js is dynamically wrapped, contains all 6 views/confirm/wechat export note, and hardcoded-id build variant is rejected', () => {
  const distPath = path.join(ROOT, 'dist', 'client.js')
  assert.equal(fs.existsSync(distPath), true, 'dist/client.js must exist')
  const dist = fs.readFileSync(distPath, 'utf8')
  assert.equal(assertDynamicModuleId(dist), true)
  assert.equal(dist.includes('window.__DSH_BOOT__'), true)
  assert.equal(dist.includes('window.__ModuleLoader__.load('), true)
  for (const required of ['总览', '选题池', '文章流水线', '文章详情', '发布执行', '渠道与设置', '仅导出（草稿推送后置）', 'gate-a-challenge', 'gate-b-challenge', 'if-none-match', 'confirm_invalid', '/content-api']) {
    assert.equal(dist.includes(required), true, `dist/client.js missing ${required}`)
  }
  for (const forbidden of ['content_hash', 'current_version_id', 'gate_a_confirm_by', 'appSecret', 'wechat.appSecret', 'access_token']) {
    assert.equal(dist.includes(forbidden), false, `dist/client.js must not contain ${forbidden}`)
  }
  const hardcoded = wrapClient({ bundleCode: 'module.exports={}', packageName: 'dsh-personal-content-workbench', hardcodedId: 'dsh-personal-content-workbench' })
  assert.throws(() => assertDynamicModuleId(hardcoded), /registration id is not resolved dynamically|dynamic/i)
})
