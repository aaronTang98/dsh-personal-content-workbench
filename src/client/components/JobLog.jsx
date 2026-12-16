import * as React from 'react'

export function JobLog({ api, jobId, initialJob = null }) {
  const [job, setJob] = React.useState(initialJob)
  const [log, setLog] = React.useState(null)
  const [error, setError] = React.useState(null)
  const [loading, setLoading] = React.useState(false)

  const load = React.useCallback(async () => {
    if (!api || !jobId) return
    setLoading(true)
    setError(null)
    const nextJob = await api.getJob(jobId)
    if (!nextJob.ok) {
      setError(nextJob)
      setLoading(false)
      return
    }
    setJob(nextJob.data)
    const nextLog = await api.getJobLog(jobId, { offset: 0 })
    if (!nextLog.ok) setError(nextLog)
    else setLog(nextLog.data)
    setLoading(false)
  }, [api, jobId])

  React.useEffect(() => { load() }, [load])

  return (
    <div data-pcw-job-log={jobId ?? ''} style={{ border: '1px solid var(--dsw-alias-border-secondary, rgba(128,128,128,0.3))', borderRadius: 8, padding: 10, fontSize: 12 }}>
      <div style={{ display: 'flex', gap: 8, alignItems: 'center', marginBottom: 6 }}>
        <strong>任务日志</strong>
        {job && <span>状态：{job.status}{job.progress !== undefined ? `（${job.progress}%）` : ''}</span>}
        <button type="button" onClick={load} disabled={loading}>{loading ? '加载中…' : '刷新日志'}</button>
      </div>
      {error && <div role="alert" data-pcw-job-log-error="">{error.message || '日志加载失败'}</div>}
      <pre data-pcw-job-log-text="" style={{ margin: 0, maxHeight: 220, overflow: 'auto', whiteSpace: 'pre-wrap' }}>
        {log?.text || '（暂无日志）'}
      </pre>
    </div>
  )
}
