import * as React from 'react'
import { AiAssistEntry } from '../components/AiAssistEntry.jsx'
import { ActionDialog } from '../components/ConfirmDialog.jsx'
import {
  Badge, Button, Card, DescriptionList, EmptyState, ErrorBanner, Field, InlineNotice, Select, Skeleton, StatusBadge, TextInput, usePcwUi,
  TASK_STATUS, authorLabel, articleStatusLabel, channelLabel, formatTime, linkKindLabel, publicationStatusLabel,
  shortHash, sourceLabel, statusTone, taskStatusLabel,
} from '../ui.jsx'

const LINK_KINDS = [
  { id: 'external', label: '外部链接' },
  { id: 'requirement', label: '需求' },
  { id: 'engineering', label: '工程' },
]
const TASK_NEXT = { todo: 'doing', doing: 'review', review: 'done', blocked: 'doing', done: 'todo' }
const TASK_STATUSES = ['todo', 'doing', 'blocked', 'review', 'done']

export function ArticleDetail({ api, state, articleId, onBack, onOpenPublish }) {
  const { notify } = usePcwUi()
  const [detail, setDetail] = React.useState(null)
  const [loadingDetail, setLoadingDetail] = React.useState(Boolean(api && articleId))
  const [error, setError] = React.useState(null)
  const [linkForm, setLinkForm] = React.useState({ kind: 'external', label: '', url: '' })
  const [linkFeedback, setLinkFeedback] = React.useState('')
  const [taskFeedback, setTaskFeedback] = React.useState('')
  const [pendingDeleteLinkId, setPendingDeleteLinkId] = React.useState(null)
  const busyRef = React.useRef(false)
  const [busy, setBusy] = React.useState(false)
  const articleFromState = (state?.data?.articles ?? []).find((article) => article.id === articleId) ?? null

  const reload = React.useCallback(async () => {
    if (!api || !articleId) return
    const response = await api.getArticle(articleId)
    if (response.ok) { setError(null); setDetail(response.data) }
    else setError(response)
  }, [api, articleId])

  React.useEffect(() => {
    if (!api || !articleId) { setDetail(articleFromState); setLoadingDetail(false); return undefined }
    let alive = true
    setLoadingDetail(true)
    api.getArticle(articleId).then((response) => {
      if (!alive) return
      setLoadingDetail(false)
      if (!response.ok) { setError(response); setDetail(articleFromState) }
      else { setError(null); setDetail(response.data) }
    })
    return () => { alive = false }
  }, [api, articleId])

  if (!articleId) {
    return (
      <div data-pcw-view="article" className="pcw-view">
        <Card title="文章详情">
          <EmptyState
            name="article-unselected"
            icon="○"
            title="还没有选择文章"
            description="从流水线或总览选择一篇文章，查看版本、发布记录、修订任务、外部链接与评论。"
            action={<Button variant="primary" onClick={() => onBack?.()}>去流水线</Button>}
          />
        </Card>
      </div>
    )
  }
  if (loadingDetail && !detail) {
    return (
      <div data-pcw-view="article" className="pcw-view">
        <Card title="文章详情"><Skeleton lines={6} label="正在加载文章详情" /></Card>
      </div>
    )
  }
  const article = detail ?? articleFromState
  if (!article) {
    return (
      <div data-pcw-view="article" className="pcw-view">
        <Card title="文章详情"><InlineNotice tone="info">文章详情加载中…</InlineNotice></Card>
      </div>
    )
  }
  const tasks = article.tasks ?? []
  const reviseTasks = tasks.filter((task) => task.type === 'revise')
  const affectedChannels = [...new Set(reviseTasks.flatMap((task) => task.channelIds ?? []).filter(Boolean))]
  const addLink = async () => {
    if (!api || busy) return
    if (busyRef.current) return
    busyRef.current = true
    setBusy(true); setLinkFeedback('')
    setError(null)
    const response = await api.addArticleLink(article.id, { kind: linkForm.kind, label: linkForm.label, url: linkForm.url })
    if (response.ok) { setLinkForm({ kind: linkForm.kind, label: '', url: '' }); setLinkFeedback('外部链接已添加'); notify('外部链接已添加', 'success'); await reload() }
    else { setError(response); setLinkFeedback(response.message || '添加失败') }
    busyRef.current = false
    setBusy(false)
  }
  const removeLink = async (linkId) => {
    if (!api || busy) return
    if (busyRef.current) return
    busyRef.current = true
    setBusy(true)
    setError(null)
    const response = await api.deleteLink(linkId)
    if (response.ok) { setPendingDeleteLinkId(null); setLinkFeedback('外部链接已删除'); notify('外部链接已删除', 'success'); await reload() } else setError(response)
    busyRef.current = false
    setBusy(false)
  }
  const updateTaskStatus = async (task, status) => {
    if (!api || busy) return
    if (busyRef.current) return
    busyRef.current = true
    setBusy(true); setTaskFeedback('')
    setError(null)
    const response = await api.updateTask(task.id, { status, ifRevision: task.revision })
    if (response.ok) { setTaskFeedback(`任务已更新为 ${taskStatusLabel(status)}`); notify(`任务已更新为 ${taskStatusLabel(status)}`, 'success'); await reload() } else setError(response)
    busyRef.current = false
    setBusy(false)
  }
  const needsRevision = article.status === 'needs_revision' || article.sourceUpdated || reviseTasks.length > 0
  return (
    <div data-pcw-view="article" data-pcw-article-detail={article.id} className="pcw-view" data-pcw-busy={busy ? 'true' : undefined} aria-busy={busy ? 'true' : undefined}>
      <div className="pcw-page-head">
        <div className="pcw-page-heading">
          <div className="pcw-row">
            <Button variant="ghost" size="sm" onClick={onBack}>返回流水线</Button>
          </div>
          <h2 className="pcw-page-title">{article.title}</h2>
          <div className="pcw-row">
            <StatusBadge value={article.status} label={articleStatusLabel(article.status)} data-pcw-article-status="" />
            {(article.sourceUpdated || article.status === 'needs_revision') && <Badge tone="danger" dot data-pcw-revision-hint="">源已更新 / 需修订</Badge>}
            <span className="pcw-caption">slug：{article.slug || '—'}</span>
          </div>
        </div>
        <div className="pcw-page-actions">
          <Button variant="primary" onClick={() => onOpenPublish?.(article.id)}>打开发布执行</Button>
        </div>
      </div>
      {pendingDeleteLinkId && (() => {
        const link = (article.externalLinks ?? []).find((item) => item.id === pendingDeleteLinkId)
        if (!link) return null
        return (
          <ActionDialog
            action="delete-link"
            title="删除外部链接"
            message={`确认删除「${link.label || link.url}」？删除后列表会更新，取消不会发送请求。`}
            confirmLabel="确认删除链接"
            danger
            busy={busy}
            onCancel={() => setPendingDeleteLinkId(null)}
            onConfirm={() => removeLink(link.id)}
          />
        )
      })()}
      <ErrorBanner error={error} onRetry={reload} />
      <Card>
        <DescriptionList items={[
          { label: 'slug', value: article.slug || '—' },
          { label: '语雀 doc id', value: article.yuqueDocId || '—', mono: true },
          { label: 'canonical URL', value: article.canonicalUrl ? <a href={article.canonicalUrl} target="_blank" rel="noreferrer">{article.canonicalUrl}</a> : '—' },
          { label: '更新时间', value: formatTime(article.updatedAt) },
        ]} />
      </Card>
      {needsRevision && (
        <Card className="pcw-revision-panel" data-pcw-revision-panel="" data-channel-ids={affectedChannels.join(',')} title="修订提示" subtitle="源更新或旧发布已过期，需要处理受影响渠道">
          <div>文章需修订：受影响渠道 {affectedChannels.length > 0 ? affectedChannels.map((id) => channelLabel(id)).join('、') : '（无指定渠道）'}</div>
          {reviseTasks.map((task) => (
            <div key={task.id} className="pcw-muted" title={`${task.fromVersionId || ''} → ${task.relatedVersionId || ''}`}>
              旧版本 → 新版本 · 渠道 {(task.channelIds ?? []).map((id) => channelLabel(id)).join('、') || '—'}
            </div>
          ))}
          <div><Button variant="primary" size="sm" onClick={() => onOpenPublish?.(article.id)}>前往发布执行</Button></div>
        </Card>
      )}
      <div className="pcw-detail-grid">
        <div className="pcw-stack">
          <Card title={`版本（${(article.versions ?? []).length}）`} subtitle="按时间倒序，当前版本含 hash 标记">
            {(article.versions ?? []).length === 0 ? (
              <EmptyState name="article-versions-empty" title="暂无版本" description="刷新语雀源后会生成新版本。" icon="○" />
            ) : (
              <ul className="pcw-list">
                {(article.versions ?? []).map((version) => (
                  <li key={version.id} className="pcw-list-item">
                    <div className="pcw-row-between">
                      <div className="pcw-row">
                        <Badge tone="info">v{version.versionNo}</Badge>
                        <span className="pcw-mono" title={version.contentHash || ''}>{shortHash(version.contentHash)}</span>
                        {version.id === article.currentVersionId && <Badge tone="success" dot>当前版本</Badge>}
                      </div>
                      <span className="pcw-caption">{formatTime(version.createdAt)}</span>
                    </div>
                    <div className="pcw-muted">{sourceLabel(version.source)} · {version.summary || '（无摘要）'}</div>
                  </li>
                ))}
              </ul>
            )}
          </Card>
          <Card title={`发布记录（${(article.publications ?? []).length}）`} subtitle="单篇文章 × 单渠道的确认门与发布结果">
            {(article.publications ?? []).length === 0 ? (
              <EmptyState name="article-publications-empty" title="暂无发布记录" description="打开发布执行运行预检，站点渠道需完成预览后发起发布请求。" icon="○" />
            ) : (
              <ul className="pcw-list">
                {(article.publications ?? []).map((publication) => (
                  <li key={publication.id} className="pcw-list-item">
                    <div className="pcw-row-between">
                      <div className="pcw-row">
                        <strong>{channelLabel(publication.channelId)}</strong>
                        <span className="pcw-caption" title={publication.channelId}>发布记录</span>
                        <StatusBadge value={publication.status} label={publicationStatusLabel(publication.status)} />
                      </div>
                      <span className="pcw-caption">{publication.targetUrl ? <a href={publication.targetUrl} target="_blank" rel="noreferrer">{publication.targetUrl}</a> : '目标待定'}</span>
                    </div>
                    <div className="pcw-muted">
                      Gate A：{publication.gateAConfirmedAt ? '已确认' : '未确认'} / Gate B：{publication.gateBConfirmedAt ? '已确认' : '未确认'}
                      {publication.deploySha ? ` · 部署 sha ${shortHash(publication.deploySha)}` : ''}
                      {publication.error ? ` · 错误：${publication.error}` : ''}
                      {publication.outcomeUnknown ? ' · 结果不明（outcome_unknown）' : ''}
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </Card>
          <Card title={`修订任务与内容任务（${tasks.length}）`} subtitle="看板分组展示；流转成功会提示并刷新" data-pcw-task-board="">
            {taskFeedback && <InlineNotice tone="success" role="status" data-pcw-success="">{taskFeedback}</InlineNotice>}
            {tasks.length === 0 ? (
              <EmptyState name="article-tasks-empty" title="暂无任务" description="文章进入审校或修订流程后，任务会出现在这里。" icon="○" />
            ) : (
              <div className="pcw-stack">
                {TASK_STATUSES.map((status) => {
                  const items = tasks.filter((task) => task.status === status)
                  if (items.length === 0) return null
                  return (
                    <div key={status}>
                      <div className="pcw-row pcw-mb-4"><Badge tone={statusTone(status)}>{taskStatusLabel(status)}</Badge><span className="pcw-caption">{items.length} 个</span></div>
                      <div className="pcw-stack">
                        {items.map((task) => (
                          <div key={task.id} data-pcw-task={task.id} data-channel-ids={(task.channelIds ?? []).join(',')} className="pcw-task-card">
                            <div className="pcw-row-between">
                              <div className="pcw-row">
                                <strong>{task.title}</strong>
                                <Badge tone={task.type === 'revise' ? 'warn' : 'info'}>{task.type === 'revise' ? '修订' : '内容'}</Badge>
                                <StatusBadge value={task.status} label={taskStatusLabel(task.status)} />
                              </div>
                              <span className="pcw-caption">负责人 {task.owner || '未分配'}</span>
                            </div>
                            <div className="pcw-muted">
                              {task.blockedReason ? `阻塞：${task.blockedReason} · ` : ''}
                              {Array.isArray(task.channelIds) && task.channelIds.length > 0 ? `渠道 ${task.channelIds.map((id) => channelLabel(id)).join('、')}` : '渠道 —'}
                              {task.fromVersionId || task.relatedVersionId ? <span title={`${task.fromVersionId || ''} → ${task.relatedVersionId || ''}`}> · 旧版本 → 新版本</span> : null}
                            </div>
                            <div className="pcw-row">
                              <Field label={`任务状态 ${task.title}`} htmlFor={`pcw-task-status-${task.id}`}>
                                <Select
                                  id={`pcw-task-status-${task.id}`}
                                  value={task.status}
                                  onChange={(event) => updateTaskStatus(task, event.target.value)}
                                  disabled={busy}
                                  data-pcw-task-status=""
                                >
                                  {TASK_STATUSES.map((item) => <option key={item} value={item}>{taskStatusLabel(item)}</option>)}
                                </Select>
                              </Field>
                              <Button
                                size="sm"
                                variant="primary"
                                disabled={busy}
                                data-pcw-task-update=""
                                onClick={() => updateTaskStatus(task, TASK_NEXT[task.status] ?? 'doing')}
                              >
                                流转任务状态
                              </Button>
                            </div>
                          </div>
                        ))}
                      </div>
                    </div>
                  )
                })}
              </div>
            )}
          </Card>
        </div>
        <div className="pcw-stack">
          <Card title={`外部链接（${(article.externalLinks ?? []).length}）`} subtitle="关联参考、需求与工程资料" data-pcw-links-panel="">
            {linkFeedback && <InlineNotice tone="success" role="status" data-pcw-success="">{linkFeedback}</InlineNotice>}
            {(article.externalLinks ?? []).length === 0 ? (
              <EmptyState name="article-links-empty" title="暂无外部链接" description="可在下方添加参考或需求地址。" icon="○" />
            ) : (
              <ul className="pcw-list">
                {(article.externalLinks ?? []).map((link) => (
                  <li key={link.id} className="pcw-list-item">
                    <div className="pcw-link-row">
                      <div className="pcw-stack">
                        <div className="pcw-row">
                          <Badge tone="neutral">{linkKindLabel(link.kind)}</Badge>
                          <strong>{link.label || linkKindLabel(link.kind)}</strong>
                        </div>
                        <span className="pcw-break"><a href={link.url} target="_blank" rel="noreferrer">{link.url}</a></span>
                      </div>
                      <Button size="sm" variant="ghost" disabled={busy} data-pcw-link-delete="" onClick={() => setPendingDeleteLinkId(link.id)}>删除链接</Button>
                    </div>
                  </li>
                ))}
              </ul>
            )}
            <div className="pcw-form-grid">
              <Field label="链接类型" htmlFor="pcw-link-kind">
                <Select id="pcw-link-kind" aria-label="链接类型" value={linkForm.kind} onChange={(event) => setLinkForm({ ...linkForm, kind: event.target.value })}>
                  {LINK_KINDS.map((kind) => <option key={kind.id} value={kind.id}>{kind.label}</option>)}
                </Select>
              </Field>
              <Field label="链接名称" htmlFor="pcw-link-label">
                <TextInput id="pcw-link-label" aria-label="链接名称" placeholder="例如：参考文章" value={linkForm.label} onChange={(event) => setLinkForm({ ...linkForm, label: event.target.value })} />
              </Field>
              <Field label="链接地址" htmlFor="pcw-link-url">
                <TextInput id="pcw-link-url" aria-label="链接地址" type="url" placeholder="https://..." value={linkForm.url} onChange={(event) => setLinkForm({ ...linkForm, url: event.target.value })} />
              </Field>
            </div>
            <div><Button size="sm" disabled={busy || !linkForm.url.trim()} onClick={addLink}>添加外部链接</Button></div>
          </Card>
          <Card title={`评论（${(article.comments ?? []).length}）`} subtitle="来自任务与文章协作的只读记录">
            {(article.comments ?? []).length === 0 ? (
              <EmptyState name="article-comments-empty" title="暂无评论" description="协作任务与文章评论会显示在这里。" icon="○" />
            ) : (
              <ul className="pcw-list">
                {(article.comments ?? []).map((comment) => (
                  <li key={comment.id} className="pcw-list-item">
                    <span className="pcw-caption">{authorLabel(comment.authorId)} · {formatTime(comment.createdAt)}</span>
                    <span className="pcw-break">{comment.body}</span>
                  </li>
                ))}
              </ul>
            )}
          </Card>
          <AiAssistEntry article={article} tasks={tasks} versions={article.versions ?? []} />
        </div>
      </div>
    </div>
  )
}
