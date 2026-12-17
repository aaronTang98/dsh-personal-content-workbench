// Validate committed UI v2 evidence: exactly 98 screenshots, manifest mapping/dimensions/sha/bytes, reports, no secret/PII leaks.
import fs from 'node:fs'
import path from 'node:path'
import crypto from 'node:crypto'
import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const dir = process.env.PCW_SMOKE_EVIDENCE_DIR || path.join(ROOT, 'docs', 'ui-v2')
const shots = path.join(dir, 'screenshots')
const expectedViews = ['dashboard', 'ideas', 'pipeline', 'article', 'publish', 'channels', 'wechat-copy']
const themes = ['light', 'dark']
const expected = []
for (const id of expectedViews) for (const vp of ['wide', 'narrow360', 'narrow480']) for (const theme of themes) expected.push(`view-${id}-${vp}-${theme}.png`)
for (const theme of themes) {
  expected.push(`state-loading-dashboard-wide-${theme}.png`, `state-loading-article-wide-${theme}.png`)
  for (const name of ['dashboard', 'ideas', 'pipeline', 'article-unselected', 'publish-unselected', 'channels-no-backups', 'wechat-copy-unselected']) expected.push(`state-empty-${name}-wide-${theme}.png`)
  expected.push(`state-error-dashboard-wide-${theme}.png`, `state-stale-dashboard-wide-${theme}.png`, `state-error-publish-action-wide-${theme}.png`)
  expected.push(`confirm-gate-a-wide-${theme}.png`, `confirm-gate-b-wide-${theme}.png`, `confirm-cancel-publication-wide-${theme}.png`, `confirm-delete-link-wide-${theme}.png`, `confirm-gate-b-narrow360-${theme}.png`)
  expected.push(`toast-success-wide-${theme}.png`, `toast-copy-wechat-wide-${theme}.png`)
  expected.push(`state-long-content-article-wide-${theme}.png`, `state-long-content-publish-wide-${theme}.png`)
  for (const lang of ['zh', 'en']) expected.push(`meta-plugin-page-${lang}-wide-${theme}.png`, `meta-detail-${lang}-wide-${theme}.png`)
  for (const size of [24, 32, 48]) expected.push(`meta-icon-${size}-${theme}.png`)
}
const problems = []
if (expected.length !== 98) problems.push(`internal: expected list ${expected.length} != 98`)
const allEntries = fs.existsSync(shots) ? fs.readdirSync(shots) : []
const nonPng = allEntries.filter((n) => !n.endsWith('.png'))
for (const n of nonPng) problems.push(`screenshots directory must contain only 98 PNGs (found ${n})`)
const files = allEntries.filter((n) => n.endsWith('.png'))
if (files.length !== 98) problems.push(`expected 98 PNGs, found ${files.length}`)
for (const name of expected) if (!files.includes(name)) problems.push(`missing screenshot ${name}`)
for (const name of files) if (!expected.includes(name)) problems.push(`unexpected screenshot ${name}`)
const manifestPath = path.join(dir, 'manifest.json')
let manifest = null
try { manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8')) } catch (error) { problems.push(`manifest unreadable: ${error.message}`) }
if (manifest) {
  for (const top of ['generatedAt', 'commit', 'baseline', 'fixture', 'items']) if (!(top in manifest)) problems.push(`manifest missing top-level ${top}`)
  if (!/^[0-9a-f]{40}$/.test(String(manifest.commit || ''))) problems.push('manifest commit must be 40-hex')
  else { const anc = spawnSync('git', ['merge-base', '--is-ancestor', manifest.commit, 'HEAD'], { cwd: path.resolve(dir, '../..') }); if (anc.status !== 0) problems.push(`manifest commit ${manifest.commit} is not an ancestor of HEAD`) }
  if (!fs.existsSync(path.join(dir, 'determinism-probe.json'))) problems.push('missing determinism-probe.json')
  if (!Array.isArray(manifest.items) || manifest.items.length !== 98) problems.push(`manifest items != 98 (${manifest.items?.length})`)
  const seen = new Set()
  const sortedFiles = (manifest.items ?? []).map((i) => i.file)
  if (JSON.stringify(sortedFiles) !== JSON.stringify([...sortedFiles].sort())) problems.push('manifest items must be sorted by file')
  for (const item of manifest.items ?? []) {
    if (seen.has(item.file)) problems.push(`duplicate manifest file ${item.file}`)
    seen.add(item.file)
    const full = path.join(shots, item.file)
    if (!fs.existsSync(full)) { problems.push(`manifest file missing ${item.file}`); continue }
    const buf = fs.readFileSync(full)
    const w = buf.readUInt32BE(16); const h = buf.readUInt32BE(20)
    if (buf.length !== item.bytes || (!item.file.startsWith('meta-icon-') && buf.length <= 1000) || (item.file.startsWith('meta-icon-') && buf.length <= 200)) problems.push(`size check failed ${item.file}`)
    if (crypto.createHash('sha256').update(buf).digest('hex') !== item.sha256) problems.push(`sha mismatch ${item.file}`)
    if (!item.view || !item.state || !item.theme || !item.viewportName || !item.smokeStep || !Array.isArray(item.assertions) || item.assertions.length === 0) problems.push(`manifest metadata incomplete ${item.file}`)
    if (!['light', 'dark'].includes(item.theme)) problems.push(`bad theme ${item.file}`)
    if (!item.viewport || item.viewport.width !== w || item.viewport.height !== h || item.width !== w || item.height !== h) problems.push(`viewport object/size mismatch ${item.file}`)
    if (!['wide', 'narrow360', 'narrow480'].includes(item.viewportName)) problems.push(`bad viewportName ${item.file}`)
    if (item.file.startsWith('meta-icon-')) { if (!(w >= 16 && h >= 16)) problems.push(`icon size too small ${item.file} ${w}x${h}`) }
    else if (item.viewportName === 'narrow360' && (w !== 360 || h !== 800)) problems.push(`dimension mismatch ${item.file} ${w}x${h}`)
    else if (item.viewportName === 'narrow480' && (w !== 480 || h !== 900)) problems.push(`dimension mismatch ${item.file} ${w}x${h}`)
    else if (item.viewportName === 'wide' && (w !== 1440 || h !== 1000)) problems.push(`dimension mismatch ${item.file} ${w}x${h}`)
  }
}
for (const report of ['contrast.json', 'dom-aria.json', 'keyboard.json', 'overflow.json', 'pack-list.json', 'metadata-probe.json', 'dsh-lossless-probe.json']) {
  const p = path.join(dir, 'reports', report)
  if (!fs.existsSync(p)) { problems.push(`missing report ${report}`); continue }
  try {
    const data = JSON.parse(fs.readFileSync(p, 'utf8'))
    if (report === 'contrast.json' && data.pass !== true) problems.push('contrast report not pass')
    if (report === 'dom-aria.json' && data.pass !== true) problems.push('dom-aria report not pass')
    if (report === 'keyboard.json' && data.pass !== true) problems.push('keyboard report not pass')
    if (report === 'overflow.json' && data.allNoOverflow !== true) problems.push('overflow report not pass')
    if (report === 'pack-list.json' && data.pass !== true) problems.push('pack-list report not pass')
    if (report === 'metadata-probe.json') {
      if (data.ok !== true) problems.push('metadata-probe not ok')
      if (!data.locales || !data.locales.zh || !data.locales.en) problems.push('metadata-probe locales missing')
      if (data.checks?.exportsResolveOk !== true) problems.push('metadata-probe Node exports resolve not verified')
      if (!data.rendered || data.rendered.zh?.hasPkg !== true || data.rendered.en?.hasPkg !== true) problems.push('metadata-probe rendered hasPkg missing')
      if (data.rendered.zh?.hasReadme !== false || data.rendered.en?.hasReadme !== false) problems.push('metadata-probe rendered hasReadme fallback detected')
      if (data.rendered.zh?.hasZh !== true || data.rendered.en?.hasEn !== true) problems.push('metadata-probe locale detail render missing')
      if (data.verdict?.accepted !== true) problems.push('metadata-probe OBS-UI2-03 verdict not accepted')
    }
    if (report === 'dom-aria.json') {
      if (data.pass !== true) problems.push('dom-aria not pass')
      if (!data.r9VisibleTextScan || data.r9VisibleTextScan.pass !== true || (data.r9VisibleTextScan.hits || []).length !== 0) problems.push('R9 visible text scan not pass')
      if (!Array.isArray(data.r9VisibleTextScan.scannedStates) || data.r9VisibleTextScan.scannedStates.length < 12) problems.push('R9 runtime state scan coverage incomplete')
      if (!data.dialogs || data.dialogChecksPass !== true) problems.push('dialog ARIA checks not pass')
      if (!data.liveRegions || data.liveRegions.roleStatus < 1 || data.liveRegions.ariaBusyLoadingStateVerified !== true || data.liveRegions.roleAlertErrorStateVerified !== true) problems.push('live region checks incomplete')
    }
    if (report === 'keyboard.json') {
      if (!Array.isArray(data.trace) || data.trace.length < 15 || data.pass !== true) problems.push('keyboard trace incomplete')
      for (const requiredStep of ['skip-link-focus', 'skip-link-enter-main', 'nav-tab-enter-ideas', 'nav-tab-enter-pipeline', 'nav-tab-enter-article', 'nav-tab-enter-publish', 'nav-tab-enter-channels', 'view-primary-button-enter-open-publish', 'form-input-tab-enter-add-link', 'copy-page-copy-rich-enter', 'dialog-gate-a-keyboard', 'dialog-gate-b-keyboard', 'dialog-cancel-publication-keyboard', 'dialog-delete-link-keyboard']) if (!(data.trace || []).some((t) => t.step === requiredStep && t.pass === true)) problems.push(`keyboard missing pass step ${requiredStep}`)
    }
    if (report === 'contrast.json') {
      if (data.pass !== true) problems.push('contrast not pass')
      if (!Array.isArray(data.themeEvidence) || data.themeEvidence.length !== 2) problems.push('contrast themeEvidence missing')
      if (!(data.darkLightDifferingCount >= 8)) problems.push('contrast dark/light values must differ')
      if (!data.primaryButtonDark || data.primaryButtonDark.pass === false || !(data.primaryButtonDark.ratio >= 4.5)) problems.push('contrast dark primary button not verified')
    }
  } catch (error) { problems.push(`report invalid JSON ${report}: ${error.message}`) }
}
if (!fs.existsSync(path.join(dir, 'evidence.md'))) problems.push('missing evidence.md')
if (!fs.existsSync(path.join(dir, 'negative-controls.md'))) problems.push('missing negative-controls.md')
if (!fs.existsSync(path.join(dir, 'negative-controls.json'))) problems.push('missing negative-controls.json')
const losslessReport = path.join(dir, 'reports', 'dsh-lossless-probe.json')
if (fs.existsSync(losslessReport)) { try { const d = JSON.parse(fs.readFileSync(losslessReport, 'utf8')); if (d.ok !== true) problems.push('dsh-lossless-probe not ok') } catch (e) { problems.push('dsh-lossless-probe invalid JSON') } } else problems.push('missing reports/dsh-lossless-probe.json')
const textFiles = []
function walk(d) { for (const e of fs.readdirSync(d, { withFileTypes: true })) { const full = path.join(d, e.name); if (e.isDirectory()) { if (e.name !== 'screenshots') walk(full) } else if (/\.(json|md|txt|log)$/.test(e.name)) textFiles.push(full) } }
walk(dir)
const leakRe = /token=(?!\[REDACTED\])[A-Za-z0-9_-]{12,}|dsh-auth-(?!\[REDACTED\])[A-Za-z0-9_-]+|\b(?:cookie|secret)=(?!\[REDACTED\])[A-Za-z0-9._~+\/-]{8,}|\bBearer\s+(?!\[REDACTED\])[A-Za-z0-9._~+\/-]{12,}|Authorization\s*[:=]\s*(?!\[REDACTED\])[A-Za-z0-9._~+\/-]{12,}|\/Users\/tanglei/gi
for (const f of textFiles) {
  const text = fs.readFileSync(f, 'utf8')
  const m = leakRe.exec(text)
  if (m) problems.push(`sensitive/PII match in ${path.relative(ROOT, f)}: ${m[0].slice(0, 40)}`)
  leakRe.lastIndex = 0
}
const result = { ok: problems.length === 0, expected: 98, actual: files.length, manifestItems: manifest?.items?.length ?? 0, reports: 7, problems }
console.log(JSON.stringify(result, null, 2))
if (!result.ok) process.exitCode = 1
