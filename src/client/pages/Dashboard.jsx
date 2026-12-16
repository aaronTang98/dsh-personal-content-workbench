import * as React from 'react'

function Stat({ label, value }) {
  return (
    <div style={{ border: '1px solid var(--dsw-alias-border-secondary, rgba(128,128,128,0.3))', borderRadius: 8, padding: '10px 12px', minWidth: 110 }}>
      <div style={{ fontSize: 11, opacity: 0.7 }}>{label}</div>
      <div style={{ fontSize: 18, fontWeight: 600 }}>{value}</div>
    </div>
  )
}

export function Dashboard({ state, onRefresh, onOpenArticle, onOpenPublish }) {
  const data = state?.data
  if (!data) return <div data-pcw-view="dashboard" style={{ fontSize: 13 }}>等待状态数据…</div>
  const activeJobs = data.jobs?.active ?? []
  const recentJobs = (data.jobs?.recent ?? []).slice(0, 8)
  return (
    <div data-pcw-view="dashboard" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
      <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
        <strong style={{ fontSize: 15 }}>总览</strong>
        <button type="button" onClick={onRefresh}>刷新状态</button>
        <span style={{ fontSize: 11, opacity: 0.7 }}>revision {data.revision} · 服务器时间 {data.serverTime ? new Date(data.serverTime).toLocaleString() : '—'}</span>
      </div>
      <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
        <Stat label="选题" value={(data.ideas ?? []).length} />
        <Stat label="文章" value={(data.articles ?? []).length} />
        <Stat label="任务" value={(data.tasks ?? []).length} />
        <Stat label="渠道" value={(data.channels ?? []).length} />
        <Stat label="活动任务" value={activeJobs.length} />
        <Stat label="备份" value={(data.backups ?? []).length} />
      </div>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(260px, 1fr))', gap: 10 }}>
        <div style={{ border: '1px solid var(--dsw-alias-border-secondary, rgba(128,128,128,0.3))', borderRadius: 8, padding: 10 }}>
          <strong style={{ fontSize: 13 }}>最近文章</strong>
          <ul style={{ margin: '6px 0 0', paddingLeft: 18, fontSize: 12, display: 'flex', flexDirection: 'column', gap: 4 }}>
            {(data.articles ?? []).slice(0, 8).map((article) => (
              <li key={article.id}>
                <button type="button" onClick={() => onOpenArticle?.(article.id)}>{article.title}</button>
                <span style={{ marginLeft: 6, opacity: 0.75 }}>{article.status}</span>
              </li>
            ))}
            {(data.articles ?? []).length === 0 && <li style={{ opacity: 0.7 }}>暂无文章</li>}
          </ul>
        </div>
        <div style={{ border: '1px solid var(--dsw-alias-border-secondary, rgba(128,128,128,0.3))', borderRadius: 8, padding: 10 }}>
          <strong style={{ fontSize: 13 }}>最近任务</strong>
          <ul style={{ margin: '6px 0 0', paddingLeft: 18, fontSize: 12, display: 'flex', flexDirection: 'column', gap: 4 }}>
            {recentJobs.map((job) => (
              <li key={job.id}>{job.type} · {job.status} <button type="button" onClick={() => onOpenPublish?.(job.articleId, job.publicationId)} disabled={!job.articleId}>查看发布</button></li>
            ))}
            {recentJobs.length === 0 && <li style={{ opacity: 0.7 }}>暂无任务</li>}
          </ul>
        </div>
      </div>
    </div>
  )
}
