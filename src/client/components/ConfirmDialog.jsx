import * as React from 'react'
import { pollJob } from '../api.js'
import { JobLog } from './JobLog.jsx'
import { Button, InlineNotice, Spinner, formatTime, publicationStatusLabel, usePcwUi } from '../ui.jsx'

export function ActionDialog({ action = 'action', title, message, confirmLabel = '确认', cancelLabel = '取消', danger = false, busy = false, onConfirm, onCancel }) {
  const dialogRef = React.useRef(null)
  const previousFocus = React.useRef(null)
  React.useEffect(() => {
    if (typeof document === 'undefined') return undefined
    previousFocus.current = document.activeElement
    const node = dialogRef.current
    const first = node ? node.querySelector('button') : null
    if (first && typeof first.focus === 'function') first.focus()
    return () => { const prev = previousFocus.current; if (prev && typeof prev.focus === 'function') prev.focus() }
  }, [])
  React.useEffect(() => {
    if (typeof document === 'undefined') return undefined
    const onKeyDown = (event) => {
      const node = dialogRef.current
      if (event.key === 'Escape' && !busy) { event.preventDefault(); if (typeof onCancel === 'function') onCancel(); return }
      if (event.key !== 'Tab' || !node) return
      const items = [...node.querySelectorAll('button, [href], input, select, textarea, [tabindex]:not([tabindex="-1"])')].filter((item) => !item.disabled)
      if (items.length === 0) return
      const firstItem = items[0]
      const lastItem = items[items.length - 1]
      if (event.shiftKey && document.activeElement === firstItem) { event.preventDefault(); lastItem.focus() }
      else if (!event.shiftKey && document.activeElement === lastItem) { event.preventDefault(); firstItem.focus() }
    }
    document.addEventListener('keydown', onKeyDown)
    return () => { document.removeEventListener('keydown', onKeyDown) }
  }, [busy, onCancel])
  if (!title) return null
  const titleId = 'pcw-action-dialog-title'
  const descId = 'pcw-action-dialog-desc'
  return (
    <div className="pcw-dialog-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget && !busy && typeof onCancel === 'function') onCancel() }}>
      <div className="pcw-dialog" role="dialog" aria-modal="true" aria-labelledby={titleId} aria-describedby={message ? descId : undefined} data-pcw-action-dialog={action} data-pcw-action={action} ref={dialogRef}>
        <h2 className="pcw-dialog-title" id={titleId}>{title}</h2>
        {message && <div className="pcw-muted" id={descId}>{message}</div>}
        <div className="pcw-dialog-actions">
          <Button variant="ghost" data-pcw-action-cancel="" disabled={busy} onClick={onCancel}>{cancelLabel}</Button>
          <Button variant={danger ? 'danger' : 'primary'} data-pcw-action-confirm="" loading={busy} onClick={onConfirm}>{confirmLabel}</Button>
        </div>
      </div>
    </div>
  )
}

