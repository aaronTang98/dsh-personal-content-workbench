// Minimal secret/sentinel scanner (T1 base; extended in T4/T7).
// Usage: node scripts/secret-scan.mjs [path...]   (default: src + package.json)
import { readdir, readFile, stat } from 'node:fs/promises'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const PATTERNS = [
  { name: 'sentinel', re: /SENTINEL_[A-Za-z0-9_-]+/g },
  { name: 'openai_key', re: /\bsk-[A-Za-z0-9_-]{20,}\b/g },
  { name: 'github_token', re: /\bgh[pousr]_[A-Za-z0-9]{20,}\b/g },
  { name: 'slack_token', re: /\bxox[baprs]-[A-Za-z0-9-]{10,}\b/g },
  { name: 'private_key', re: /-----BEGIN [A-Z ]*PRIVATE KEY-----/g },
]

async function listFiles(target) {
  const st = await stat(target).catch(() => null)
  if (!st) return []
  if (st.isFile()) return [target]
  if (!st.isDirectory()) return []
  const out = []
  for (const entry of await readdir(target, { withFileTypes: true })) {
    const full = join(target, entry.name)
    if (entry.isDirectory()) out.push(...(await listFiles(full)))
    else if (entry.isFile()) out.push(full)
  }
  return out
}

async function main() {
  const args = process.argv.slice(2).filter((arg) => !arg.startsWith('--'))
  const targets = args.length > 0 ? args : [join(ROOT, 'src'), join(ROOT, 'package.json')]
  const files = []
  for (const target of targets) files.push(...(await listFiles(resolve(target))))
  const hits = []
  let checked = 0
  for (const file of files) {
    let text
    try {
      text = await readFile(file, 'utf8')
    } catch { continue }
    checked += 1
    for (const pattern of PATTERNS) {
      pattern.re.lastIndex = 0
      let match
      while ((match = pattern.re.exec(text)) !== null) {
        hits.push({ file: file.startsWith(ROOT) ? file.slice(ROOT.length + 1) : file, pattern: pattern.name, sample: match[0].slice(0, 12) + '…' })
      }
    }
  }
  const result = { ok: hits.length === 0, checked, files: files.length, hits }
  console.log(JSON.stringify(result, null, 2))
  if (!result.ok) process.exitCode = 1
}

main().catch((error) => {
  console.error(String(error?.stack ?? error))
  process.exitCode = 1
})
