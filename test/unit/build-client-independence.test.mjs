import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import crypto from 'node:crypto'
import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { makeTempEnv } from '../helpers/temp-env.mjs'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')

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

function prepareCheckout(parent, dirName) {
  const root = path.join(parent, dirName)
  fs.mkdirSync(path.join(root, 'scripts'), { recursive: true })
  fs.copyFileSync(path.join(ROOT, 'package.json'), path.join(root, 'package.json'))
  fs.copyFileSync(path.join(ROOT, 'scripts/build-client.mjs'), path.join(root, 'scripts/build-client.mjs'))
  copyDirRecursive(path.join(ROOT, 'src', 'client'), path.join(root, 'src', 'client'))
  fs.symlinkSync(path.join(ROOT, 'node_modules'), path.join(root, 'node_modules'), 'dir')
  return root
}

test('client build output is byte-identical across different checkout directory names and matches committed dist', () => {
  const env = makeTempEnv()
  try {
    const dirNames = ['checkout-alpha-name', 'totally-different-checkout-beta']
    const outputs = []
    for (const dirName of dirNames) {
      const root = prepareCheckout(env.root, dirName)
      const result = spawnSync(process.execPath, ['scripts/build-client.mjs', '--out', 'dist/client.js'], { cwd: root, encoding: 'utf8' })
      assert.equal(result.status, 0, result.stderr)
      const outFile = path.join(root, 'dist', 'client.js')
      const text = fs.readFileSync(outFile, 'utf8')
      outputs.push({ dirName, file: outFile, text, hash: sha(outFile) })
    }
    assert.equal(outputs[0].hash, outputs[1].hash)
    assert.equal(outputs[0].text, outputs[1].text)
    for (const dirName of dirNames) {
      assert.equal(outputs[0].text.includes(dirName), false, `bundle must not embed checkout dirName ${dirName}`)
    }
    assert.equal(/\bDIR_NAME\b/.test(outputs[0].text), false, 'wrapper must not contain DIR_NAME')
    assert.equal(outputs[0].text.includes('window.__DSH_BOOT__'), true)
    assert.equal(outputs[0].text.includes('window.__ModuleLoader__.load('), true)
    const distFile = path.join(ROOT, 'dist/client.js')
    assert.equal(fs.existsSync(distFile), true, 'dist/client.js must be built before tests')
    assert.equal(sha(distFile), outputs[0].hash, 'committed dist/client.js must match directory-independent build')
  } finally {
    env.cleanup()
  }
})
