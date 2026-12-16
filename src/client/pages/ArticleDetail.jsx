import * as React from 'react'

export function ArticleDetail({ api, state, articleId, onBack, onOpenPublish }) {
  const [detail, setDetail] = React.useState(null)
  const [error, setError] = React.useState(null)
  const articleFromState = (state?.data?.articles ?? []).find((article) => article.id === articleId) ?? null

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
  return (
    <div data-pcw-view="article" data-pcw-article-detail={article.id} style={{ display: 'flex', flexDirection: 'column', gap: 10, fontSize: 12 }}>
      <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
        <strong style={{ fontSize: 15 }}>{article.title}</strong>
        <span data-pcw-article-status="">{article.status}</span>
        {article.sourceUpdated && <span style={{ color: '#b26a00' }}>源已更新</span>}
        <button type="button" onClick={onBack}>返回</button>
        <button type="button" onClick={() => onOpenPublish?.(article.id)}>打开发布执行</button>
      </div>
      {error && <div role="alert">{error.message}</div>}
      <div>slug：{article.slug} · yuqueDocId：{article.yuqueDocId || '—'} · canonicalUrl：{article.canonicalUrl || '—'}</div>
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
      <div>
        <strong>任务（{(article.tasks ?? []).length}）</strong>
        <ul>{(article.tasks ?? []).map((task) => <li key={task.id}>{task.title} · {task.type} · {task.status}</li>)}</ul>
      </div>
      <div>
        <strong>评论（{(article.comments ?? []).length}）</strong>
        <ul>{(article.comments ?? []).map((comment) => <li key={comment.id}>{comment.authorId}：{comment.body}</li>)}</ul>
      </div>
      <div>
        <strong>外部链接（{(article.externalLinks ?? []).length}）</strong>
        <ul>{(article.externalLinks ?? []).map((link) => <li key={link.id}>{link.label || link.kind}：{link.url}</li>)}</ul>
      </div>
    </div>
  )
}
