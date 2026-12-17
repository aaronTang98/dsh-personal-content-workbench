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
  assert.equal(pkg.exports['./locale/*.json'], './locale/*.json')
  assert.equal(pkg.icon, './icon.svg')
  assert.equal(pkg.exports['./cordis.patch.yml'], './cordis.patch.yml')
  assert.equal(pkg.dsh?.bundle?.patch, './cordis.patch.yml')
  assert.ok(Array.isArray(pkg.dsh?.client?.inject) && pkg.dsh.client.inject.length >= 3)
  assert.deepEqual(Object.keys(pkg.dependencies ?? {}).sort(), ['@resvg/resvg-js', 'markdown-it', 'sharp'])
  assert.equal(pkg.engines?.node, '>=24')
  assert.equal(pkg.engines?.dsh, '>=0.3.0-rc.3 <0.4.0-0')
  assert.match(pkg.scripts?.['test:e2e'] ?? '', /t13-e2e/)
  assert.match(pkg.scripts?.['smoke:ui'] ?? '', /smoke-ui/)
  for (const rel of ['dist/client.js', 'icon.svg', 'cordis.patch.yml', 'README.md', 'docs/acceptance-matrix.md', 'LICENSE', 'locale/zh.json', 'locale/en.json', 'detail/DETAIL.zh.md', 'detail/DETAIL.md', 'scripts/probe-meta.mjs']) assert.ok(fs.existsSync(path.join(ROOT, rel)), `missing ${rel}`)
  const requiredFiles = ['package.json', 'src/**', 'dist/client.js', 'locale/zh.json', 'locale/en.json', 'detail/DETAIL.zh.md', 'detail/DETAIL.md', 'icon.svg', 'cordis.patch.yml', 'README.md', 'LICENSE', 'scripts/snapshot-export.mjs', 'scripts/snapshot-restore.mjs']
  assert.deepEqual(pkg.files, requiredFiles, 'files must match the exact UI v2 whitelist')
  const detailAllowed = {
  zh: (text) => text.split('草稿已推（后置）').join('').split('草稿推送（后置）').join('').split('仅导出（草稿推送后置）').join('').split('含已取消的待确认请求').join('').split('状态筛选条').join(''),
  en: (text) => text.split('Draft pushed (deferred)').join('').split('Draft push (deferred)').join('').split('Export only (draft push deferred)').join('').split('including cancelled pending requests').join('').split('preflight warnings').join('').split('Blockers, Warnings, and Info').join('').split('status filter').join(''),
}
for (const lang of ['zh', 'en']) {
    const locale = JSON.parse(read(`locale/${lang}.json`))
    assert.ok(locale.meta && typeof locale.meta.title === 'string' && locale.meta.title.trim().length > 0)
    assert.ok(typeof locale.meta.description === 'string' && locale.meta.description.trim().length > 0)
    assert.match(locale.meta.detail, /^detail\/DETAIL(\.zh)?\.md$/)
    assert.ok(fs.existsSync(path.join(ROOT, locale.meta.detail)))
    assert.ok(requiredFiles.includes(locale.meta.detail))
    const detail = read(locale.meta.detail)
    for (const heading of ['开始前', '界面导览', '典型工作流', '状态与提示', '安全与确认', '已知限制', '常见问题']) {
      if (lang === 'zh') assert.ok(detail.includes(heading), `${locale.meta.detail} missing section ${heading}`)
    }
    for (const heading of ['Before You Start', 'Interface Tour', 'Typical Workflows', 'Statuses and Notices', 'Safety and Confirmation', 'Known Limitations', 'FAQ']) {
      if (lang === 'en') assert.ok(detail.includes(heading), `${locale.meta.detail} missing section ${heading}`)
    }
    const scanned = detailAllowed[lang](detail.replace(/npm run snapshot:(export|restore)/g, ''))
    const duplicatePhrase = 'This page has no write actions.'
    if (lang === 'en') assert.equal(detail.split(duplicatePhrase).length - 1, 1, 'detail/en duplicate sentence detected')
    assert.equal((detail.match(/This page has no write actions\. This page has no write actions\./g) || []).length, 0, 'duplicate sentence')
    if (lang === 'en') assert.ok(scanned.includes('This page has no write actions.'), 'required sentence missing')
    for (const forbidden of [/dsh-personal-content-workbench/, /\/content-api/, /\/ideas\/import/, /npm (run )?test/, /npm run test:/, /build:client/, /probe:dsh/, /smoke:ui/, /check:independence/, /test:secret-scan/, /scripts\//, /\bAC-\d/, /\bT\d+\b/, /\bPRD\b/, /\bOBS-\d/, /\bBUG-\d/, /docs\/t\d+-report/, /memory\//, /无浏览器自动化/, /browser automation/i, /\bsmoke\b/i, /\bE2E\b/, /outcome_unknown/, /\bstale\b/i, /PCW_ALLOW_PROD_DATA/, /接口/, /\/Users\//, /\/tmp\/pcw-/, /支持搜索与按状态筛选/, /search and filter/i, /expand a row/, /\bwarnings\b/i, /已取消/, /\bCancelled\b/i, /后置/, /\bdeferred\b/i, /本轮/, /API 能力后置/, /API capability are deferred/]) {
      assert.equal(forbidden.test(scanned), false, `${locale.meta.detail} contains developer-only content: ${forbidden}`)
    }
  }
  const icon = read('icon.svg')
  assert.ok(fs.statSync(path.join(ROOT, 'icon.svg')).size <= 256 * 1024)
  assert.match(icon, /viewBox=/)
  assert.equal(/<script|<style|href=["']https?:/i.test(icon), false)
  assert.ok(JSON.parse(read('locale/en.json')).meta.detail === 'detail/DETAIL.md')
  assert.ok(JSON.parse(read('locale/zh.json')).meta.detail === 'detail/DETAIL.zh.md')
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
