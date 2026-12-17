import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { wrapClient } from '../../scripts/build-client.mjs'
import { ARTICLE_STATUS, TASK_STATUS, PUBLICATION_STATUS, GATE_LABEL, TIER_LABEL, CHANNEL_LABEL, articleStatusLabel, ideaStatusLabel, taskStatusLabel, channelLabel, jobTypeLabel, jobStatusLabel, credentialSourceLabel, configFieldLabel, statusTone, formatTime, formatBytes, shortHash } from '../../src/client/ui-helpers.js'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..')
const CLIENT = path.join(ROOT, 'src', 'client')
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8')

function listFiles(dir) {
  const out = []
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name)
    if (entry.isDirectory()) out.push(...listFiles(full))
    else if (entry.isFile()) out.push(full)
  }
  return out
}

const clientFiles = listFiles(CLIENT).map((file) => ({ rel: path.relative(ROOT, file).replaceAll('\\', '/'), text: fs.readFileSync(file, 'utf8') }))

test('UI v2 static: zero inline visual styles, raw <button> only in Button/IconButton primitives, raw HTML only WechatCopyPage, no new iframe/websocket/credential surfaces', () => {
  for (const file of clientFiles) {
    assert.equal(file.text.includes('style={{'), false, `${file.rel} must not use style={{`)
    assert.equal(/\bstyle=\{/.test(file.text), false, `${file.rel} must not use inline style prop`)
    assert.equal(/<iframe\b/i.test(file.text), false, `${file.rel} must not use iframe`)
    assert.equal(/WebSocket|EventSource/.test(file.text), false, `${file.rel} must not use WebSocket/SSE`)
    assert.equal(/tabIndex=\{(?!\s*-\d+\s*\})/.test(file.text), false, `${file.rel} must not use positive tabIndex`)
    assert.equal(/role=["']button["']/.test(file.text), false, `${file.rel} must not fake buttons with div role=button`)
  }
  const buttonAllowlist = new Set(['src/client/components/Button.jsx', 'src/client/components/IconButton.jsx'])
  for (const file of clientFiles) {
    if (buttonAllowlist.has(file.rel)) continue
    assert.equal(file.text.includes('<button'), false, `${file.rel} must use Button/IconButton instead of raw <button>`)
  }
  const button = read('src/client/components/Button.jsx')
  assert.match(button, /<button\b/)
  assert.match(button, /type=\{type\}/)
  assert.match(button, /disabled=\{isDisabled\}/)
  assert.match(button, /aria-busy=\{loading \? 'true' : undefined\}/)
  assert.match(button, /loading/)
  const iconButton = read('src/client/components/IconButton.jsx')
  assert.match(iconButton, /aria-label=\{label\}/)
  assert.match(iconButton, /IconButton requires a non-empty accessible label/)
  const rawHtmlUsers = clientFiles.filter((file) => file.text.includes('dangerouslySetInnerHTML'))
  assert.deepEqual(rawHtmlUsers.map((file) => file.rel), ['src/client/components/WechatCopyPage.jsx'])
  assert.equal(read('src/client/components/WechatCopyPage.jsx').includes('<input'), false)
  const noStyle = clientFiles.filter((file) => file.rel.endsWith('.jsx')).map((file) => file.text).join('\n')
  assert.equal(noStyle.includes('content_hash'), false)
})

test('UI v2 CSS/token audit: scoped selectors, real DSH tokens only, no invalid tokens/global reset/theme overrides, hardcoded colors only whitelisted', () => {
  const css = read('src/client/ui.css')
  assert.ok(css.length > 2000)
  for (const forbidden of ['@import', '@namespace', 'prefers-color-scheme', 'body[data-ds-dark-theme]', 'html[data-ds-dark-theme]', '--dsw-alias-bg-primary', '--dsw-alias-border-secondary', '--dsw-alias-label-danger', '--dsw-alias-toast-bg:', '--dsw-alias-bg-base:']) {
    assert.equal(css.includes(forbidden), false, `ui.css must not contain ${forbidden}`)
  }
  assert.equal(/(^|\n)\s*(body|html|:root|button|input|select|textarea|\*)\s*\{/.test(css), false, 'ui.css must be scoped, no global resets')
  const tokens = [...new Set([...css.matchAll(/--dsw-[a-z0-9-]+/g)].map((m) => m[0]))]
  const allowedTokens = new Set([
    '--dsw-alias-bg-base', '--dsw-alias-bg-layer-1', '--dsw-alias-bg-layer-2', '--dsw-alias-bg-layer-3', '--dsw-alias-bg-skeleton', '--dsw-alias-bg-overlay',
    '--dsw-alias-card-fill', '--dsw-alias-label-primary', '--dsw-alias-label-secondary', '--dsw-alias-label-tertiary', '--dsw-alias-label-primary-foreground', '--dsw-alias-link',
    '--dsw-alias-border-l2', '--dsw-alias-border-l3', '--dsw-alias-interactive-bg-hover', '--dsw-alias-interactive-bg-active',
    '--dsw-alias-button-primary-fill', '--dsw-alias-button-primary-hover', '--dsw-alias-state-success-primary', '--dsw-alias-state-warn-primary',
    '--dsw-alias-state-error-primary', '--dsw-alias-state-business-primary', '--dsw-alias-state-business-tertiary', '--dsw-alias-toast-bg', '--dsw-alias-toast-label',
    '--dsw-radius-sm', '--dsw-radius-md', '--dsw-radius-lg', '--dsw-shadow-lv1', '--dsw-shadow-lv2', '--dsw-shadow-lv3',
    '--dsw-font-family', '--dsw-focus-ring-color', '--dsw-focus-ring-width',
  ])
  for (const token of tokens) assert.ok(allowedTokens.has(token), `ui.css uses non-whitelisted/nonexistent token ${token}`)
  const colorLines = css.split('\n').map((line, index) => ({ line, n: index + 1 })).filter(({ line }) => /#[0-9a-fA-F]{3,8}\b|rgba?\(/.test(line))
  for (const { line, n } of colorLines) {
    const ok = /--pcw-accent:\s*#F59E0B/.test(line) || /^\.pcw-copy-(canvas|preview)/.test(line.trim()) || /color:\s*#111111/.test(line) || /background:\s*#ffffff/.test(line)
    assert.equal(ok, true, `hardcoded color outside whitelist at ui.css:${n}: ${line.trim()}`)
  }
  assert.ok(css.includes('.pcw-copy-canvas'))
  assert.ok(css.includes('background: #ffffff'))
  assert.ok(css.includes('--pcw-accent: #F59E0B'))
})

test('UI v2 hooks/components: empty states, skeleton/error/retry/busy/toast/confirm/action dialogs, skip link, heading structure, component mapping', () => {
  const all = clientFiles.map((file) => file.text).join('\n')
  const emptyIds = [
    'dashboard-empty', 'ideas-empty', 'pipeline-empty', 'article-unselected',
    'article-versions-empty', 'article-publications-empty', 'article-tasks-empty', 'article-links-empty', 'article-comments-empty',
    'publish-unselected', 'publish-preflight-empty', 'publish-publications-empty', 'publish-export-empty', 'wechat-copy-unselected',
    'channels-backups-empty', 'channels-empty',
  ]
  for (const id of emptyIds) assert.ok(all.includes(id), `missing data-pcw-empty id ${id}`)
  assert.ok(all.includes('data-pcw-skeleton'))
  assert.ok(all.includes('data-pcw-error-state'))
  assert.ok(all.includes('data-pcw-retry'))
  assert.ok(all.includes('data-pcw-busy'))
  assert.ok(all.includes('data-pcw-gate-dialog-status'))
  assert.ok(all.includes('data-pcw-action-dialog'))
  assert.ok(all.includes('data-pcw-toast'))
  assert.ok(all.includes('data-pcw-success'))
  assert.ok(all.includes('pcw-skip-link'))
  assert.ok(all.includes('data-pcw-skip-link'))
  assert.ok(all.includes('href="#pcw-main-content"'))
  assert.ok(all.includes('id="pcw-main-content"'))
  assert.ok(all.includes('data-pcw-empty-action'))
  assert.ok(all.includes('data-pcw-error-code'))
  assert.ok(all.includes('data-pcw-stale-banner'))
  assert.ok(all.includes('data-pcw-toast-kind'))
  assert.ok(all.includes('data-pcw-toast-close'))
  assert.ok(all.includes('data-pcw-confirm-kind'))
  assert.ok(all.includes('data-pcw-task-status'))
  assert.ok(all.includes('data-pcw-task-update'))
  assert.ok(all.includes('data-pcw-link-delete'))
  assert.ok(all.includes('data-pcw-publication-cancel'))
  assert.ok(all.includes('data-pcw-table-scroll'))
  assert.ok(all.includes('data-pcw-action'))
  assert.equal((all.match(/<h1\b/g) ?? []).length, 1, 'exactly one h1 (panel title)')
  assert.ok(all.includes('<h1 className="pcw-shell-title">内容工作台</h1>'))
  assert.ok(!/<h1\b/.test(clientFiles.filter((f) => f.rel.includes('/pages/')).map((f) => f.text).join('\n')), 'view titles must be h2')
  assert.ok(all.includes('aria-current'))
  const dialogSrc = read('src/client/components/ConfirmDialog.jsx')
  assert.equal((dialogSrc.match(/aria-modal="true"/g) || []).length, 2, 'ActionDialog and ConfirmDialog must each have aria-modal=true')
  assert.ok(!/aria-modal="false"/.test(all), 'no aria-modal=false anywhere')
  assert.equal((dialogSrc.match(/role="dialog"/g) || []).length, 2)
  assert.equal((dialogSrc.match(/aria-labelledby=/g) || []).length, 2)
  assert.equal((dialogSrc.match(/aria-describedby=/g) || []).length, 2)
  assert.ok(all.includes('aria-labelledby'))
  assert.ok(all.includes('role="alert"'))
  assert.ok(all.includes('role="status"'))
  // component mapping: primitives/component files exist and are used
  for (const rel of ['src/client/components/Button.jsx', 'src/client/components/IconButton.jsx', 'src/client/components/PreflightList.jsx', 'src/client/components/ConfirmDialog.jsx', 'src/client/components/JobLog.jsx', 'src/client/components/ChannelSettings.jsx', 'src/client/components/WechatCopyPage.jsx', 'src/client/components/AiAssistEntry.jsx', 'src/client/ui.css', 'src/client/ui-helpers.js']) {
    assert.ok(fs.existsSync(path.join(ROOT, rel)), `missing ${rel}`)
  }
  for (const exportName of ['export function Button', 'export function IconButton']) {
    const file = exportName.includes('IconButton') ? read('src/client/components/IconButton.jsx') : read('src/client/components/Button.jsx')
    assert.ok(file.includes('export function ' + exportName.split(' ').pop()))
  }
  const ui = read('src/client/ui.jsx')
  for (const symbol of ['export function Card', 'export function Badge', 'export function Toast', 'export function InlineNotice', 'export function Skeleton', 'export function EmptyState', 'export function ErrorBanner', 'export function CodeBlock', 'export function LogViewer', 'export function DescriptionList', 'export function Table', 'export const Section', 'export const Tag', 'export const FormField', 'export const Input', 'export const ErrorState']) {
    assert.ok(ui.includes(symbol), `ui.jsx missing primitive ${symbol}`)
  }
  const pages = clientFiles.filter((f) => f.rel.includes('/pages/'))
  assert.equal(pages.length, 6, 'six view pages')
  const tableUsers = clientFiles.filter((f) => f.text.includes('<Table')).map((f) => f.rel)
  assert.deepEqual(tableUsers, ['src/client/pages/Ideas.jsx'])
  const descUsers = clientFiles.filter((f) => f.text.includes('<DescriptionList')).map((f) => f.rel)
  assert.ok(descUsers.includes('src/client/pages/ArticleDetail.jsx'))
  const codeBlockUsers = clientFiles.filter((f) => f.text.includes('CodeBlock') || f.text.includes('LogViewer')).map((f) => f.rel)
  assert.ok(codeBlockUsers.length > 0, 'CodeBlock/LogViewer must be used')
})

test('UI v2 helpers: Chinese labels/tone/format/lossless presentation and no snake_case enum display', () => {
  assert.equal(articleStatusLabel('needs_revision'), '需修订')
  assert.deepEqual(Object.values(TASK_STATUS), ['待办', '进行中', '阻塞', '评审', '完成'])
  assert.equal(taskStatusLabel('doing'), '进行中')
  assert.equal(taskStatusLabel('blocked'), '阻塞')
  assert.equal(articleStatusLabel('published'), '已发布')
  assert.equal(PUBLICATION_STATUS.manual_done, '手工完成')
  assert.equal(GATE_LABEL.site, '站点')
  assert.equal(TIER_LABEL.export, '导出')
  assert.equal(channelLabel('site-vitepress'), '站点 VitePress')
  assert.equal(channelLabel('wechat'), '微信公众号')
  assert.equal(channelLabel('jianshu'), '简书')
  assert.equal(channelLabel('generic'), '通用渠道')
  assert.equal(ideaStatusLabel('idea'), '想法')
  assert.equal(ideaStatusLabel('writing'), '写作中')
  assert.equal(ideaStatusLabel('drafting'), '未知状态')
  assert.equal(channelLabel('unknown-channel'), '未知渠道')
  assert.equal(jobTypeLabel('mystery.job'), '后台任务')
  assert.equal(jobStatusLabel('mystery'), '未知状态')
  assert.equal(credentialSourceLabel('dsh'), 'DSH 凭证服务')
  assert.equal(credentialSourceLabel('file'), '本地凭证文件')
  assert.equal(credentialSourceLabel('legacy-file'), '本地凭证文件')
  assert.equal(configFieldLabel('preset'), '预设')
  assert.equal(configFieldLabel('otherKey'), '其他配置')
  assert.equal(statusTone('needs_revision'), 'danger')
  assert.equal(statusTone('published'), 'success')
  assert.equal(statusTone('pending'), 'warn')
  assert.match(formatTime('2026-12-17T05:00:00.000Z'), /2026/)
  assert.equal(formatBytes(1024), '1.0 KB')
  assert.equal(shortHash('a'.repeat(20), 8), 'aaaaaaaa…')
})

test('UI v2 CSS build/meta injection: wrapClient backward compatible without CSS and emits DSH meta stylesheets when cssText supplied; dist contains CSS meta', () => {
  const plain = wrapClient({ bundleCode: 'module.exports={}', packageName: 'dsh-personal-content-workbench' })
  assert.equal(plain.includes('stylesheets'), false)
  assert.ok(plain.includes('id: pcwModuleId()'))
  const withCss = wrapClient({ bundleCode: 'module.exports={}', packageName: 'dsh-personal-content-workbench', cssText: '.pcw-root{color:var(--dsw-alias-label-primary)}' })
  assert.ok(withCss.includes('stylesheets'))
  assert.ok(withCss.includes("'src/client/ui.css'"))
  assert.ok(withCss.includes('.pcw-root{color:var(--dsw-alias-label-primary)}'))
  assert.ok(withCss.includes('id: pcwModuleId()'))
  const dist = read('dist/client.js')
  assert.ok(dist.includes('stylesheets'))
  assert.ok(dist.includes('meta: function'))
  assert.ok(dist.includes('src/client/ui.css'))
  assert.ok(dist.includes('--dsw-alias-bg-base'))
})
