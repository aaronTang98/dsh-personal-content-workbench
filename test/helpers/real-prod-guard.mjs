import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

// Observation helper only: never pass this path to createWorkbench/CLI in tests.
export function prodPathForHome(homeDir = os.homedir()) {
  return path.join(path.resolve(homeDir), '.dsh', 'personal-content-workbench')
}

export function observePath(target) {
  const resolved = path.resolve(target)
  let st
  try {
    st = fs.lstatSync(resolved)
  } catch (error) {
    if (error?.code === 'ENOENT') return { path: resolved, exists: false }
    return { path: resolved, exists: true, error: String(error?.code ?? error) }
  }
  const meta = {
    path: resolved,
    exists: true,
    type: st.isDirectory() ? 'dir' : st.isFile() ? 'file' : st.isSymbolicLink() ? 'symlink' : 'other',
    mode: st.mode & 0o7777,
    size: st.size,
    mtimeMs: st.mtimeMs,
  }
  if (st.isDirectory()) {
    meta.entries = []
    const walk = (dir, rel) => {
      let names
      try { names = fs.readdirSync(dir) } catch { return }
      names.sort()
      for (const name of names) {
        const full = path.join(dir, name)
        const childRel = rel ? `${rel}/${name}` : name
        let childStat
        try { childStat = fs.lstatSync(full) } catch { continue }
        meta.entries.push({
          rel: childRel,
          type: childStat.isDirectory() ? 'dir' : childStat.isFile() ? 'file' : childStat.isSymbolicLink() ? 'symlink' : 'other',
          mode: childStat.mode & 0o7777,
          size: childStat.size,
          mtimeMs: childStat.mtimeMs,
        })
        if (childStat.isDirectory()) walk(full, childRel)
      }
    }
    walk(resolved, '')
  }
  return meta
}

export function observeRealProd(homeDir = os.homedir()) {
  const target = prodPathForHome(homeDir)
  return { path: target, ...observePath(target) }
}
