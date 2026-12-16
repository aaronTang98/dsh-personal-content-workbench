// T6 Client API helper: same-origin fetch, If-None-Match/304, error normalization and polling.
// Pure browser module (no Node APIs); React components import it and tests inject fetchImpl/schedule.
export const API_BASE = '/content-api'
export const TERMINAL_JOB_STATUSES = ['succeeded', 'failed', 'cancelled', 'interrupted']

const STATUS_FALLBACK_CODES = {
  400: 'bad_request',
  401: 'unauthorized',
  403: 'trust_fence',
  404: 'not_found',
  405: 'method_not_allowed',
  409: 'conflict',
  410: 'confirm_invalid',
  422: 'preflight_failed',
  429: 'busy',
  500: 'internal',
  502: 'external_http',
  503: 'migration_failed',
  504: 'external_timeout',
}

export function errorMessageZh(error) {
  const code = error?.code || STATUS_FALLBACK_CODES[error?.status] || ''
  switch (code) {
    case 'conflict': return '数据已被修改，请刷新后重试。'
    case 'invalid_state_transition': return '当前状态不允许该操作。'
    case 'review_blocked': return '审校或预检存在阻断项，暂不能进入就绪。'
    case 'preview_required': return '需要先完成当前版本的站点预览。'
    case 'capability_unavailable': return '该渠道当前不支持此操作，请使用导出/人工回填。'
    case 'credential_missing': return '尚未配置语雀凭证，请先完成凭证配置。'
    case 'unknown_credential_key': return '不支持的凭证类型。'
    case 'confirm_invalid': return '确认已过期、已使用或已失效，请重新获取确认摘要。'
    case 'confirm_digest_mismatch': return '确认内容已发生变化，请重新获取确认摘要后再确认。'
    case 'preflight_failed': return '预检未通过，请先处理阻断项后再继续。'
    case 'not_retryable': return '该任务不可重试。'
    case 'migration_failed': return '数据库不可用（启动或迁移失败），请检查数据目录。'
    case 'unauthorized': return '需要先登录工作台会话。'
    case 'trust_fence':
    case 'bad_origin': return '请求来源校验未通过。'
    case 'not_found': return '未找到对应资源。'
    case 'bad_request': return '请求参数不合法，请检查输入。'
    case 'busy': return '当前任务繁忙，请稍后重试。'
    case 'external_auth': return '语雀授权失败，请检查凭证是否有效。'
    case 'external_timeout': return '外部请求超时，请稍后重试。'
    case 'external_http': return '外部请求失败，请稍后重试。'
    case 'job_timeout': return '任务执行超时，请查看任务日志。'
    case 'network_error': return '网络请求失败，请确认本地宿主正在运行。'
    case 'internal': return '服务内部错误，请稍后重试。'
    default:
      if (error?.status === 409) return '操作冲突，请刷新后重试。'
      if (error?.status === 410) return '确认已过期或已失效，请重新获取确认摘要。'
      if (error?.status === 422) return '预检未通过，请先处理阻断项。'
      if (error?.status === 401) return '需要先登录工作台会话。'
      if (error?.status === 403) return '请求来源校验未通过。'
      if (error?.status === 404) return '未找到对应资源。'
      if (error?.status === 400) return '请求参数不合法，请检查输入。'
      return '操作失败，请稍后重试。'
  }
}

export function normalizeApiError({ status = 0, json = null, etag = null } = {}) {
  const code = (json && typeof json.code === 'string' && json.code) || STATUS_FALLBACK_CODES[status] || 'internal'
  return {
    ok: false,
    status,
    code,
    message: errorMessageZh({ code, status }),
    details: json && json.details !== undefined ? json.details : undefined,
    etag: etag ?? null,
    raw: json ?? null,
  }
}

function headerGet(headers, name) {
  if (!headers) return null
  if (typeof headers.get === 'function') return headers.get(name)
  const lower = name.toLowerCase()
  for (const key of Object.keys(headers)) if (key.toLowerCase() === lower) return headers[key]
  return null
}

