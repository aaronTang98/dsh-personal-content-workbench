// AC-BUG-02 probe: invoke the installed DSH 0.3.0-rc.3 actual lossless validator
// (`@deepseek-ai/dsh-util-values` snapshotJsonValue/isJsonValue + `@deepseek-ai/dsh-tools`
// validateJsonSchemaValue) from app.asar against old (note:undefined) vs fixed tool output.
import fs from 'node:fs'
import path from 'node:path'
import { spawnSync } from 'node:child_process'
import { fileURLToPath, pathToFileURL } from 'node:url'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const ELECTRON = '/Applications/DeepSeek Harness.app/Contents/MacOS/DeepSeek Harness'
const ASAR = '/Applications/DeepSeek Harness.app/Contents/Resources/app.asar'
const outIndex = process.argv.indexOf('--out')
const outFile = outIndex !== -1 ? process.argv[outIndex + 1] : null
const childMode = process.argv.includes('--child')

async function child() {
  const util = await import(pathToFileURL(path.join(ASAR, 'dsh/node_modules/@deepseek-ai/dsh-util-values/lib/index.js')).href)
  const dshTools = await import(pathToFileURL(path.join(ASAR, 'dsh/node_modules/@deepseek-ai/dsh-tools/lib/index.js')).href)
  const version = JSON.parse(fs.readFileSync(path.join(ASAR, 'dsh/package.json'), 'utf8')).version
  const { createT5Host } = await import(pathToFileURL(path.join(ROOT, 'test/helpers/t5-fixtures.mjs')).href)
  const ctx = await createT5Host()
  let fixed = null
  try {
    const tool = ctx.host.workbench.tools.find((item) => item.name === 'content_list_channels')
    if (!tool) throw new Error('content_list_channels tool not registered')
    fixed = await tool.execute({})
  } finally {
    await ctx.host.close()
  }
  // Baseline a62a57f shape: non-wechat channels had own `note: undefined`.
  const old = JSON.parse(JSON.stringify(fixed))
  for (const channel of old.channels) if (channel.id !== 'wechat') channel.note = undefined
  const result = {
    dshVersion: version,
    validatorPaths: {
      utilValues: path.join(ASAR, 'dsh/node_modules/@deepseek-ai/dsh-util-values/lib/index.js'),
      dshTools: path.join(ASAR, 'dsh/node_modules/@deepseek-ai/dsh-tools/lib/index.js'),
    },
    methods: ['snapshotJsonValue', 'isJsonValue', 'validateJsonSchemaValue'],
    oldBaseline: {
      shape: 'non-wechat channels with own note: undefined (a62a57f baseline)',
      snapshotDefined: util.snapshotJsonValue(old) !== undefined,
      isJsonValue: util.isJsonValue(old),
      validateViolations: dshTools.validateJsonSchemaValue({ type: 'object' }, old, 'output'),
    },
    fixed: {
      shape: 'actual content_list_channels tool output (non-wechat omits note key)',
      nonWechatHasNoteKey: fixed.channels.filter((c) => c.id !== 'wechat').some((c) => Object.hasOwn(c, 'note')),
      wechatNote: fixed.channels.find((c) => c.id === 'wechat')?.note ?? null,
      snapshotDefined: util.snapshotJsonValue(fixed) !== undefined,
      isJsonValue: util.isJsonValue(fixed),
      validateViolations: dshTools.validateJsonSchemaValue({ type: 'object' }, fixed, 'output'),
    },
  }
  result.ok = result.oldBaseline.isJsonValue === false &&
    result.oldBaseline.snapshotDefined === false &&
    result.oldBaseline.validateViolations.length > 0 &&
    result.fixed.isJsonValue === true &&
    result.fixed.snapshotDefined === true &&
    result.fixed.validateViolations.length === 0 &&
    result.fixed.nonWechatHasNoteKey === false &&
    typeof result.fixed.wechatNote === 'string' && result.fixed.wechatNote.includes('仅导出')
  return result
}

if (childMode) {
  const result = await child()
  process.stdout.write(JSON.stringify(result, null, 2) + '\n')
  if (!result.ok) process.exitCode = 1
} else {
  if (!fs.existsSync(ELECTRON)) {
    console.error(`Electron runtime not found: ${ELECTRON}`)
    process.exitCode = 1
  } else {
    const args = [fileURLToPath(import.meta.url), '--child']
    if (outFile) args.push('--out', outFile)
    const run = spawnSync(ELECTRON, args, { cwd: ROOT, encoding: 'utf8', env: { ...process.env, ELECTRON_RUN_AS_NODE: '1' }, timeout: 60000 })
    let parsed = null
    try { parsed = JSON.parse(run.stdout.trim()) } catch { /* ignore */ }
    if (!parsed) {
      console.error(run.stderr || run.stdout || `probe failed with status ${run.status}`)
      process.exitCode = 1
    } else {
      parsed.command = `ELECTRON_RUN_AS_NODE=1 "${ELECTRON}" scripts/probe-dsh-lossless.mjs --child`
      parsed.exitCode = run.status
      const text = JSON.stringify(parsed, null, 2) + '\n'
      if (outFile) {
        fs.mkdirSync(path.dirname(outFile), { recursive: true })
        fs.writeFileSync(outFile, text, 'utf8')
      }
      process.stdout.write(text)
      if (!parsed.ok || run.status !== 0) process.exitCode = 1
    }
  }
}
