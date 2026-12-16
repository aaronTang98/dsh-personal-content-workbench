import * as React from 'react'
import { AiAssistEntry } from '../components/AiAssistEntry.jsx'

const LINK_KINDS = [
  { id: 'external', label: '外部链接' },
  { id: 'requirement', label: '需求' },
  { id: 'engineering', label: '工程' },
]
const TASK_NEXT = { todo: 'doing', doing: 'review', review: 'done', blocked: 'doing', done: 'todo' }
const TASK_STATUSES = ['todo', 'doing', 'blocked', 'review', 'done']

export function ArticleDetail({ api, state, articleId, onBack, onOpenPublish }) {
  const [detail, setDetail] = React.useState(null)
  const [error, setError] = React.useState(null)
  const [linkForm, setLinkForm] = React.useState({ kind: 'external', label: '', url: '' })
  const [linkFeedback, setLinkFeedback] = React.useState('')
  const [taskFeedback, setTaskFeedback] = React.useState('')
  const [busy, setBusy] = React.useState(false)
  const articleFromState = (state?.data?.articles ?? []).find((article) => article.id === articleId) ?? null

  const reload = React.useCallback(async () => {
    if (!api || !articleId) return
    const response = await api.getArticle(articleId)
    if (response.ok) { setError(null); setDetail(response.data) }
    else setError(response)
  }, [api, articleId])

  React.useEffect(() => {
    if (!api || !articleId) { setDetail(articleFromState); return undefined }
    let alive = true
    api.getArticle(articleId).then((response) => {
      if (!alive) return
      if (!response.ok) { setError(response); setDetail(articleFromState) }
      else { setError(null); setDetail(response.data) }
    })
    return () => { alive = false }
  }, [api, articleId])

  if (!articleId) {
    return (
      <div data-pcw-view="article" style={{ fontSize: 13, opacity: 0.8 }}>
        从总览或文章流水线选择一篇文章查看版本、审校、渠道发布与评论。
      </div>
    )
  }
  const article = detail ?? articleFromState
  if (!article) return <div data-pcw-view="article">文章详情加载中…</div>
  const tasks = article.tasks ?? []
  const reviseTasks = tasks.filter((task) => task.type === 'revise')
  const affectedChannels = [...new Set(reviseTasks.flatMap((task) => task.channelIds ?? []).filter(Boolean))]
  const addLink = async () => {
    if (!api || busy) return
    setBusy(true); setLinkFeedback('')
    const response = await api.addArticleLink(article.id, { kind: linkForm.kind, label: linkForm.label, url: linkForm.url })
    if (response.ok) { setLinkForm({ kind: linkForm.kind, label: '', url: '' }); setLinkFeedback('外部链接已添加'); await reload() }
    else { setError(response); setLinkFeedback(response.message || '添加失败') }
    setBusy(false)
  }
  const removeLink = async (linkId) => {
    if (!api || busy) return
    setBusy(true)
    const response = await api.deleteLink(linkId)
    if (response.ok) { setLinkFeedback('外部链接已删除'); await reload() } else setError(response)
    setBusy(false)
  }
  const updateTaskStatus = async (task, status) => {
    if (!api || busy) return
    setBusy(true); setTaskFeedback('')
    const response = await api.updateTask(task.id, { status, ifRevision: task.revision })
    if (response.ok) { setTaskFeedback(`任务已更新为 ${status}`); await reload() } else setError(response)
    setBusy(false)
  }
  return (
    <div data-pcw-view="article" data-pcw-article-detail={article.id} style={{ display: 'flex', flexDirection: 'column', gap: 10, fontSize: 12 }}>
      <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
        <strong style={{ fontSize: 15 }}>{article.title}</strong>
        <span data-pcw-article-status="">{article.status}</span>
        {(article.sourceUpdated || article.status === 'needs_revision') && <span data-pcw-revision-hint="" style={{ color: '#b26a00' }}>源已更新 / 需修订</span>}
        <button type="button" onClick={onBack}>返回</button>
        <button type="button" onClick={() => onOpenPublish?.(article.id)}>打开发布执行</button>
      </div>
      {error && <div role="alert">{error.message}</div>}
      <div>slug：{article.slug} · yuqueDocId：{article.yuqueDocId || '—'} · canonicalUrl：{article.canonicalUrl || '—'}</div>
      {(article.status === 'needs_revision' || article.sourceUpdated || reviseTasks.length > 0) && (
        <div data-pcw-revision-panel="" style={{ border: '1px solid #d9a441', borderRadius: 8, padding: 8 }}>
          <strong>修订提示</strong>
          <div>文章需修订：受影响渠道 {affectedChannels.length > 0 ? affectedChannels.join('、') : '（无指定渠道）'}</div>
          {reviseTasks.map((task) => (
            <div key={task.id}>旧版本 {task.fromVersionId || '—'} → 新版本 {task.relatedVersionId || '—'} · 渠道 {(task.channelIds ?? []).join('、') || '—'}</div>
          ))}
          <button type="button" onClick={() => onOpenPublish?.(article.id)}>前往发布执行</button>
        </div>
      )}
      <div>
        <strong>版本（{(article.versions ?? []).length}）</strong>
        <ul>
          {(article.versions ?? []).map((version) => (
            <li key={version.id}>v{version.versionNo} · {version.contentHash?.slice(0, 12)}… · {version.source} · {version.summary || '（无摘要）'}</li>
          ))}
          {(article.versions ?? []).length === 0 && <li>暂无版本</li>}
        </ul>
      </div>
      <div>
        <strong>发布记录（{(article.publications ?? []).length}）</strong>
        <ul>
          {(article.publications ?? []).map((publication) => (
            <li key={publication.id}>
              {publication.channelId} · {publication.status} · Gate A：{publication.gateAConfirmedAt ? '已确认' : '未确认'} / Gate B：{publication.gateBConfirmedAt ? '已确认' : '未确认'}
              {publication.targetUrl ? ` · ${publication.targetUrl}` : ''}
            </li>
          ))}
          {(article.publications ?? []).length === 0 && <li>暂无发布记录</li>}
        </ul>
      </div>
      <div data-pcw-task-board="">
        <strong>修订任务与内容任务（{tasks.length}）</strong>
        {taskFeedback && <div role="status">{taskFeedback}</div>}
        <ul>
          {tasks.map((task) => (
            <li key={task.id} data-pcw-task={task.id}>
              <span>{task.title} · {task.type === 'revise' ? '修订' : '内容'} · {task.status}</span>
              {task.owner ? ` · 负责人 ${task.owner}` : ''}
              {task.blockedReason ? ` · 阻塞：${task.blockedReason}` : ''}
              {Array.isArray(task.channelIds) && task.channelIds.length > 0 ? ` · 渠道 ${task.channelIds.join('、')}` : ''}
              {task.fromVersionId || task.relatedVersionId ? ` · 版本 ${task.fromVersionId || '—'} → ${task.relatedVersionId || '—'}` : ''}
              <select aria-label={`任务状态 ${task.title}`} value={task.status} onChange={(event) => updateTaskStatus(task, event.target.value)} disabled={busy}>
                {TASK_STATUSES.map((status) => <option key={status} value={status}>{status}</option>)}
              </select>
              <button type="button" disabled={busy} onClick={() => updateTaskStatus(task, TASK_NEXT[task.status] ?? 'in_progress')}>流转任务状态</button>
            </li>
          ))}
          {tasks.length === 0 && <li>暂无任务</li>}
        </ul>
      </div>
      <div data-pcw-links-panel="">
        <strong>外部链接（{(article.externalLinks ?? []).length}）</strong>
        {linkFeedback && <div role="status">{linkFeedback}</div>}
        <ul>
          {(article.externalLinks ?? []).map((link) => (
            <li key={link.id}>
              {link.label || link.kind}（{link.kind}）：{link.url}
              <button type="button" disabled={busy} onClick={() => removeLink(link.id)}>删除链接</button>
            </li>
          ))}
          {(article.externalLinks ?? []).length === 0 && <li>暂无外部链接</li>}
        </ul>
        <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center' }}>
          <select aria-label="链接类型" value={linkForm.kind} onChange={(event) => setLinkForm({ ...linkForm, kind: event.target.value })}>
            {LINK_KINDS.map((kind) => <option key={kind.id} value={kind.id}>{kind.label}</option>)}
          </select>
          <input aria-label="链接名称" placeholder="链接名称" value={linkForm.label} onChange={(event) => setLinkForm({ ...linkForm, label: event.target.value })} />
          <input aria-label="链接地址" placeholder="https://..." value={linkForm.url} onChange={(event) => setLinkForm({ ...linkForm, url: event.target.value })} />
          <button type="button" disabled={busy} onClick={addLink}>添加外部链接</button>
        </div>
      </div>
      <div>
        <strong>评论（{(article.comments ?? []).length}）</strong>
        <ul>{(article.comments ?? []).map((comment) => <li key={comment.id}>{comment.authorId}：{comment.body}</li>)}</ul>
      </div>
      <AiAssistEntry article={article} tasks={tasks} versions={article.versions ?? []} />
    </div>
  )
}