export function createContentApi({ baseUrl = API_BASE, fetchImpl, origin = null, credentials = 'same-origin' } = {}) {
  const doFetch = fetchImpl ?? ((...args) => globalThis.fetch(...args))

  async function request(method, subpath, { body, ifNoneMatch, headers = {} } = {}) {
    const verb = String(method || 'GET').toUpperCase()
    const requestHeaders = { accept: 'application/json', ...headers }
    if (verb === 'GET' || verb === 'HEAD') {
      if (ifNoneMatch) requestHeaders['if-none-match'] = ifNoneMatch
    } else {
      requestHeaders['content-type'] = 'application/json'
      requestHeaders['X-PCW'] = '1'
      if (origin) requestHeaders.origin = origin
    }
    const init = { method: verb, headers: requestHeaders, credentials, cache: 'no-store' }
    if (verb !== 'GET' && verb !== 'HEAD' && body !== undefined) init.body = JSON.stringify(body)
    let response
    try {
      response = await doFetch(`${origin ?? ''}${baseUrl}${subpath}`, init)
    } catch (error) {
      return {
        ok: false,
        status: 0,
        code: 'network_error',
        message: errorMessageZh({ code: 'network_error', status: 0 }),
        details: { cause: String(error?.message ?? error) },
        etag: null,
        raw: null,
      }
    }
    const etag = headerGet(response.headers, 'etag')
    if (response.status === 304) {
      return { ok: true, status: 304, notModified: true, etag, data: null, revision: null, json: null }
    }
    let json = null
    try { json = await response.json() } catch { json = null }
    if (!response.ok || !json || json.ok !== true) {
      return normalizeApiError({ status: response.status, json, etag })
    }
    return {
      ok: true,
      status: response.status,
      notModified: false,
      etag,
      data: json.data === undefined ? null : json.data,
      revision: json.revision ?? null,
      json,
    }
  }

  const encode = (value) => encodeURIComponent(String(value))
  return {
    request,
    getState({ ifNoneMatch } = {}) { return request('GET', '/state', { ifNoneMatch }) },
    ping() { return request('GET', '/ping') },
    getArticle(id) { return request('GET', `/articles/${encode(id)}`) },
    getPublication(id) { return request('GET', `/publications/${encode(id)}`) },
    getJob(id) { return request('GET', `/jobs/${encode(id)}`) },
    getJobLog(id, { offset, limit } = {}) {
      const qs = []
      if (Number.isInteger(offset)) qs.push(`offset=${offset}`)
      if (Number.isInteger(limit)) qs.push(`limit=${limit}`)
      return request('GET', `/jobs/${encode(id)}/log${qs.length ? `?${qs.join('&')}` : ''}`)
    },
    getBackups() { return request('GET', '/backups') },
    createIdea(payload) { return request('POST', '/ideas', { body: payload }) },
    updateArticle(id, payload) { return request('POST', `/articles/${encode(id)}`, { body: payload }) },
    updateArticleStatus(id, payload) { return request('POST', `/articles/${encode(id)}/status`, { body: payload }) },
    preflightArticle(id, payload = {}) { return request('POST', `/articles/${encode(id)}/preflight`, { body: payload }) },
    prepareArticle(id, payload) { return request('POST', `/articles/${encode(id)}/prepare`, { body: payload }) },
    reviewArticle(id, payload) { return request('POST', `/articles/${encode(id)}/review`, { body: payload }) },
    requestPublication(payload) { return request('POST', '/publications/request', { body: payload }) },
    challengeGateA(publicationId) { return request('POST', `/publications/${encode(publicationId)}/gate-a-challenge`, { body: {} }) },
    challengeGateB(publicationId) { return request('POST', `/publications/${encode(publicationId)}/gate-b-challenge`, { body: {} }) },
    confirmGate(publicationId, gate, token) { return request('POST', `/publications/${encode(publicationId)}/confirm`, { body: { gate, token } }) },
    cancelPublication(publicationId, reason) { return request('POST', `/publications/${encode(publicationId)}/cancel`, { body: reason ? { reason } : {} }) },
    verifyPublication(publicationId) { return request('POST', `/publications/${encode(publicationId)}/verify`, { body: {} }) },
    markPublished(payload) { return request('POST', '/publications/mark-published', { body: payload }) },
    addArticleLink(articleId, payload) { return request('POST', `/articles/${encode(articleId)}/links`, { body: payload }) },
    deleteLink(linkId) { return request('POST', `/links/${encode(linkId)}/delete`, { body: {} }) },
    createTask(payload) { return request('POST', '/tasks', { body: payload }) },
    updateTask(taskId, payload) { return request('POST', `/tasks/${encode(taskId)}`, { body: payload }) },
  }
}

