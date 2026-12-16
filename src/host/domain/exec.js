import { spawn } from 'node:child_process'

// Minimal child-process executor exposed for injection/testing (T1 base; channels use it later).
export function createExec() {
  return {
    run(command, args = [], { cwd, env, timeoutMs = 0, onLog } = {}) {
      return new Promise((resolve) => {
        let stdout = ''
        let stderr = ''
        let timedOut = false
        let settled = false
        const timeoutSignal = Number.isFinite(timeoutMs) && timeoutMs > 0 ? AbortSignal.timeout(timeoutMs) : undefined
        const finish = (exitCode, signal, error) => {
          if (settled) return
          settled = true
          if (timeoutSignal?.aborted === true) timedOut = true
          if (error) stderr += String(error?.message ?? error)
          resolve({
            exitCode: exitCode ?? (timedOut ? 124 : 1),
            stdout,
            stderr,
            timedOut,
            signal: error ? null : signal ?? null,
          })
        }
        let child
        try {
          child = spawn(command, args, {
            cwd,
            env: env ?? process.env,
            stdio: ['ignore', 'pipe', 'pipe'],
            ...(timeoutSignal ? { signal: timeoutSignal } : {}),
          })
        } catch (error) {
          finish(1, null, error)
          return
        }
        child.stdout.on('data', (chunk) => {
          const text = chunk.toString('utf8')
          stdout += text
          try { onLog?.(text, 'stdout') } catch { /* ignore */ }
        })
        child.stderr.on('data', (chunk) => {
          const text = chunk.toString('utf8')
          stderr += text
          try { onLog?.(text, 'stderr') } catch { /* ignore */ }
        })
        child.on('error', (error) => {
          if (error?.name === 'AbortError') timedOut = true
          finish(timedOut ? 124 : 1, null, error)
        })
        child.on('close', (code, signal) => finish(code, signal))
      })
    },
  }
}
