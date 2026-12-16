import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..')
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8')

test('T13 packaging/docs contract: package exports/dsh/engines/deps whitelist, dist/icon/cordis/README/acceptance matrix present, AC-1..AC-12 mapped, no forbidden surfaces', () => {
  const pkg = JSON.parse(read('package.json'))
  assert.equal(pkg.name, 'dsh-personal-content-workbench')
  assert.equal(pkg.type, 'module')
  assert.equal(pkg.main, 'src/host/index.js')
  assert.equal(pkg.exports['.'], './src/host/index.js')
  assert.equal(pkg.exports['./client'], './dist/client.js')
  assert.equal(pkg.exports['./icon'], './icon.svg')
  assert.equal(pkg.exports['./cordis.patch.yml'], './cordis.patch.yml')
  assert.equal(pkg.dsh?.bundle?.patch, './cordis.patch.yml')
  assert.ok(Array.isArray(pkg.dsh?.client?.inject) && pkg.dsh.client.inject.length >= 3)
  assert.deepEqual(Object.keys(pkg.dependencies ?? {}).sort(), ['@resvg/resvg-js', 'markdown-it', 'sharp'])
  assert.equal(pkg.engines?.node, '>=24')
  assert.match(pkg.scripts?.['test:e2e'] ?? '', /t13-e2e/)
  assert.match(pkg.scripts?.['smoke:ui'] ?? '', /smoke-ui/)
  for (const rel of ['dist/client.js', 'icon.svg', 'cordis.patch.yml', 'README.md', 'docs/acceptance-matrix.md', 'LICENSE']) assert.ok(fs.existsSync(path.join(ROOT, rel)), `missing ${rel}`)
  assert.ok(fs.statSync(path.join(ROOT, 'dist/client.js')).size > 10000)
  const readme = read('README.md')
  for (const heading of ['安装', '本地开发', '测试', '配置', '数据目录', '备份', '安全', '已知限制', 'runbook', '真实 deploy', '真实语雀', 'smoke:ui']) assert.match(readme, new RegExp(heading, 'i'), `README missing section ${heading}`)
  const matrix = read('docs/acceptance-matrix.md')
  for (let i = 1; i <= 12; i += 1) assert.match(matrix, new RegExp(`^\\|\\s*AC-${i}\\s*\\|`, 'm'), `acceptance matrix missing table row AC-${i}`)
  const ac6Row = matrix.split('\n').find((line) => /^\|\s*AC-6\s*\|/.test(line)) ?? ''
  assert.match(ac6Row, /后置/, 'AC-6 row must state 后置')
  const forbidden = [/access_token/, /appSecret/, /mp\.weixin/, /api\.weixin/, /\.docx\b/]
  for (const rel of ['src/host/channels/wechat/adapter.js', 'src/host/channels/manual-export/adapter.js', 'src/client/components/WechatCopyPage.jsx']) {
    const src = read(rel)
    for (const re of forbidden) assert.equal(re.test(src), false, `${rel} matches forbidden ${re}`)
  }
})
