// Build dist/client.js: bundle src/client/index.jsx (CJS) and wrap it in
// window.__ModuleLoader__.load({ id, factory }). The module id is resolved at
// runtime from window.__DSH_BOOT__.entries (or the script URL); the wrapper is
// checked so a hardcoded registration id cannot ship by accident.
// NOTE: the output must be independent of the checkout directory name; do not
// embed basename(root) in the bundle.
import { build } from 'esbuild'
import { createHash } from 'node:crypto'
import { readFile, writeFile, mkdir } from 'node:fs/promises'
import { realpathSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')

function parseArgs(argv) {
  const args = { out: 'dist/client.js', hardcodedId: undefined, checkOnly: false }
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i]
    if (arg === '--out') args.out = argv[++i]
    else if (arg === '--hardcoded-id') args.hardcodedId = argv[++i]
    else if (arg === '--check-only') args.checkOnly = true
    else throw new Error(`unknown argument: ${arg}`)
  }
  return args
}

/** Static guard used by the build and by probe self-tests. */
export function assertDynamicModuleId(wrapper) {
  const problems = []
  if (!wrapper.includes('window.__DSH_BOOT__')) problems.push('wrapper does not read window.__DSH_BOOT__')
  if (!wrapper.includes('window.__ModuleLoader__.load(')) problems.push('wrapper does not call window.__ModuleLoader__.load')
  const loadAt = wrapper.indexOf('window.__ModuleLoader__.load(')
  const idMatch = /load\s*\(\s*\{\s*id\s*:\s*([^,\n]+)/.exec(wrapper.slice(loadAt))
  if (idMatch === null) problems.push('wrapper registration has no id field')
  else if (!/^pcwModuleId\(\)\s*$/.test(idMatch[1].trim())) {
    problems.push(`registration id is not resolved dynamically (got: ${idMatch[1].trim()})`)
  }
  if (problems.length > 0) throw new Error(`client wrapper guard failed:\n- ${problems.join('\n- ')}`)
  return true
}

export function wrapClient({ bundleCode, packageName, hardcodedId, cssText }) {
  const idExpr = hardcodedId !== undefined ? JSON.stringify(hardcodedId) : 'pcwModuleId()'
  const metaEntry = cssText === undefined
    ? ''
    : `\n    meta: function () {\n      return { stylesheets: { 'src/client/ui.css': { text: function () { return ${JSON.stringify(cssText)}; } } } };\n    },`
  const wrapper = `;(function () {
  var PACKAGE_NAME = ${JSON.stringify(packageName)};
  function tailOf(name) {
    var parts = String(name).split('/');
    return parts[parts.length - 1];
  }
  function pcwModuleId() {
    var candidates = [];
    if (PACKAGE_NAME) candidates.push(PACKAGE_NAME);
    var boot = typeof window === 'undefined' ? null : window.__DSH_BOOT__;
    var entries = boot && Array.isArray(boot.entries) ? boot.entries : [];
    for (var c = 0; c < candidates.length; c += 1) {
      var candidate = String(candidates[c]);
      var tail = tailOf(candidate);
      for (var i = 0; i < entries.length; i += 1) {
        var entry = entries[i];
        if (!entry || typeof entry.id !== 'string' || entry.id === '' || typeof entry.url !== 'string') continue;
        if (entry.id === candidate) return entry.id;
        if (entry.url.indexOf('/' + tail + '/client.js') !== -1) return entry.id;
        if (entry.url.indexOf(tail + '/client.js') !== -1) return entry.id;
      }
    }
    var source = typeof document === 'undefined' ? '' : String((document.currentScript && document.currentScript.src) || '');
    if (source !== '') {
      var at = source.indexOf('/plugins/');
      if (at !== -1) {
        var rest = source.slice(at + '/plugins/'.length);
        var queryAt = rest.indexOf('?');
        if (queryAt !== -1) rest = rest.slice(0, queryAt);
        rest = rest.replace(/^\\/+/, '');
        var parts = rest.split(',');
        for (var p = 0; p < parts.length; p += 1) {
          var part = parts[p].replace(/\\/client\\.js(\\.map)?$/, '');
          for (var c2 = 0; c2 < candidates.length; c2 += 1) {
            var cand2 = String(candidates[c2]);
            if (part === cand2 || tailOf(part) === tailOf(cand2)) {
              for (var j = 0; j < entries.length; j += 1) if (entries[j] && entries[j].id === part) return part;
              return part;
            }
          }
        }
      }
    }
    for (var k = 0; k < entries.length; k += 1) {
      var entry2 = entries[k];
      if (entry2 && typeof entry2.id === 'string' && entry2.id === PACKAGE_NAME) return entry2.id;
    }
    return PACKAGE_NAME;
  }
  window.__ModuleLoader__.load({
    id: ${idExpr},${metaEntry}
    factory: function (require) {
      var module = { exports: {} };
      var exports = module.exports;
${bundleCode}
      var built = module.exports;
      var plugin = built && built.default !== undefined ? built.default : built;
      return plugin;
    }
  });
})();
`
  if (hardcodedId === undefined) assertDynamicModuleId(wrapper)
  return wrapper
}

async function main() {
  const args = parseArgs(process.argv.slice(2))
  const pkg = JSON.parse(await readFile(join(root, 'package.json'), 'utf8'))
  const result = await build({
    entryPoints: [join(root, 'src/client/index.jsx')],
    bundle: true,
    write: false,
    format: 'cjs',
    platform: 'browser',
    target: ['es2020'],
    jsx: 'automatic',
    charset: 'utf8',
    external: ['react', 'react/jsx-runtime', 'react-dom', 'react-dom/client'],
    logLevel: 'warning',
  })
  const bundleCode = result.outputFiles[0].text
  const cssResult = await build({
    entryPoints: [join(root, 'src/client/ui.css')],
    bundle: true,
    write: false,
    logLevel: 'warning',
  })
  const cssText = cssResult.outputFiles[0].text.trim()
  const wrapper = wrapClient({
    bundleCode,
    packageName: pkg.name,
    hardcodedId: args.hardcodedId,
    cssText: args.hardcodedId === undefined ? cssText : undefined,
  })
  const outPath = resolve(root, args.out)
  const sha256 = createHash('sha256').update(wrapper).digest('hex')
  if (!args.checkOnly) {
    await mkdir(dirname(outPath), { recursive: true })
    await writeFile(outPath, wrapper, 'utf8')
  }
  console.log(JSON.stringify({
    ok: true,
    out: outPath,
    bytes: Buffer.byteLength(wrapper),
    sha256,
    packageName: pkg.name,
    hardcodedId: args.hardcodedId ?? null,
    guard: args.hardcodedId === undefined ? 'dynamic-id-ok' : 'hardcoded-test-variant',
  }, null, 2))
}

const invokedPath = process.argv[1] === undefined ? undefined : (() => { try { return realpathSync(resolve(process.argv[1])) } catch { return resolve(process.argv[1]) } })()
if (invokedPath !== undefined && invokedPath === realpathSync(fileURLToPath(import.meta.url))) {
  main().catch((error) => {
    console.error(String(error?.stack ?? error))
    process.exitCode = 1
  })
}
