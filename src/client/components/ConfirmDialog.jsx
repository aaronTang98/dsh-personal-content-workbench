import * as React from 'react'
import { pollJob } from '../api.js'
import { JobLog } from './JobLog.jsx'

export function ConfirmDialog({ api, publicationId, gate = 'A', open, onClose, onComplete, pollIntervalMs = 300 }) {
  const [phase, setPhase] = React.useState('idle')
  const [challenge, setChallenge] = React.useState(null)
  const [job, setJob] = React.useState(null)
  const [publication, setPublication] = React.useState(null)
  const [error, setError] = React.useState(null)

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
    if (typeof onComplete === 'function') onComplete({ job: polled.job ?? nextJob, publication: latestPublication })
  }

  if (!open) return null
  const summary = challenge?.actionSummary || ''
  const target = challenge?.target ?? null
  const impact = challenge?.impact ?? null
  const isGateB = gate === 'B'
  return (
    <div role="dialog" aria-modal="true" data-pcw-confirm-dialog={gate} style={{ border: '1px solid var(--dsw-alias-border-secondary, rgba(128,128,128,0.4))', borderRadius: 10, padding: 14, background: 'var(--dsw-alias-bg-primary, transparent)', display: 'flex', flexDirection: 'column', gap: 8 }}>
      <strong style={{ fontSize: 14 }}>{isGateB ? 'Gate B 最终确认' : 'Gate A 确认'}</strong>
      {phase === 'challenging' && <div style={{ fontSize: 12 }}>正在获取确认摘要…</div>}
      {error && <div role="alert" data-pcw-confirm-error={error.code || ''} style={{ color: 'var(--dsw-alias-label-danger, #c44)', fontSize: 12 }}>{error.message || '确认流程失败'}</div>}
      {challenge && (
        <div style={{ fontSize: 12, display: 'flex', flexDirection: 'column', gap: 6 }}>
          <div data-pcw-confirm-summary="">动作摘要：{summary}</div>
          {target && <pre data-pcw-confirm-target="" style={{ margin: 0, fontSize: 11, whiteSpace: 'pre-wrap' }}>{JSON.stringify(target, null, 2)}</pre>}
          {impact && <pre data-pcw-confirm-impact="" style={{ margin: 0, fontSize: 11, whiteSpace: 'pre-wrap' }}>{JSON.stringify(impact, null, 2)}</pre>}
          <div>摘要有效期至：{new Date(challenge.expiresAt).toLocaleString()}</div>
          {isGateB && <div data-pcw-confirm-warning="">Gate B 为不可逆发布前的最终确认，确认后将入队执行；请核对变更摘要。</div>}
        </div>
      )}
      <div style={{ display: 'flex', gap: 8 }}>
        <button type="button" data-pcw-confirm-submit="" disabled={!challenge || phase === 'confirming' || phase === 'polling' || phase === 'done'} onClick={confirm}>
          {phase === 'confirming' ? '确认中…' : phase === 'polling' ? '任务执行中…' : isGateB ? '确认 Gate B' : '确认 Gate A'}
        </button>
        <button type="button" data-pcw-confirm-close="" onClick={onClose} disabled={phase === 'polling' || phase === 'confirming'}>关闭</button>
      </div>
      {job?.id && <JobLog api={api} jobId={job.id} initialJob={job} />}
      {phase === 'done' && publication && (
        <div data-pcw-confirm-done="" style={{ fontSize: 12 }}>确认完成：发布记录状态 {publication.status}{publication.targetUrl ? ` · ${publication.targetUrl}` : ''}</div>
      )}
    </div>
  )
}
