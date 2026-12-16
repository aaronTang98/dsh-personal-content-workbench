// DSH adapter entry (contract §1.2/§7.1): thin wrapper only. No DSH imports.
import { createWorkbench, registerContentTools } from './app.js'

export const name = 'personal-content-workbench'

const activeByContext = new WeakMap()

export function apply(ctx, pluginConfig = {}) {
  // Idempotent re-apply: configEditor can trigger two consecutive applies.
  const previous = activeByContext.get(ctx)
  if (typeof previous === 'function') {
    try { previous() } catch { /* ignore */ }
  }

  let disposed = false
  let authCtx
  const cleanups = []
  let workbench = null

  const cleanup = () => {
    if (disposed) return
    disposed = true
    for (const fn of cleanups.splice(0).reverse()) {
      try { fn() } catch { /* ignore */ }
    }
    try { workbench?.dispose?.() } catch { /* ignore */ }
    if (activeByContext.get(ctx) === cleanup) activeByContext.delete(ctx)
  }
  activeByContext.set(ctx, cleanup)

  // Optional connection scope: ctx.get('connection.authentication') requires inject scope.
  try {
    ctx.inject(['connection', 'connection.authentication'], (scopeCtx) => {
      authCtx = scopeCtx
      return () => {
        if (authCtx === scopeCtx) authCtx = undefined
      }
    })
  } catch { /* connection unavailable: degraded four-check fence */ }

  try {
    workbench = createWorkbench({
      config: {},
      deps: {
        pluginConfig: pluginConfig && typeof pluginConfig === 'object' ? pluginConfig : {},
        getConnection: () => {
          try { return authCtx?.get?.('connection') } catch { return undefined }
        },
      },
    })
  } catch (error) {
    cleanup()
    throw error
  }
  workbench.ready.catch((error) => {
    try { console.error('[personal-content-workbench] startup failed', error?.message ?? error) } catch { /* ignore */ }
  })

  // Register route when webServer is available (optional: plugin still loads without it).
  try {
    const routeScope = ctx.inject(['webServer'], (webCtx) => {
      const dispose = webCtx.webServer.register({
        kind: 'prefix',
        path: '/content-api',
        handler: workbench.handler,
        auth: 'anonymous',
      })
      return () => {
        try { if (typeof dispose === 'function') dispose() } catch { /* ignore */ }
      }
    })
    if (routeScope && typeof routeScope.dispose === 'function') cleanups.push(() => routeScope.dispose())
  } catch { /* degrade: no webServer */ }

  // Register agent tools when tools service is available (T5 fills createContentTools).
  try {
    const toolScope = ctx.inject(['tools'], (toolCtx) => {
      const disposeTools = registerContentTools(toolCtx, workbench.tools)
      return () => {
        try { disposeTools?.() } catch { /* ignore */ }
      }
    })
    if (toolScope && typeof toolScope.dispose === 'function') cleanups.push(() => toolScope.dispose())
  } catch { /* degrade: no tools service */ }

  if (typeof ctx.effect === 'function') ctx.effect(() => cleanup, 'personal-content-workbench: cleanup')
  return cleanup
}

export default { name, apply }