export function createPoller({
  poll,
  intervalMs = 2500,
  schedule = (fn, ms) => globalThis.setTimeout(fn, ms),
  cancel = (handle) => globalThis.clearTimeout(handle),
  onResult,
  onError,
  immediate = true,
} = {}) {
  let stopped = false
  let handle = null
  let inFlight = false
  const scheduleNext = () => {
    if (stopped) return
    handle = schedule(() => { tick() }, intervalMs)
  }
  const tick = async () => {
    if (stopped || inFlight) return
    inFlight = true
    try {
      const result = await poll()
      if (!stopped && typeof onResult === 'function') onResult(result)
    } catch (error) {
      if (!stopped && typeof onError === 'function') onError(error)
    } finally {
      inFlight = false
      scheduleNext()
    }
  }
  return {
    start() {
      if (stopped) return
      if (immediate) tick()
      else handle = schedule(() => { tick() }, intervalMs)
    },
    stop() {
      stopped = true
      if (handle !== null) {
        try { cancel(handle) } catch { /* ignore */ }
        handle = null
      }
    },
    tick,
    isStopped: () => stopped,
  }
}

function defaultSleep(ms) {
  return new Promise((resolve) => { globalThis.setTimeout(resolve, ms) })
}

export async function pollJob(jobId, { api, intervalMs = 500, maxAttempts = 1200, sleep = defaultSleep, onUpdate } = {}) {
  let last = null
  for (let attempt = 0; attempt < maxAttempts; attempt += 1) {
    const response = await api.getJob(jobId)
    if (!response.ok) return { status: 'error', job: last, error: response }
    last = response.data
    if (typeof onUpdate === 'function') onUpdate(last)
    if (TERMINAL_JOB_STATUSES.includes(last?.status)) return { status: last.status, job: last, error: null }
    if (attempt < maxAttempts - 1) await sleep(intervalMs)
  }
  return { status: 'timeout', job: last, error: normalizeApiError({ status: 504, json: { code: 'external_timeout', message: 'job poll timeout' } }) }
}

export async function executeGateConfirm({
  api,
  publicationId,
  gate,
  onChallenge,
  onConfirmed,
  onJobUpdate,
  intervalMs = 300,
  maxAttempts = 1200,
  sleep,
} = {}) {
  const challenge = gate === 'A' ? await api.challengeGateA(publicationId) : await api.challengeGateB(publicationId)
  if (!challenge.ok) return { ok: false, stage: 'challenge', error: challenge, challenge: null, confirmed: null, job: null, publication: null }
  if (typeof onChallenge === 'function') onChallenge(challenge.data)
  const confirmed = await api.confirmGate(publicationId, gate, challenge.data.token)
  if (!confirmed.ok) return { ok: false, stage: 'confirm', error: confirmed, challenge: challenge.data, confirmed: null, job: null, publication: null }
  if (typeof onConfirmed === 'function') onConfirmed(confirmed.data)
  const job = confirmed.data?.job ?? null
  if (!job || !job.id) {
    return { ok: true, stage: 'confirmed', error: null, challenge: challenge.data, confirmed: confirmed.data, job: null, publication: confirmed.data?.publication ?? null }
  }
  const polled = await pollJob(job.id, { api, intervalMs, maxAttempts, sleep, onUpdate: onJobUpdate })
  const publication = await api.getPublication(publicationId)
  const ok = polled.status === 'succeeded'
  return {
    ok,
    stage: 'poll',
    error: ok ? null : (polled.error ?? normalizeApiError({ status: 500, json: { code: 'internal', message: `job ${job.id} ended ${polled.status}` } })),
    challenge: challenge.data,
    confirmed: confirmed.data,
    job: polled.job ?? job,
    publication: publication.ok ? publication.data : null,
  }
}
