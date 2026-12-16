import { createError, normalizeError } from '../shared/errors.js'
import { RETRYABLE_PREPARE_JOB_TYPES } from '../shared/statuses.js'
import { JOB_TERMINAL_STATUSES } from './jobs.js'

function keyFor(articleId, channelId) {
  if (typeof articleId === 'string' && articleId.length > 0 && typeof channelId === 'string' && channelId.length > 0) {
    return `${articleId}::${channelId}`
  }
  return null
}

export function createQueueService({
  jobs,
  logging = null,
  clock,
  ids,
  queueConfig = {},
  config,
  secretsRegistry,
} = {}) {
  const cfg = queueConfig && Object.keys(queueConfig).length > 0 ? queueConfig : (config?.queue ?? config ?? {})
  const maxConcurrent = Number.isFinite(Number(cfg.maxConcurrent)) && Number(cfg.maxConcurrent) > 0 ? Number(cfg.maxConcurrent) : 2
  const jobTimeoutDefaults = cfg.jobTimeoutDefaults ?? {}
  const defaultTimeoutMs = Number.isFinite(Number(cfg.defaultTimeoutMs)) && Number(cfg.defaultTimeoutMs) > 0 ? Number(cfg.defaultTimeoutMs) : 300000
  const running = new Map()
  const runningKeys = new Set()
  const meta = new Map()
  const handlersByType = new Map()
  const waiters = new Map()
  const idleWaiters = new Set()
  let pumping = false
  let disposing = false

  const nowIso = () => (clock?.nowIso ? clock.nowIso() : new Date().toISOString())

  function makeLog(jobId) {
    return {
      path: logging?.logFilePath ? safeLogPath(jobId) : null,
      write: (text) => { try { logging?.append?.(jobId, text) } catch { /* ignore log write error */ } },
      line: (text) => { try { logging?.append?.(jobId, `${text}\n`) } catch { /* ignore log write error */ } },
    }
  }

  function safeLogPath(jobId) {
    try { return logging.logFilePath(jobId) } catch { return null }
  }

  async function invokeHook(hook, ...args) {
    if (typeof hook !== 'function') return
    try { await hook(...args) } catch { /* hooks must not break job state */ }
  }

  function registerHandler(type, handler) {
    if (typeof type !== 'string' || type.length === 0) throw createError('bad_request', 'handler type 必填', { field: 'type' })
    if (typeof handler !== 'function') throw createError('bad_request', 'handler 必须是函数', { field: 'handler' })
    handlersByType.set(type, handler)
    return () => { if (handlersByType.get(type) === handler) handlersByType.delete(type) }
  }

  function hasActive() {
    return running.size > 0 || jobs.countByStatuses(['queued', 'running']) > 0
  }

  function notifyIdle() {
    if (hasActive()) return
    for (const resolve of idleWaiters) resolve()
    idleWaiters.clear()
  }

  function resolveWaitersFor(id) {
    const set = waiters.get(id)
    if (!set || set.size === 0) return
    waiters.delete(id)
    let dto = null
    try { dto = jobs.get(id) } catch { dto = null }
    for (const resolve of set) resolve(dto)
  }

  function notifyWaiters(id, dto) {
    const set = waiters.get(id)
    if (!set || set.size === 0) return
    waiters.delete(id)
    for (const resolve of set) resolve(dto)
  }

  function pump() {
    if (disposing || pumping) return
    pumping = true
    try {
      while (running.size < maxConcurrent) {
        const queued = jobs.listQueuedRows()
        let chosen = null
        for (const row of queued) {
          const info = meta.get(row.id)
          const key = info?.key ?? null
          if (key && runningKeys.has(key)) continue
          chosen = row
          break
        }
        if (!chosen) break
        startJob(chosen)
      }
    } finally {
      pumping = false
      notifyIdle()
    }
  }

  function startJob(row) {
    const info = meta.get(row.id) ?? { handler: handlersByType.get(row.type) ?? null, key: null, timeoutMs: jobTimeoutDefaults[row.type] ?? defaultTimeoutMs, actor: undefined, hooks: {} }
    let started
    try {
      started = jobs.markStarted(row.id, { actor: info.actor })
    } catch {
      meta.delete(row.id)
      return
    }
    const log = makeLog(row.id)
    const controller = new AbortController()
    if (info.key) runningKeys.add(info.key)
    const entry = { key: info.key ?? null, controller, promise: null }
    running.set(row.id, entry)
    log.line(`[job] started ${row.type} at ${nowIso()}`)
    entry.promise = runJob(row.id, started, info, controller, log)
      .catch(() => {})
      .finally(() => {
        running.delete(row.id)
        if (entry.key) runningKeys.delete(entry.key)
        meta.delete(row.id)
        resolveWaitersFor(row.id)
        pump()
        notifyIdle()
      })
  }

  async function runJob(jobId, jobDto, info, controller, log) {
    const handler = info.handler ?? handlersByType.get(jobDto.type) ?? null
    if (typeof handler !== 'function') {
      log.line('[job] failed: no handler registered')
      if (!disposing) {
        try {
          const failed = jobs.markFailed(jobId, createError('job_failed', '未注册该类型 job handler'), { actor: info.actor })
          await invokeHook(info.hooks?.onFailed, failed, createError('job_failed', '未注册该类型 job handler'), { timedOut: false, cancelled: false })
        } catch { /* ignore */ }
      }
      return
    }
    const timeoutMs = Number.isFinite(Number(info.timeoutMs)) && Number(info.timeoutMs) > 0 ? Number(info.timeoutMs) : 0
    const timeoutSignal = timeoutMs > 0 ? AbortSignal.timeout(timeoutMs) : null
    const combined = timeoutSignal ? (typeof AbortSignal.any === 'function' ? AbortSignal.any([controller.signal, timeoutSignal]) : timeoutSignal) : controller.signal
    let onAbort = null
    const abortPromise = new Promise((resolve) => {
      onAbort = () => resolve({ aborted: true, timedOut: Boolean(timeoutSignal?.aborted) })
      if (combined.aborted) onAbort()
      else combined.addEventListener('abort', onAbort, { once: true })
    })
    let outcome
    try {
      const handlerPromise = Promise.resolve().then(() => handler({
        job: jobDto,
        payload: jobDto.payload,
        signal: combined,
        log,
        timeoutMs,
      }))
      handlerPromise.catch(() => {})
      outcome = await Promise.race([handlerPromise.then((value) => ({ value })), abortPromise])
    } catch (error) {
      outcome = { error }
    }
    try { combined.removeEventListener('abort', onAbort) } catch { /* ignore */ }
    if (disposing) return
    try {
      if (outcome?.aborted) {
        if (outcome.timedOut) {
          if (!controller.signal.aborted) controller.abort()
          log.line(`[job] timeout after ${timeoutMs}ms`)
          const timeoutError = createError('job_timeout', `任务超时（${timeoutMs}ms）`)
          const failedJob = jobs.markFailed(jobId, timeoutError, {
            result: { timedOut: true }, code: 'job_timeout', timedOut: true, actor: info.actor,
          })
          await invokeHook(info.hooks?.onFailed, failedJob, timeoutError, { timedOut: true, cancelled: false })
        } else {
          log.line('[job] cancelled')
          const cancelledJob = jobs.markCancelled(jobId, 'cancelled', { actor: info.actor })
          await invokeHook(info.hooks?.onCancelled, cancelledJob)
        }
      } else if (outcome?.error) {
        const appError = normalizeError(outcome.error, 'job_failed')
        log.line(`[job] failed: ${appError.message}`)
        const failedJob = jobs.markFailed(jobId, appError, { actor: info.actor })
        await invokeHook(info.hooks?.onFailed, failedJob, appError, { timedOut: false, cancelled: false })
      } else {
        log.line('[job] succeeded')
        const succeededJob = jobs.markSucceeded(jobId, outcome?.value ?? null, { actor: info.actor })
        await invokeHook(info.hooks?.onSucceeded, succeededJob)
      }
    } catch {
      // If DB was closed or job row vanished during shutdown, nothing more can be persisted.
    }
  }

  function enqueue(args = {}) {
    if (!args || typeof args !== 'object') throw createError('bad_request', 'enqueue 参数必须是对象')
    if (typeof args.type !== 'string' || args.type.trim().length === 0) throw createError('bad_request', 'job type 必填', { field: 'type' })
    if (args.idempotencyKey) {
      const existing = jobs.findByKey(args.idempotencyKey)
      if (existing && !JOB_TERMINAL_STATUSES.includes(existing.status)) return existing
    }
    const handler = typeof args.handler === 'function' ? args.handler : (handlersByType.get(args.type) ?? null)
    const timeoutMs = Number.isFinite(Number(args.timeoutMs)) && Number(args.timeoutMs) > 0
      ? Number(args.timeoutMs)
      : (Number.isFinite(Number(jobTimeoutDefaults[args.type])) ? Number(jobTimeoutDefaults[args.type]) : defaultTimeoutMs)
    const record = jobs.createRecord({
      type: args.type,
      payload: args.payload ?? {},
      articleId: args.articleId ?? null,
      publicationId: args.publicationId ?? null,
      idempotencyKey: args.idempotencyKey ?? null,
      actor: args.actor,
    })
    meta.set(record.id, {
      handler,
      key: keyFor(args.articleId ?? null, args.channelId ?? null),
      timeoutMs,
      articleId: args.articleId ?? null,
      channelId: args.channelId ?? null,
      actor: args.actor,
      hooks: args.hooks && typeof args.hooks === 'object' ? args.hooks : {},
    })
    pump()
    return record
  }

  function waitForJob(id) {
    const row = jobs.getRow(id)
    if (!row) throw createError('not_found', `job 不存在：${String(id)}`, { jobId: id })
    if (JOB_TERMINAL_STATUSES.includes(row.status)) return Promise.resolve(jobs.get(id))
    return new Promise((resolve) => {
      const set = waiters.get(id) ?? new Set()
      set.add(resolve)
      waiters.set(id, set)
      // If the job finished between the status check and waiter registration, resolve immediately.
      const latest = jobs.getRow(id)
      if (latest && JOB_TERMINAL_STATUSES.includes(latest.status)) {
        resolveWaitersFor(id)
      }
    })
  }

  function waitForIdle() {
    if (!hasActive()) return Promise.resolve()
    return new Promise((resolve) => { idleWaiters.add(resolve) })
  }

  async function cancel(jobId, reason = 'cancelled') {
    const row = jobs.getRow(jobId)
    if (!row) throw createError('not_found', `job 不存在：${String(jobId)}`, { jobId })
    if (JOB_TERMINAL_STATUSES.includes(row.status)) {
      throw createError('invalid_state_transition', `job 已结束，无法取消：${row.status}`, { jobId, status: row.status })
    }
    const info = meta.get(jobId)
    if (row.status === 'queued') {
      meta.delete(jobId)
      const cancelled = jobs.markCancelled(jobId, reason, { actor: info?.actor })
      await invokeHook(info?.hooks?.onCancelled, cancelled)
      resolveWaitersFor(jobId)
      notifyIdle()
      return cancelled
    }
    const entry = running.get(jobId)
    if (!entry) {
      const cancelled = jobs.markCancelled(jobId, reason, { actor: info?.actor })
      resolveWaitersFor(jobId)
      notifyIdle()
      return cancelled
    }
    entry.controller.abort()
    return waitForJob(jobId)
  }

  async function retryPrepare(jobId, options = {}) {
    const original = jobs.get(jobId)
    if (!RETRYABLE_PREPARE_JOB_TYPES.includes(original.type)) {
      throw createError('not_retryable', `该 job 类型不可手动重试：${original.type}`, { jobId, type: original.type })
    }
    if (!['failed', 'interrupted', 'cancelled'].includes(original.status)) {
      throw createError('invalid_state_transition', `仅失败/中断/取消的 job 可重试（当前 ${original.status}）`, { jobId, status: original.status })
    }
    return enqueue({
      type: original.type,
      payload: original.payload,
      articleId: original.articleId,
      channelId: options.channelId ?? original.payload?.channelId ?? null,
      publicationId: original.publicationId,
      idempotencyKey: options.idempotencyKey,
      timeoutMs: options.timeoutMs,
      handler: options.handler,
      actor: options.actor,
      hooks: options.hooks,
    })
  }

  function recoverInterrupted(options = {}) {
    return jobs.recoverInterrupted(options)
  }

  function dispose() {
    if (disposing) return
    disposing = true
    const queued = jobs.listQueuedRows()
    for (const row of queued) {
      meta.delete(row.id)
      try { jobs.markInterrupted(row.id, { previousStatus: 'queued', reason: 'host shutdown' }) } catch { /* ignore */ }
      resolveWaitersFor(row.id)
    }
    for (const [id, entry] of running) {
      try { entry.controller.abort() } catch { /* ignore */ }
      try { jobs.markInterrupted(id, { previousStatus: 'running', reason: 'host shutdown' }) } catch { /* ignore */ }
      resolveWaitersFor(id)
    }
    running.clear()
    runningKeys.clear()
    meta.clear()
    for (const resolve of idleWaiters) resolve()
    idleWaiters.clear()
  }

  const service = {
    maxConcurrent,
    jobTimeoutDefaults,
    defaultTimeoutMs,
    enqueue,
    registerHandler,
    cancel,
    retryPrepare,
    waitForJob,
    waitForIdle,
    recoverInterrupted,
    dispose,
    get runningCount() { return running.size },
    get queuedCount() { return jobs.countByStatuses(['queued']) },
    get isDisposed() { return disposing },
  }
  return service
}
