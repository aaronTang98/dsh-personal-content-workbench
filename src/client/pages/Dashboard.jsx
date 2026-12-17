import * as React from 'react'
import { Badge, Button, Card, EmptyState, PageHeader, Skeleton, StatusBadge, articleStatusLabel, channelLabel, jobStatusLabel, jobTypeLabel, statusTone, taskStatusLabel } from '../ui.jsx'

function Metric({ label, value, hint, attention, onClick }) {
  const body = (
    <>
      <span className="pcw-metric-label">{label}</span>
      <span className="pcw-metric-value">{value}</span>
      {hint && <span className="pcw-metric-hint">{hint}</span>}
    </>
  )
  return onClick ? (
    <Button variant="raw" className={`pcw-metric ${attention ? 'pcw-metric-attention' : ''}`} onClick={onClick}>{body}</Button>
  ) : (
    <div className={`pcw-metric ${attention ? 'pcw-metric-attention' : ''}`}>{body}</div>
  )
}

export function Dashboard({ state, onRefresh, onOpenArticle, onOpenPublish }) {
  const data = state?.data
  if (!data) {
    return (
      <div data-pcw-view="dashboard" className="pcw-view">
        <PageHeader title="总览" summary="正在读取内容工作台状态…" />
        <Skeleton lines={5} label="正在加载总览" />
      </div>
    )
  }
  const ideas = data.ideas ?? []
  const articles = data.articles ?? []
  const tasks = data.tasks ?? []
  const channels = data.channels ?? []
  const jobs = data.jobs ?? {}
  const activeJobs = jobs.active ?? []
  const recentJobs = (jobs.recent ?? []).slice(0, 8)
  const backups = data.backups ?? []
  const revisionArticles = articles.filter((article) => article.status === 'needs_revision' || article.sourceUpdated)
  const activeTasks = tasks.filter((task) => task.status !== 'done')
  const blockedTasks = tasks.filter((task) => task.status === 'blocked')
  const failedJobs = recentJobs.filter((job) => job.status === 'failed')
  const empty = ideas.length === 0 && articles.length === 0 && recentJobs.length === 0
  const nextStep = revisionArticles.length > 0
    ? `${revisionArticles.length} 篇文章需要修订`
    : blockedTasks.length > 0
      ? `${blockedTasks.length} 个任务被阻塞`
      : failedJobs.length > 0
        ? `${failedJobs.length} 个最近任务失败`
        : activeJobs.length > 0 ? `${activeJobs.length} 个任务正在运行` : '暂无需要立即处理的事项'
  return (
    <div data-pcw-view="dashboard" className="pcw-view">
      <PageHeader
        title="总览"
        summary={`${articles.length} 篇文章 · ${ideas.length} 个选题 · ${activeTasks.length} 个待处理任务 · ${channels.length} 个渠道`}
        actions={<Button variant="ghost" onClick={onRefresh}>刷新状态</Button>}
      />
      {empty ? (
        <Card title="从这里开始">
          <EmptyState
            name="dashboard-empty"
            icon="○"
            title="内容工作台还没有数据"
            description="按三步开始：① 在 DSH 会话让 AI 导入或创建选题；② 关联语雀文档并刷新文章版本；③ 打开发布执行做预检与发布。"
            action={<><Button variant="primary" onClick={() => onOpenArticle?.(null, 'ideas')}>去选题池</Button><Button onClick={() => onOpenArticle?.(null, 'pipeline')}>去流水线</Button><Button variant="ghost" onClick={onRefresh}>刷新状态</Button></>}
          />
          <ol className="pcw-steps">
            <li className="pcw-step"><span className="pcw-step-title"><span className="pcw-step-num">1</span>导入或创建选题</span><span className="pcw-muted">在 DSH 会话中使用内容工具导入选题池，或直接创建文章。</span></li>
            <li className="pcw-step"><span className="pcw-step-title"><span className="pcw-step-num">2</span>关联语雀文档并刷新版本</span><span className="pcw-muted">在文章详情查看版本与修订任务；源更新后会出现修订提示。</span></li>
            <li className="pcw-step"><span className="pcw-step-title"><span className="pcw-step-num">3</span>预检与发布</span><span className="pcw-muted">站点走 Gate A/B 确认；公众号与手工渠道本地导出后人工粘贴并回填链接。</span></li>
          </ol>
        </Card>
      ) : (
        <>
          <div className="pcw-metrics">
            <Metric label="文章" value={articles.length} hint={`${revisionArticles.length} 篇需修订`} attention={revisionArticles.length > 0} onClick={() => onOpenArticle?.(articles[0]?.id ?? null, 'pipeline')} />
            <Metric label="待处理任务" value={activeTasks.length} hint={blockedTasks.length > 0 ? `${blockedTasks.length} 个阻塞` : '含修订与内容任务'} attention={blockedTasks.length > 0} />
            <Metric label="活动任务" value={activeJobs.length} hint={failedJobs.length > 0 ? `${failedJobs.length} 个最近失败` : '发布/导出异步任务'} attention={failedJobs.length > 0} />
            <Metric label="选题" value={ideas.length} hint="可进入流水线的选题" />
            <Metric label="渠道" value={channels.length} hint="站点 / 公众号 / 手工" />
            <Metric label="备份快照" value={backups.length} hint="数据备份与恢复" />
          </div>
          <div className="pcw-grid-2">
            <Card title="最近文章" subtitle={`${nextStep}`} actions={<Button size="sm" variant="ghost" onClick={onRefresh}>刷新</Button>}>
              {articles.length === 0 ? (
                <EmptyState name="dashboard-articles-empty" title="暂无文章" description="先在选题池导入选题，或在流水线中创建文章。" />
              ) : (
                <ul className="pcw-list">
                  {articles.slice(0, 8).map((article) => (
                    <li key={article.id} className="pcw-list-item">
                      <div className="pcw-row-between">
                        <Button variant="raw" className="pcw-link-btn" onClick={() => onOpenArticle?.(article.id)}>{article.title}</Button>
                        <div className="pcw-row">
                          {(article.sourceUpdated || article.status === 'needs_revision') && <Badge tone="danger" dot>需修订</Badge>}
                          <StatusBadge value={article.status} label={articleStatusLabel(article.status)} />
                        </div>
                      </div>
                      <div className="pcw-caption">更新于 {article.updatedAt ? new Date(article.updatedAt).toLocaleString('zh-CN', { hour12: false }) : '—'}{article.staleChannels?.length ? ` · ${article.staleChannels.length} 个渠道过期` : ''}</div>
                    </li>
                  ))}
                </ul>
              )}
            </Card>
            <Card title="最近任务" subtitle="发布、导出与同步活动">
              {recentJobs.length === 0 ? (
                <EmptyState name="dashboard-jobs-empty" title="暂无任务" description="发布执行或导出包生成后，任务状态会出现在这里。" />
              ) : (
                <ul className="pcw-list">
                  {recentJobs.map((job) => (
                    <li key={job.id} className="pcw-list-item">
                      <div className="pcw-row-between">
                        <div className="pcw-row">
                          <span>{jobTypeLabel(job.type)}</span>
                          <StatusBadge value={job.status} label={jobStatusLabel(job.status)} />
                        </div>
                        <Button size="sm" variant="ghost" onClick={() => onOpenPublish?.(job.articleId, job.publicationId)} disabled={!job.articleId}>查看发布</Button>
                      </div>
                      <div className="pcw-caption">
                        {job.articleTitle || (job.articleId ? '已关联文章' : '未关联文章')}
                        {job.publicationId ? ` · 渠道 ${channelLabel(job.channelId)}` : ''}
                        {job.error ? ` · ${job.error}` : ''}
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </Card>
          </div>
          {tasks.length > 0 && (
            <Card title="任务概览" subtitle="修订任务与内容任务按状态统计">
              <div className="pcw-row">
                {Object.entries({ todo: '待办', doing: '进行中', blocked: '阻塞', review: '评审', done: '完成' }).map(([status, label]) => {
                  const count = tasks.filter((task) => task.status === status).length
                  if (!count) return null
                  return <Badge key={status} tone={statusTone(status)}>{taskStatusLabel(status)} {count}</Badge>
                })}
              </div>
            </Card>
          )}
        </>
      )}
    </div>
  )
}
