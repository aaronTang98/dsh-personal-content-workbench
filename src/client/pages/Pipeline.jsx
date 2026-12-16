import * as React from 'react'

const COLUMNS = [
  ['idea', '想法'], ['outline', '大纲'], ['drafting', '写作'], ['in_review', '审校'],
  ['ready', '就绪'], ['publishing', '发布中'], ['published', '已发布'], ['needs_revision', '需修订'], ['archived', '归档'],
]

export function Pipeline({ state, onOpenArticle }) {
  const articles = state?.data?.articles ?? []
  return (
    <div data-pcw-view="pipeline" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
      <strong style={{ fontSize: 15 }}>文章流水线</strong>
      <div style={{ display: 'flex', gap: 8, overflowX: 'auto', alignItems: 'flex-start' }}>
        {COLUMNS.map(([status, label]) => {
          const items = articles.filter((article) => article.status === status)
          return (
            <div key={status} data-pcw-pipeline-column={status} style={{ minWidth: 150, border: '1px solid var(--dsw-alias-border-secondary, rgba(128,128,128,0.3))', borderRadius: 8, padding: 8 }}>
              <div style={{ fontSize: 12, fontWeight: 600, marginBottom: 6 }}>{label}（{items.length}）</div>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                {items.map((article) => (
                  <button key={article.id} type="button" data-pcw-article-card={article.id} onClick={() => onOpenArticle?.(article.id)} style={{ textAlign: 'left' }}>
                    {article.title}
                  </button>
                ))}
              </div>
            </div>
          )
        })}
      </div>
    </div>
  )
}
