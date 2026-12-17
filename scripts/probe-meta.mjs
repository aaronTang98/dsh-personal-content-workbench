// Plugin metadata probe simulating DSH 0.3.0-rc.3 locale/detail/icon/files resolution rules.
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { createRequire } from 'node:module'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const args = process.argv.slice(2)
const outIndex = args.indexOf('--out')
const outFile = outIndex !== -1 ? args[outIndex + 1] : null

function readJson(rel) {
  return JSON.parse(fs.readFileSync(path.join(ROOT, rel), 'utf8'))
}

function validDetailPath(rel) {
  if (typeof rel !== 'string' || rel === '') return false
  if (!/\.(md|markdown)$/i.test(rel)) return false
  if (rel.includes('\\') || rel.startsWith('/') || /^[a-z][a-z0-9+.-]*:/i.test(rel)) return false
  if (rel.split('/').some((part) => part === '' || part === '.' || part === '..')) return false
  return fs.existsSync(path.join(ROOT, rel))
}

const pkg = readJson('package.json')
const locales = {}
const problems = []
for (const lang of ['zh', 'en']) {
  const file = `locale/${lang}.json`
  let parsed = null
  try { parsed = readJson(file) } catch (error) { problems.push(`${file}: ${error.message}`) }
  const meta = parsed?.meta && typeof parsed.meta === 'object' ? parsed.meta : null
  const titleOk = typeof meta?.title === 'string' && meta.title.trim().length > 0
  const descOk = typeof meta?.description === 'string' && meta.description.trim().length > 0
  const detailOk = validDetailPath(meta?.detail)
  if (!titleOk) problems.push(`${file}: meta.title missing/empty`)
  if (!descOk) problems.push(`${file}: meta.description missing/empty`)
  if (!detailOk) problems.push(`${file}: meta.detail invalid or missing (${meta?.detail})`)
  locales[lang] = {
    file,
    exists: fs.existsSync(path.join(ROOT, file)),
    title: meta?.title ?? null,
    description: meta?.description ?? null,
    detail: meta?.detail ?? null,
    titleOk,
    descriptionOk: descOk,
    detailOk,
    detailBytes: detailOk ? fs.statSync(path.join(ROOT, meta.detail)).size : 0,
  }
}
const requiredFiles = [
  'package.json', 'src/**', 'dist/client.js', 'locale/zh.json', 'locale/en.json',
  'detail/DETAIL.zh.md', 'detail/DETAIL.md', 'icon.svg', 'cordis.patch.yml',
  'README.md', 'LICENSE', 'scripts/snapshot-export.mjs', 'scripts/snapshot-restore.mjs',
]
const files = Array.isArray(pkg.files) ? pkg.files : []
const missingFiles = requiredFiles.filter((item) => !files.includes(item))
const forbiddenInFiles = files.filter((item) => /^test\//.test(item) || /^docs\//.test(item) || /^scripts\/(build-client|probe|smoke|run-tests|check-|secret-scan)/.test(item) || /^node_modules/.test(item))
if (missingFiles.length) problems.push(`files whitelist missing: ${missingFiles.join(', ')}`)
if (forbiddenInFiles.length) problems.push(`files whitelist includes forbidden: ${forbiddenInFiles.join(', ')}`)
const iconPath = path.join(ROOT, pkg.icon || '')
const iconExists = fs.existsSync(iconPath)
const iconText = iconExists ? fs.readFileSync(iconPath, 'utf8') : ''
const iconBytes = iconExists ? fs.statSync(iconPath).size : 0
const iconOk = iconExists && iconBytes <= 256 * 1024 && /<svg[\s>]/i.test(iconText) && /viewBox=/i.test(iconText) && !/<script|<style|href=["']https?:|xlink:href=["']https?:/i.test(iconText)
if (!iconOk) problems.push('icon invalid or missing')
const localeExportOk = pkg.exports?.['./locale/*.json'] === './locale/*.json'
if (!localeExportOk) problems.push('missing ./locale/*.json export')
const iconExportOk = pkg.exports?.['./icon'] === './icon.svg' && pkg.icon === './icon.svg'
if (!iconExportOk) problems.push('missing ./icon export or top-level icon')
const req = createRequire(path.join(ROOT, 'package.json'))
const exportSpecs = { localeZh: 'dsh-personal-content-workbench/locale/zh.json', localeEn: 'dsh-personal-content-workbench/locale/en.json', icon: 'dsh-personal-content-workbench/icon', client: 'dsh-personal-content-workbench/client', patch: 'dsh-personal-content-workbench/cordis.patch.yml' }
const resolvedExports = {}
for (const [key, id] of Object.entries(exportSpecs)) {
  try { const resolved = req.resolve(id); resolvedExports[key] = path.relative(ROOT, resolved) } catch (error) { resolvedExports[key] = null; problems.push(`Node exports resolve failed for ${id}: ${error.code || error.message}`) }
}
const exportsResolveOk = Object.values(resolvedExports).every((v) => typeof v === 'string' && fs.existsSync(path.join(ROOT, v)))
const engineOk = pkg.engines?.dsh === '>=0.3.0-rc.3 <0.4.0-0'
if (!engineOk) problems.push(`engines.dsh expected >=0.3.0-rc.3 <0.4.0-0, got ${pkg.engines?.dsh}`)
const result = {
  ok: problems.length === 0,
  dshTarget: '0.3.0-rc.3',
  package: pkg.name,
  enginesDsh: pkg.engines?.dsh ?? null,
  exports: { locale: pkg.exports?.['./locale/*.json'] ?? null, icon: pkg.exports?.['./icon'] ?? null, resolved: resolvedExports },
  icon: { field: pkg.icon ?? null, exists: iconExists, bytes: iconBytes, ok: iconOk },
  locales,
  files: { declared: files, required: requiredFiles, missing: missingFiles, forbidden: forbiddenInFiles },
  checks: { localeExportOk, iconExportOk, exportsResolveOk, engineOk, filesWhitelistOk: missingFiles.length === 0 && forbiddenInFiles.length === 0 },
  problems,
}
const text = JSON.stringify(result, null, 2) + '\n'
if (outFile) {
  fs.mkdirSync(path.dirname(outFile), { recursive: true })
  fs.writeFileSync(outFile, text, 'utf8')
}
process.stdout.write(text)
if (!result.ok) process.exitCode = 1
