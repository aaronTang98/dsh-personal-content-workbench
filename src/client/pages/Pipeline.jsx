import * as React from 'react'
import { Badge, Button, Card, EmptyState, PageHeader, StatusBadge, articleStatusLabel, channelLabel, useMediaQuery } from '../ui.jsx'

const COLUMNS = [
  ['idea', '想法'], ['outline', '大纲'], ['drafting', '写作'], ['in_review', '审校'],
  ['ready', '就绪'], ['publishing', '发布中'], ['published', '已发布'], ['needs_revision', '需修订'], ['archived', '归档'],
]

function ArticleCard({ article, onOpen }) {
  return (
    <Button variant="raw" data-pcw-article-card={article.id} title={article.title} aria-label={article.title} className="pcw-pipeline-card" onClick={() => onOpen?.(article.id)}>
      <span className="pcw-break">{article.title}</span>
      <span className="pcw-row">
        {article.sourceUpdated && <Badge tone="danger" dot>源已更新</Badge>}
        {article.status === 'needs_revision' && <Badge tone="danger">需修订</Badge>}
        {Array.isArray(article.channelIds) && article.channelIds.filter((id) => id !== 'site-vitepress').slice(0, 1).map((id) => <Badge key={id} tone="neutral">{channelLabel(id)}</Badge>)}
      </span>
    </Button>
  )
}

export function Pipeline({ state, onOpenArticle, onRefresh }) {
  const articles = state?.data?.articles ?? []
  const narrow = useMediaQuery('(max-width: 720px)')
  const [mobileStatus, setMobileStatus] = React.useState('idea')
  const mobileItems = articles.filter((article) => article.status === mobileStatus)
  return (
    <div data-pcw-view="pipeline" className="pcw-view">
      <PageHeader
        title="文章流水线"
        summary={`共 ${articles.length} 篇文章，按状态查看进度与需修订项`}
        actions={<Button variant="ghost" onClick={() => onRefresh?.()}>刷新</Button>}
      />
      {articles.length === 0 ? (
        <Card>
          <EmptyState
            name="pipeline-empty"
            icon="○"
            title="还没有文章"
            description="先从选题池导入选题，或在 DSH 会话中让 AI 基于选题创建文章，再回到流水线查看。"
            action={<Button variant="primary" onClick={() => onRefresh?.()}>刷新状态</Button>}
          />
        </Card>
      ) : (
        <>
          <div className="pcw-pipeline-mobile-filter" role="group" aria-label="按状态筛选文章">
            {COLUMNS.map(([status, label]) => {
              const count = articles.filter((article) => article.status === status).length
              return (
                <Button key={status} size="sm" aria-pressed={mobileStatus === status} onClick={() => setMobileStatus(status)}>
                  {label}（{count}）
                </Button>
              )
            })}
          </div>
          {narrow && (
            <div className="pcw-stack" data-pcw-pipeline-mobile="">
              {mobileItems.length === 0 ? (
                <EmptyState name="pipeline-column-empty" title={`「${articleStatusLabel(mobileStatus)}」列暂无文章`} description="切换其他状态查看；文章状态变化后会出现在对应列。" />
              ) : mobileItems.map((article) => <ArticleCard key={article.id} article={article} onOpen={onOpenArticle} />)}
            </div>
          )}
          <div className="pcw-pipeline-columns">
            {COLUMNS.map(([status, label]) => {
              const items = articles.filter((article) => article.status === status)
              return (
                <div key={status} data-pcw-pipeline-column={status} className="pcw-pipeline-column">
                  <div className="pcw-pipeline-col-head">
                    <span>{label}</span>
                    <Badge tone={status === 'needs_revision' ? 'danger' : 'neutral'}>{items.length}</Badge>
                  </div>
                  {items.length === 0 ? (
                    <div className="pcw-caption">暂无文章</div>
                  ) : items.map((article) => <ArticleCard key={article.id} article={article} onOpen={onOpenArticle} />)}
                </div>
              )
            })}
          </div>
        </>
      )}
    </div>
  )
}
