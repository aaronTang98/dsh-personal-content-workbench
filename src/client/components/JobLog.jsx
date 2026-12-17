import * as React from 'react'
import { Button, InlineNotice, LogViewer, Skeleton, jobStatusLabel } from '../ui.jsx'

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
    <div data-pcw-job-log={jobId ?? ''} className="pcw-card">
      <div className="pcw-row-between">
        <div className="pcw-row">
          <strong className="pcw-card-title">任务日志</strong>
          {job && <span className="pcw-caption">状态：{jobStatusLabel(job.status)}{job.progress !== undefined ? `（${job.progress}%）` : ''}</span>}
        </div>
        <Button size="sm" onClick={load} disabled={loading}>{loading ? '加载中…' : '刷新日志'}</Button>
      </div>
      {job?.progress !== undefined && <progress className="pcw-progress" max="100" value={Number(job.progress) || 0} aria-label="任务进度" />}
      {error && <InlineNotice tone="danger" role="alert" data-pcw-job-log-error="">{error.message || '日志加载失败'}</InlineNotice>}
      {loading && !log && <Skeleton lines={3} label="正在加载任务日志" />}
      <LogViewer data-pcw-job-log-text="" text={log?.text} emptyText="（暂无日志）" />
    </div>
  )
}
