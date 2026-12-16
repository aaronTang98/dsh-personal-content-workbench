// /content-api trust fence: four handler-level checks + optional DSH connection.admit session check.
// Ref: contract §1.4 + §13.2.2 (use connection.admit; no legacy rejection API).
const LOOPBACK_HOSTNAMES = new Set(['127.0.0.1', 'localhost', '::1', '[::1]'])

function sendJson(res, status, payload, extraHeaders = {}) {
  const body = JSON.stringify(payload)
  res.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'cache-control': 'no-store',
    ...extraHeaders,
    'content-length': Buffer.byteLength(body),
  })
  res.end(body)
}

export { sendJson }

function parseHostHeader(host) {
  if (typeof host !== 'string' || host.trim() === '') return null
  try {
    return new URL(`http://${host.trim()}`)
  } catch {
    return null
  }
}

export function hostAllowed(hostHeader, allowedHosts = []) {
  const parsed = parseHostHeader(hostHeader)
  if (parsed === null) return false
  const hostname = parsed.hostname.toLowerCase()
  if (LOOPBACK_HOSTNAMES.has(hostname)) return true
  for (const item of allowedHosts ?? []) {
    if (typeof item !== 'string' || item.trim() === '') continue
    const entry = item.trim().toLowerCase()
    if (hostname === entry || parsed.host.toLowerCase() === entry) return true
  }
  return false
}

function sameOriginAsHost(candidate, hostHeader, allowedOrigins = []) {
  if (typeof candidate !== 'string' || candidate.trim() === '') return false
  let originUrl
  let hostUrl
  try {
    originUrl = new URL(candidate)
    hostUrl = parseHostHeader(hostHeader)
  } catch {
    return false
  }
  if (originUrl.protocol !== 'http:' && originUrl.protocol !== 'https:') return false
  if (hostUrl === null) return false
  if (originUrl.host.toLowerCase() === hostUrl.host.toLowerCase()) return true
  for (const item of allowedOrigins ?? []) {
    if (typeof item !== 'string' || item.trim() === '') continue
    try {
      const allowed = new URL(item)
      if (allowed.origin.toLowerCase() === originUrl.origin.toLowerCase()) return true
    } catch { /* ignore malformed configured origin */ }
  }
  return false
}

export function admissionFacts(req) {
  const headers = req.headers ?? {}
  const host = headers.host ?? 'localhost'
  const scheme = req.socket?.encrypted === true ? 'https' : 'http'
  let url
  try {
    url = new URL(req.url ?? '/', `${scheme}://${host}`).href
  } catch {
    url = `${scheme}://localhost/`
  }
  return { method: req.method ?? 'GET', headers, socket: req.socket, url }
}

export function checkTrustFence(req, { connection, allowedHosts = [], allowedOrigins = [], sessionChecker } = {}) {
  const method = (req.method ?? 'GET').toUpperCase()
  const host = req.headers?.host
  if (!hostAllowed(host, allowedHosts)) {
    return { status: 403, code: 'bad_origin', message: 'Host 不在允许的本机来源内' }
  }
  const secFetchSite = String(req.headers?.['sec-fetch-site'] ?? '').toLowerCase()
  if (secFetchSite === 'cross-site') {
    return { status: 403, code: 'bad_origin', message: '跨站请求被拒绝' }
  }
  const origin = req.headers?.origin
  const referer = req.headers?.referer
  if (method === 'GET' || method === 'HEAD') {
    if (typeof origin === 'string' && origin !== '' && !sameOriginAsHost(origin, host, allowedOrigins)) {
      return { status: 403, code: 'bad_origin', message: 'Origin 与请求 Host 不同源' }
    }
  } else {
    const candidate = typeof origin === 'string' && origin !== '' ? origin : referer
    if (!sameOriginAsHost(candidate, host, allowedOrigins)) {
      return { status: 403, code: 'bad_origin', message: 'Origin 与请求 Host 不同源' }
    }
    const contentType = String(req.headers?.['content-type'] ?? '').toLowerCase()
    if (!contentType.startsWith('application/json')) {
      return { status: 403, code: 'trust_fence', message: '写请求必须使用 application/json' }
    }
    if (String(req.headers?.['x-pcw'] ?? '') !== '1') {
      return { status: 403, code: 'trust_fence', message: '缺少 X-PCW: 1 请求头' }
    }
  }
  if (typeof sessionChecker === 'function') {
    let checked
    try {
      checked = sessionChecker(req)
    } catch {
      return { status: 403, code: 'trust_fence', message: '会话检查异常' }
    }
    if (checked === false) return { status: 401, code: 'unauthorized', message: '需要已登录的 DSH 浏览器会话' }
    if (checked && typeof checked === 'object' && checked.rejection !== undefined) {
      if (checked.rejection === 401) return { status: 401, code: 'unauthorized', message: '需要已登录的 DSH 浏览器会话' }
      if (checked.rejection !== null && checked.rejection !== undefined) return { status: 403, code: 'bad_origin', message: '宿主来源检查未通过' }
    }
  }
  if (connection && typeof connection.admit === 'function') {
    const facts = admissionFacts(req)
    try {
      if (typeof connection.isTrustedRequest === 'function' && connection.isTrustedRequest(facts) === false) {
        return { status: 403, code: 'bad_origin', message: '宿主来源检查未通过' }
      }
      const admission = connection.admit(facts)
      if (!admission || typeof admission !== 'object') {
        return { status: 403, code: 'trust_fence', message: '宿主会话检查未返回结论' }
      }
      if (admission.rejection !== undefined) {
        if (admission.rejection === 401) {
          return { status: 401, code: 'unauthorized', message: '需要已登录的 DSH 浏览器会话' }
        }
        return { status: 403, code: 'bad_origin', message: '宿主来源检查未通过' }
      }
      if (admission.peer?.principal?.kind !== 'owner') {
        return { status: 403, code: 'trust_fence', message: '会话身份不是 owner' }
      }
    } catch {
      return { status: 403, code: 'trust_fence', message: '宿主会话检查异常' }
    }
  }
  return null
}
