// M1 lightweight bundle/build contract probe (full M0 DSH probe evidence lives in docs/m0-probe-report.md).
import fs from 'node:fs'
import path from 'node:path'
import crypto from 'node:crypto'
import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { wrapClient, assertDynamicModuleId } from './build-client.mjs'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const tmp1 = path.join(process.env.TMPDIR || '/tmp', `pcw-probe-build-${process.pid}-1.js`)
const tmp2 = path.join(process.env.TMPDIR || '/tmp', `pcw-probe-build-${process.pid}-2.js`)

function run(args) {
  return spawnSync(process.execPath, args, { cwd: ROOT, encoding: 'utf8' })
}

function sha(file) {
  return crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex')
}

let failed = false
try {
  const r1 = run(['scripts/build-client.mjs', '--out', tmp1])
  const r2 = run(['scripts/build-client.mjs', '--out', tmp2])
  const dist = path.join(ROOT, 'dist/client.js')
  const h1 = fs.existsSync(tmp1) ? sha(tmp1) : null
  const h2 = fs.existsSync(tmp2) ? sha(tmp2) : null
  const hd = fs.existsSync(dist) ? sha(dist) : null
  let guardRejectsHardcoded = false
  try {
    const wrapper = wrapClient({ bundleCode: 'module.exports={}', packageName: 'dsh-personal-content-workbench', dirName: 'dir', hardcodedId: 'dsh-personal-content-workbench' })
    try { assertDynamicModuleId(wrapper) } catch { guardRejectsHardcoded = true }
  } catch { /* ignore */ }
  const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'))
  const cordis = fs.readFileSync(path.join(ROOT, 'cordis.patch.yml'), 'utf8')
  const checks = {
    buildRepeatable: r1.status === 0 && r2.status === 0 && h1 !== null && h1 === h2,
    distMatchesBuild: hd !== null && hd === h1,
    dynamicIdGuard: guardRejectsHardcoded,
    packageName: pkg.name === 'dsh-personal-content-workbench',
    bundlePatch: pkg.dsh?.bundle?.patch === './cordis.patch.yml',
    cordisPatchName: /name:\s*'dsh-personal-content-workbench'/.test(cordis),
  }
  failed = Object.values(checks).some((value) => value !== true)
  console.log(JSON.stringify({ ok: !failed, checks, hashes: { build1: h1, build2: h2, dist: hd } }, null, 2))
} catch (error) {
  failed = true
  console.error(String(error?.stack ?? error))
} finally {
  try { fs.rmSync(tmp1, { force: true }) } catch { /* ignore */ }
  try { fs.rmSync(tmp2, { force: true }) } catch { /* ignore */ }
}
if (failed) process.exitCode = 1
