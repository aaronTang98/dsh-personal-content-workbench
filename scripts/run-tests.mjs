// Suite-level isolation safety net: observe the real ~/.dsh/personal-content-workbench
// before and after the four test layers; any creation/modification fails the suite
// and the real directory is never auto-deleted.
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { observePath, prodPathForHome } from '../test/helpers/real-prod-guard.mjs'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')

function parseArgs(argv) {
  const args = { homeDir: undefined, globs: [] }
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i]
    if (arg === '--home-dir') args.homeDir = argv[++i]
    else if (arg === '--glob') args.globs.push(argv[++i])
    else throw new Error(`unknown argument: ${arg}`)
  }
  return args
}

const args = parseArgs(process.argv.slice(2))
const homeDir = args.homeDir ? path.resolve(args.homeDir) : os.homedir()
const realProdPath = prodPathForHome(homeDir)
const layers = args.globs.length > 0
  ? args.globs.map((glob, index) => ({ name: `glob-${index + 1}`, glob }))
  : [
      { name: 'unit', glob: 'test/unit/**/*.test.mjs' },
      { name: 'contract', glob: 'test/contract/**/*.test.mjs' },
      { name: 'integration', glob: 'test/integration/**/*.test.mjs' },
      { name: 'security', glob: 'test/security/**/*.test.mjs' },
    ]

const before = observePath(realProdPath)
const childEnv = { ...process.env }
delete childEnv.NODE_TEST_CONTEXT
const results = []
for (const layer of layers) {
  const completed = spawnSync(process.execPath, ['--test', layer.glob], { cwd: ROOT, stdio: 'inherit', env: childEnv })
  results.push({ name: layer.name, glob: layer.glob, exitCode: completed.status ?? 1 })
}
const after = observePath(realProdPath)
const unchanged = JSON.stringify(before) === JSON.stringify(after)
const allPassed = results.every((item) => item.exitCode === 0)
const summary = {
  ok: unchanged && allPassed,
  realProdPath,
  existsBefore: before.exists === true,
  existsAfter: after.exists === true,
  unchanged,
  layers: results,
}
console.log(`[suite-guard] ${JSON.stringify(summary)}`)
if (!unchanged) {
  console.error(`[suite-guard] VIOLATION: real production data path changed during tests: ${realProdPath}`)
  console.error(`[suite-guard] before=${JSON.stringify(before)}`)
  console.error(`[suite-guard] after=${JSON.stringify(after)}`)
  console.error('[suite-guard] refusing to delete or clean the real path; inspect it manually')
}
if (!unchanged || !allPassed) process.exitCode = 1
