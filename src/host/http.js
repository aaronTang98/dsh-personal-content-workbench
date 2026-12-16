// /content-api HTTP handler (contract §3.1/§3.2/§13.2): trust fence, JSON envelope,
// ETag/304, camelCase-only responses, raw artifact file responses.
import fs from 'node:fs'
import { checkTrustFence, sendJson } from './trust.js'
import { createRouter } from './routes/index.js'
import { normalizeError } from './shared/errors.js'
import { stripSnakeKeys } from './routes/helpers.js'

const MAX_BODY_BYTES = 2 * 1024 * 1024

function readBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = []
    let size = 0
    req.on('data', (chunk) => {
      size += chunk.length
      if (size > MAX_BODY_BYTES) {
        reject(Object.assign(new Error('请求体过大'), { code: 'bad_request', status: 400 }))
        try { req.destroy() } catch { /* ignore */ }
        return
      }
      chunks.push(chunk)
    })
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')))
    req.on('error', reject)
  })
}

function errorPayload(error) {
  const appError = normalizeError(error)
  const payload = { ok: false, code: appError.code, message: appError.message }
  if (appError.details !== undefined) payload.details = stripSnakeKeys(appError.details)
  return { status: appError.status ?? 500, payload, loggable: (appError.status ?? 500) >= 500 }
}

export function createContentApiHandler({ services, config } = {}) {
  const cfg = config ?? services?.config ?? {}
  const router = createRouter({ services, config: cfg })

  return async function contentApiHandler(req, res) {
    try {
      let parsedUrl
      try {
        parsedUrl = new URL(req.url ?? '/', 'http://pcw.local')
      } catch {
        sendJson(res, 400, { ok: false, code: 'bad_request', message: '非法请求地址' })
        return
      }
      const pathname = parsedUrl.pathname
      if (pathname !== '/content-api' && !pathname.startsWith('/content-api/')) {
        sendJson(res, 404, { ok: false, code: 'not_found', message: '接口不存在' })
        return
      }
      let connection
      try { connection = services?.getConnection?.() } catch { connection = undefined }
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
      const subpath = pathname === '/content-api' ? '/' : pathname.slice('/content-api'.length)
      const query = parsedUrl.searchParams
      let body
      if (method !== 'GET' && method !== 'HEAD') {
        let raw = ''
        try { raw = await readBody(req) } catch (error) {
          const info = errorPayload(error)
          sendJson(res, info.status, info.payload)
          return
        }
        if (raw.trim().length > 0) {
          try {
            body = JSON.parse(raw)
          } catch {
            sendJson(res, 400, { ok: false, code: 'bad_request', message: '请求体不是合法 JSON' })
            return
          }
          if (body === null || typeof body !== 'object' || Array.isArray(body)) {
            sendJson(res, 400, { ok: false, code: 'bad_request', message: '请求体必须是 JSON 对象' })
            return
          }
        } else {
          body = {}
        }
      }
      const matched = router.dispatch({ method, path: subpath, req, query, body })
      if (!matched.matched) {
        if (matched.methodNotAllowed) {
          sendJson(res, 405, { ok: false, code: 'method_not_allowed', message: `不支持的方法：${method} ${pathname}`, details: { allowed: matched.allowed } })
        } else {
          sendJson(res, 404, { ok: false, code: 'not_found', message: `没有这个接口：${method} ${pathname}` })
        }
        return
      }
      let outcome
      try {
        outcome = await matched.handler(matched.ctx)
      } catch (error) {
        const info = errorPayload(error)
        if (info.loggable) { try { console.error('[personal-content-workbench] route error', error?.message ?? error) } catch { /* ignore */ } }
        if (!res.headersSent) sendJson(res, info.status, info.payload)
        return
      }
      const revision = services.db.getRevision()
      if (outcome && outcome.__pcwFile) {
        const file = outcome.__pcwFile
        let data
        try { data = fs.readFileSync(file.path) } catch { sendJson(res, 404, { ok: false, code: 'not_found', message: '产物文件不存在' }); return }
        res.writeHead(200, {
          'content-type': file.mime,
          'content-length': data.length,
          'cache-control': 'no-store',
          'content-disposition': `inline; filename="${String(file.fileName ?? 'artifact').replace(/["\r\n]/g, '_')}"`,
        })
        res.end(data)
        return
      }
      if (outcome && outcome.__pcwResponse) {
        const headers = outcome.headers ?? {}
        if (outcome.status === 304) {
          res.writeHead(304, { 'cache-control': 'no-store', ...headers })
          res.end()
          return
        }
        const payload = outcome.body !== undefined
          ? outcome.body
          : { ok: true, data: stripSnakeKeys(outcome.data ?? null), revision }
        sendJson(res, outcome.status ?? 200, payload, { ETag: `W/"${revision}"`, ...headers })
        return
      }
      sendJson(res, 200, { ok: true, data: stripSnakeKeys(outcome ?? null), revision }, { ETag: `W/"${revision}"` })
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
