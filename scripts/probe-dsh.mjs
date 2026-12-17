// M1 lightweight bundle/build contract probe (full M0 DSH probe evidence lives in docs/m0-probe-report.md).
import fs from 'node:fs'
import path from 'node:path'
import crypto from 'node:crypto'
import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { wrapClient, assertDynamicModuleId } from './build-client.mjs'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const tmp1 = path.join('/tmp', `pcw-probe-build-${process.pid}-1.js`)
const tmp2 = path.join('/tmp', `pcw-probe-build-${process.pid}-2.js`)

function run(args, cwd = ROOT) {
  return spawnSync(process.execPath, args, { cwd, encoding: 'utf8' })
}

function sha(file) {
  return crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex')
}

function copyDirRecursive(from, to) {
  fs.mkdirSync(to, { recursive: true })
  for (const entry of fs.readdirSync(from, { withFileTypes: true })) {
    const source = path.join(from, entry.name)
    const target = path.join(to, entry.name)
    if (entry.isDirectory()) copyDirRecursive(source, target)
    else if (entry.isFile()) fs.copyFileSync(source, target)
  }
}

function prepareSyntheticCheckout(dirName) {
  const parent = path.join('/tmp', `pcw-probe-checkout-${process.pid}-${dirName}`)
  const root = path.join(parent, dirName)
  fs.rmSync(parent, { recursive: true, force: true })
  fs.mkdirSync(path.join(root, 'scripts'), { recursive: true })
  fs.copyFileSync(path.join(ROOT, 'package.json'), path.join(root, 'package.json'))
  fs.copyFileSync(path.join(ROOT, 'scripts/build-client.mjs'), path.join(root, 'scripts/build-client.mjs'))
  copyDirRecursive(path.join(ROOT, 'src', 'client'), path.join(root, 'src', 'client'))
  fs.symlinkSync(path.join(ROOT, 'node_modules'), path.join(root, 'node_modules'), 'dir')
  return { parent, root }
}

try {
  const r1 = run(['scripts/build-client.mjs', '--out', tmp1])
  const r2 = run(['scripts/build-client.mjs', '--out', tmp2])
  const dist = path.join(ROOT, 'dist/client.js')
  const h1 = fs.existsSync(tmp1) ? sha(tmp1) : null
  const h2 = fs.existsSync(tmp2) ? sha(tmp2) : null
  const hd = fs.existsSync(dist) ? sha(dist) : null
  let guardRejectsHardcoded = false
  try {
    const wrapper = wrapClient({ bundleCode: 'module.exports={}', packageName: 'dsh-personal-content-workbench', hardcodedId: 'dsh-personal-content-workbench' })
    try { assertDynamicModuleId(wrapper) } catch { guardRejectsHardcoded = true }
  } catch { /* ignore */ }

  // OBS-01: build output must not depend on checkout directory basename.
  const checkouts = []
  let hashesByDir = []
  try {
    for (const dirName of ['checkout-alpha-dir', 'completely-different-dir-beta']) {
      const checkout = prepareSyntheticCheckout(dirName)
      checkouts.push(checkout)
      const outRel = path.join('dist', 'client.js')
      const res = run(['scripts/build-client.mjs', '--out', outRel], checkout.root)
      const outFile = path.join(checkout.root, outRel)
      const hash = res.status === 0 && fs.existsSync(outFile) ? sha(outFile) : null
      const text = res.status === 0 && fs.existsSync(outFile) ? fs.readFileSync(outFile, 'utf8') : ''
      hashesByDir.push({ dirName, hash, status: res.status, leaksDirName: dirName.length > 0 && text.includes(dirName) })
    }
  } finally {
    for (const checkout of checkouts) {
      try { fs.rmSync(checkout.parent, { recursive: true, force: true }) } catch { /* ignore */ }
    }
  }
  const dirNameIndependent = hashesByDir.length === 2 &&
    hashesByDir.every((item) => item.status === 0 && item.hash !== null && item.leaksDirName === false) &&
    hashesByDir[0].hash === hashesByDir[1].hash &&
    hd !== null && hashesByDir[0].hash === hd

  const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'))
  const cordis = fs.readFileSync(path.join(ROOT, 'cordis.patch.yml'), 'utf8')
  const distText = fs.existsSync(dist) ? fs.readFileSync(dist, 'utf8') : ''
  const requiredFiles = ['package.json', 'src/**', 'dist/client.js', 'locale/zh.json', 'locale/en.json', 'detail/DETAIL.zh.md', 'detail/DETAIL.md', 'icon.svg', 'cordis.patch.yml', 'README.md', 'LICENSE', 'scripts/snapshot-export.mjs', 'scripts/snapshot-restore.mjs']
  const metaCss = distText.includes('stylesheets') && distText.includes('meta: function') && distText.includes('src/client/ui.css') && distText.includes('--dsw-alias-bg-base') && !distText.includes('<style')
  const checks = {
    buildRepeatable: r1.status === 0 && r2.status === 0 && h1 !== null && h1 === h2,
    distMatchesBuild: hd !== null && hd === h1,
    dirNameIndependent,
    dynamicIdGuard: guardRejectsHardcoded,
    packageName: pkg.name === 'dsh-personal-content-workbench',
    bundlePatch: pkg.dsh?.bundle?.patch === './cordis.patch.yml',
    cordisPatchName: /name:\s*'dsh-personal-content-workbench'/.test(cordis),
    metaCss,
    localeExport: pkg.exports?.['./locale/*.json'] === './locale/*.json',
    localeEn: fs.existsSync(path.join(ROOT, 'locale/en.json')),
    localeMeta: (() => {
      try {
        for (const lang of ['zh', 'en']) {
          const data = JSON.parse(fs.readFileSync(path.join(ROOT, `locale/${lang}.json`), 'utf8'))
          const meta = data.meta
          if (!meta || typeof meta.title !== 'string' || !meta.title.trim() || typeof meta.description !== 'string' || !meta.description.trim()) return false
          if (typeof meta.detail !== 'string' || !/^[A-Za-z0-9._/-]+\.md$/.test(meta.detail) || meta.detail.includes('..') || meta.detail.startsWith('/')) return false
          if (!fs.existsSync(path.join(ROOT, meta.detail))) return false
        }
        return true
      } catch { return false }
    })(),
    iconField: pkg.icon === './icon.svg' && pkg.exports?.['./icon'] === './icon.svg' && fs.existsSync(path.join(ROOT, 'icon.svg')),
    filesWhitelist: Array.isArray(pkg.files) && requiredFiles.every((item) => pkg.files.includes(item)) &&
      pkg.files.every((item) => !/^test\//.test(item) && !/^docs\//.test(item) && !/^scripts\/(build-client|probe|smoke|run-tests|check-|secret-scan)/.test(item)),
  }
  const failed = Object.values(checks).some((value) => value !== true)
  console.log(JSON.stringify({ ok: !failed, checks, hashes: { build1: h1, build2: h2, dist: hd, synthetic: hashesByDir }, hashesByDir }, null, 2))
  if (failed) process.exitCode = 1
} catch (error) {
  console.error(String(error?.stack ?? error))
  process.exitCode = 1
} finally {
  try { fs.rmSync(tmp1, { force: true }) } catch { /* ignore */ }
  try { fs.rmSync(tmp2, { force: true }) } catch { /* ignore */ }
}
