// L0 independence guard (contract §13: scan only package.json + src/).
// Usage: node scripts/check-independence.mjs [--root <dir>]
import { readdir, readFile, stat } from 'node:fs/promises'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const SCRIPT_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const FORBIDDEN_WORDS = ['dsh-studio', 'wechat-studio', 'yuque-mcp', '@marsken/', '@local/']
const ALLOWED_RUNTIME_DEPS = ['markdown-it', '@resvg/resvg-js', 'sharp']
const ALLOWED_DEV_DEPS = ['esbuild']
const ALLOWED_CLIENT_INJECT = [
  '@deepseek-ai/dsh-client-ui-renderer',
  '@deepseek-ai/dsh-client-ui-layout',
  '@deepseek-ai/dsh-client-ui-sidebar',
]
const ALLOWED_IMPORTS = [
  /^node:/,
  /^\.\.?\//,
  /^react$/,
  /^react\/jsx-runtime$/,
  /^react-dom$/,
  /^react-dom\/client$/,
  /^markdown-it$/,
  /^@resvg\/resvg-js$/,
  /^sharp$/,
]

function parseRoot(argv) {
  const at = argv.indexOf('--root')
  if (at !== -1 && argv[at + 1] !== undefined) return resolve(argv[at + 1])
  return SCRIPT_ROOT
}

async function listFiles(dir) {
  const out = []
  let entries
  try {
    entries = await readdir(dir, { withFileTypes: true })
  } catch (error) {
    if (error?.code === 'ENOENT') return out
    throw error
  }
  for (const entry of entries) {
    const full = join(dir, entry.name)
    if (entry.isDirectory()) out.push(...(await listFiles(full)))
    else if (entry.isFile()) out.push(full)
  }
  return out
}

async function main() {
  const root = parseRoot(process.argv.slice(2))
  const violations = []
  const checked = []

  const pkgPath = join(root, 'package.json')
  let pkgText = ''
  try {
    pkgText = await readFile(pkgPath, 'utf8')
  } catch {
    violations.push('package.json is missing')
  }
  if (pkgText !== '') {
    checked.push('package.json')
    for (const word of FORBIDDEN_WORDS) {
      if (pkgText.includes(word)) violations.push(`package.json contains forbidden token "${word}"`)
    }
    let pkg = {}
    try {
      pkg = JSON.parse(pkgText)
    } catch (error) {
      violations.push(`package.json is invalid JSON: ${error?.message ?? error}`)
    }
    for (const dep of Object.keys(pkg.dependencies ?? {})) {
      if (!ALLOWED_RUNTIME_DEPS.includes(dep)) violations.push(`package.json dependency "${dep}" is outside the Phase 1 allowlist`)
    }
    for (const dep of Object.keys(pkg.devDependencies ?? {})) {
      if (!ALLOWED_DEV_DEPS.includes(dep)) violations.push(`package.json devDependency "${dep}" is outside the allowlist`)
    }
    for (const dep of pkg.dsh?.client?.inject ?? []) {
      if (!ALLOWED_CLIENT_INJECT.includes(dep)) violations.push(`package.json dsh.client.inject "${dep}" is outside the allowlist`)
    }
  }

  const srcFiles = await listFiles(join(root, 'src'))
  for (const file of srcFiles) {
    const st = await stat(file)
    if (!st.isFile()) continue
    const rel = file.slice(root.length + 1)
    checked.push(rel)
    const text = await readFile(file, 'utf8')
    for (const word of FORBIDDEN_WORDS) {
      if (text.includes(word)) violations.push(`${rel} contains forbidden token "${word}"`)
    }
    const importRe = /(?:import\s+(?:[^'"]*?\s+from\s+)?|export\s+[^'"]*?\s+from\s+|import\s*\(|require\s*\()\s*['"]([^'"]+)['"]/g
    for (const match of text.matchAll(importRe)) {
      const spec = match[1]
      if (!ALLOWED_IMPORTS.some((re) => re.test(spec))) violations.push(`${rel} imports non-allowlisted module "${spec}"`)
    }
    if (/(^|[^\w.])setInterval\s*\(|(^|[^\w.])setTimeout\s*\(/.test(text)) {
      violations.push(`${rel} uses a timer (Phase 1 forbids server timers/background polling)`)
    }
    if (/ctx\.schedule\b|\.schedule\s*\(/.test(text)) {
      violations.push(`${rel} references ctx.schedule (Phase 1 forbids scheduling)`)
    }
    if (/\brequestRejection\b/.test(text)) {
      violations.push(`${rel} references connection.requestRejection (use connection.admit instead)`)
    }
  }

  const result = { ok: violations.length === 0, root, checked, violations }
  console.log(JSON.stringify(result, null, 2))
  if (!result.ok) process.exitCode = 1
}

main().catch((error) => {
  console.error(String(error?.stack ?? error))
  process.exitCode = 1
})