export function ConfirmDialog({ api, publicationId, gate = 'A', open, onClose, onComplete, pollIntervalMs = 300 }) {
  const { notify } = usePcwUi()
  const [phase, setPhase] = React.useState('idle')
  const [challenge, setChallenge] = React.useState(null)
  const [job, setJob] = React.useState(null)
  const [publication, setPublication] = React.useState(null)
  const [error, setError] = React.useState(null)
  const dialogRef = React.useRef(null)
  const previousFocus = React.useRef(null)

  React.useEffect(() => {
    if (!open || !publicationId || !api) return undefined
    let alive = true
    setPhase('challenging')
    setChallenge(null)
    setJob(null)
    setError(null)
    setPublication(null)
    const call = gate === 'A' ? api.challengeGateA(publicationId) : api.challengeGateB(publicationId)
    call.then((response) => {
      if (!alive) return
      if (!response.ok) {
        setError(response)
        setPhase('error')
        return
      }
      setChallenge(response.data)
      setPhase('ready')
    })
    return () => { alive = false }
  }, [api, publicationId, gate, open])

  React.useEffect(() => {
    if (!open || typeof document === 'undefined') return undefined
    previousFocus.current = document.activeElement
    const node = dialogRef.current
    const focusable = node ? node.querySelector('[data-pcw-confirm-submit]') ?? node.querySelector('button') : null
    if (focusable && typeof focusable.focus === 'function') focusable.focus()
    const onKeyDown = (event) => {
      if (event.key === 'Escape') {
        if (phase !== 'polling' && phase !== 'confirming' && typeof onClose === 'function') onClose()
        return
      }
      if (event.key !== 'Tab' || !node) return
      const items = [...node.querySelectorAll('button, [href], input, select, textarea, [tabindex]:not([tabindex="-1"])')]
        .filter((item) => !item.disabled && item.getAttribute('aria-hidden') !== 'true')
      if (items.length === 0) return
      const first = items[0]
      const last = items[items.length - 1]
      if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last.focus() }
      else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus() }
    }
    document.addEventListener('keydown', onKeyDown)
    return () => {
      document.removeEventListener('keydown', onKeyDown)
      const previous = previousFocus.current
      if (previous && typeof previous.focus === 'function') previous.focus()
    }
  }, [open, phase, onClose])

  const confirm = async () => {
    if (!challenge?.token) return
    setPhase('confirming')
    setError(null)
    const confirmed = await api.confirmGate(publicationId, gate, challenge.token)
    if (!confirmed.ok) {
      setError(confirmed)
      setPhase('error')
      return
    }
    const nextJob = confirmed.data?.job ?? null
    setJob(nextJob)
    if (!nextJob?.id) {
      setPhase('done')
      if (typeof onComplete === 'function') onComplete({ job: null, publication: confirmed.data?.publication ?? null })
      return
    }
    setPhase('polling')
    const polled = await pollJob(nextJob.id, { api, intervalMs: pollIntervalMs, maxAttempts: 1200 })
    if (polled.status !== 'succeeded') {
      setError(polled.error ?? { message: '任务未成功完成，请查看任务日志。', code: polled.status })
      setJob(polled.job ?? nextJob)
      setPhase('failed')
      return
    }
    setJob(polled.job ?? nextJob)
    const latest = await api.getPublication(publicationId)
    const latestPublication = latest.ok ? latest.data : null
    setPublication(latestPublication)
    setPhase('done')
    notify(`Gate ${gate} 确认完成`, 'success')
    if (typeof onComplete === 'function') onComplete({ job: polled.job ?? nextJob, publication: latestPublication })
  }

  if (!open) return null
  const summary = challenge?.actionSummary || ''
  const target = challenge?.target ?? null
  const impact = challenge?.impact ?? { gate, publicationId, action: summary || (gate === 'B' ? '最终确认并执行发布' : '确认预检与站点同步'), note: '请核对确认摘要、目标与当前版本；确认后按 Gate 流程执行。' }
  const isGateB = gate === 'B'
  const titleId = 'pcw-confirm-title'
  const descId = 'pcw-confirm-desc'
  const busy = phase === 'confirming' || phase === 'polling'
  return (
    <div className="pcw-dialog-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget && !busy && typeof onClose === 'function') onClose() }}>
      <div
        className="pcw-dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={descId}
        data-pcw-confirm-dialog={gate}
        data-pcw-confirm-kind={gate}
        data-pcw-gate-dialog-status={phase}
        ref={dialogRef}
      >
        <h2 className="pcw-dialog-title" id={titleId}>{isGateB ? 'Gate B 最终确认' : 'Gate A 确认'}</h2>
        <div className="pcw-muted" id={descId}>
          {isGateB ? '发布前最后一次人工确认；确认后将执行发布任务。' : '确认预检结果与目标后进入站点发布确认流程。'}
        </div>
        {phase === 'challenging' && <Spinner label="正在获取确认摘要…" />}
        {error && <InlineNotice tone="danger" role="alert" data-pcw-confirm-error={error.code || ''}>{error.message || '确认流程失败'}</InlineNotice>}
        {challenge && (
          <div className="pcw-stack">
            <div className="pcw-alert pcw-alert-info" data-pcw-confirm-summary="">动作摘要：{summary}</div>
            {target && (
              <details className="pcw-details">
                <summary>查看目标</summary>
                <pre className="pcw-code" data-pcw-confirm-target="">{JSON.stringify(target, null, 2)}</pre>
              </details>
            )}
            {impact && (
              <details className="pcw-details">
                <summary>查看影响范围</summary>
                <pre className="pcw-code" data-pcw-confirm-impact="">{JSON.stringify(impact, null, 2)}</pre>
              </details>
            )}
            <div className="pcw-caption">摘要有效期至：{formatTime(challenge.expiresAt)}</div>
            {isGateB && (
              <InlineNotice tone="warn" data-pcw-confirm-warning="">Gate B 为不可逆发布前的最终确认，确认后将入队执行；请核对变更摘要。</InlineNotice>
            )}
          </div>
        )}
        <div className="pcw-dialog-actions">
          <Button variant="ghost" data-pcw-confirm-close="" onClick={onClose} disabled={busy}>关闭</Button>
          <Button
            variant={isGateB ? 'primary' : 'primary'}
            data-pcw-confirm-submit=""
            disabled={!challenge || phase === 'confirming' || phase === 'polling' || phase === 'done'}
            aria-busy={busy ? 'true' : undefined}
            data-pcw-busy={busy ? 'true' : undefined}
            onClick={confirm}
          >
            {phase === 'confirming' ? '确认中…' : phase === 'polling' ? '任务执行中…' : isGateB ? '确认 Gate B' : '确认 Gate A'}
          </Button>
        </div>
        {job?.id && <JobLog api={api} jobId={job.id} initialJob={job} />}
        {phase === 'done' && publication && (
          <InlineNotice tone="success" role="status" data-pcw-confirm-done="" data-pcw-success="">
            确认完成：发布记录状态 {publicationStatusLabel(publication.status)}{publication.targetUrl ? ` · ${publication.targetUrl}` : ''}
          </InlineNotice>
        )}
      </div>
    </div>
  )
}
