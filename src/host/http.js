// Minimal /content-api HTTP handler skeleton for T1: trust fence + ping + JSON error envelopes.
// Business routes are added in T5.
import { checkTrustFence, sendJson } from './trust.js'

export function createContentApiHandler({ services, config } = {}) {
  return async function contentApiHandler(req, res) {
    try {
      const cfg = config ?? services?.config ?? {}
      let pathname
      try {
        pathname = new URL(req.url ?? '/', 'http://pcw.local').pathname
      } catch {
        sendJson(res, 400, { ok: false, code: 'bad_request', message: '非法请求地址' })
        return
      }
      if (pathname !== '/content-api' && !pathname.startsWith('/content-api/')) {
        sendJson(res, 404, { ok: false, code: 'not_found', message: '接口不存在' })
        return
      }
      let connection
      try {
        connection = services?.getConnection?.()
      } catch {
        connection = undefined
      }
      const denied = checkTrustFence(req, {
        connection,
        allowedHosts: cfg.trust?.allowedHosts ?? [],
        allowedOrigins: cfg.trust?.allowedOrigins ?? [],
        sessionChecker: services?.sessionChecker ?? cfg.trust?.sessionChecker,
      })
      if (denied !== null) {
        sendJson(res, denied.status, { ok: false, code: denied.code, message: denied.message })
        return
      }
      if (services?.initError || !services?.db) {
        sendJson(res, 503, { ok: false, code: 'migration_failed', message: '数据库不可用（启动或迁移失败）' })
        return
      }
      const method = (req.method ?? 'GET').toUpperCase()
      if (pathname === '/content-api/ping') {
        if (method !== 'GET') {
          sendJson(res, 405, { ok: false, code: 'method_not_allowed', message: '仅支持 GET' })
          return
        }
        sendJson(res, 200, {
          ok: true,
          data: {
            pong: true,
            plugin: 'personal-content-workbench',
            version: cfg.appVersion ?? '0.1.0',
            time: services.clock.nowIso(),
          },
          revision: services.db.getRevision(),
        })
        return
      }
      sendJson(res, 404, { ok: false, code: 'not_found', message: `没有这个接口：${method} ${pathname}` })
    } catch (error) {
      try { console.error('[personal-content-workbench] handler error', error?.message ?? error) } catch { /* ignore */ }
      if (res.headersSent) {
        try { res.end() } catch { /* ignore */ }
        return
      }
      sendJson(res, 500, { ok: false, code: 'internal', message: '服务内部错误' })
    }
  }
}
