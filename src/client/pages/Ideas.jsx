import * as React from 'react'
import { Button, Card, EmptyState, Field, PageHeader, Select, StatusBadge, Table, TextInput, ideaStatusLabel } from '../ui.jsx'

export function Ideas({ state, onRefresh }) {
  const ideas = state?.data?.ideas ?? []
  const [query, setQuery] = React.useState('')
  const [statusFilter, setStatusFilter] = React.useState('all')
  const [expandedId, setExpandedId] = React.useState(null)
  const filtered = ideas.filter((idea) => {
    if (statusFilter !== 'all' && idea.status !== statusFilter) return false
    if (!query.trim()) return true
    const needle = query.trim().toLowerCase()
    return [idea.title, idea.column, idea.angle, idea.sourceRefs, idea.visualNote].some((value) => String(value ?? '').toLowerCase().includes(needle))
  })
  const statuses = [...new Set(ideas.map((idea) => idea.status).filter(Boolean))]
  return (
    <div data-pcw-view="ideas" className="pcw-view">
      <PageHeader
        title="选题池"
        summary={`共 ${ideas.length} 个选题${query.trim() || statusFilter !== 'all' ? `，当前显示 ${filtered.length} 个` : ''}`}
        actions={<Button variant="ghost" onClick={() => onRefresh?.()}>刷新</Button>}
      />
      {ideas.length === 0 ? (
        <Card>
          <EmptyState
            name="ideas-empty"
            icon="○"
            title="还没有选题"
            description="可以在 DSH 会话中让 AI 导入 topic-pool.md（content_import_topic_pool），或先在会话中创建选题，然后点击刷新状态。"
            action={<Button variant="primary" onClick={() => onRefresh?.()}>刷新状态</Button>}
          />
        </Card>
      ) : (
        <Card>
          <div className="pcw-ideas-toolbar">
            <Field label="搜索选题" htmlFor="pcw-ideas-search">
              <TextInput id="pcw-ideas-search" type="search" placeholder="标题、栏目、角度、素材…" value={query} onChange={(event) => setQuery(event.target.value)} />
            </Field>
            <Field label="按状态筛选" htmlFor="pcw-ideas-status">
              <Select id="pcw-ideas-status" value={statusFilter} onChange={(event) => setStatusFilter(event.target.value)}>
                <option value="all">全部状态</option>
                {statuses.map((status) => <option key={status} value={status}>{ideaStatusLabel(status)}</option>)}
              </Select>
            </Field>
          </div>
          {filtered.length === 0 ? (
            <EmptyState title="没有匹配的选题" description="调整搜索关键词或筛选条件后再试。" action={<Button onClick={() => { setQuery(''); setStatusFilter('all') }}>清除筛选</Button>} />
          ) : (
            <Table>
                <thead>
                  <tr>
                    <th scope="col">标题</th>
                    <th scope="col">栏目</th>
                    <th scope="col">状态</th>
                    <th scope="col">核心角度</th>
                    <th scope="col">素材 / 切入点</th>
                    <th scope="col">视觉设计</th>
                    <th scope="col">操作</th>
                  </tr>
                </thead>
                <tbody>
                  {filtered.map((idea) => {
                    const expanded = expandedId === idea.id
                    return (
                      <React.Fragment key={idea.id}>
                        <tr data-pcw-idea={idea.id}>
                          <td className="pcw-cell-truncate" title={idea.title}>{idea.title}</td>
                          <td>{idea.column || '—'}</td>
                          <td><StatusBadge value={idea.status} label={ideaStatusLabel(idea.status)} /></td>
                          <td className="pcw-cell-truncate" title={idea.angle || ''}>{idea.angle || '—'}</td>
                          <td className="pcw-cell-truncate" title={idea.sourceRefs || ''}>{idea.sourceRefs || '—'}</td>
                          <td className="pcw-cell-truncate" title={idea.visualNote || ''}>{idea.visualNote || '—'}</td>
                          <td className="pcw-cell-actions">
                            <Button size="sm" variant="ghost" aria-expanded={expanded} onClick={() => setExpandedId(expanded ? null : idea.id)}>{expanded ? '收起' : '展开详情'}</Button>
                          </td>
                        </tr>
                        {expanded && (
                          <tr className="pcw-idea-detail">
                            <td colSpan={7}>
                              <dl className="pcw-kv">
                                <dt>标题</dt><dd>{idea.title}</dd>
                                <dt>栏目</dt><dd>{idea.column || '—'}</dd>
                                <dt>状态</dt><dd>{ideaStatusLabel(idea.status)}</dd>
                                <dt>核心角度</dt><dd>{idea.angle || '—'}</dd>
                                <dt>素材 / 切入点</dt><dd>{idea.sourceRefs || '—'}</dd>
                                <dt>视觉设计</dt><dd>{idea.visualNote || '—'}</dd>
                              </dl>
                            </td>
                          </tr>
                        )}
                      </React.Fragment>
                    )
                  })}
                </tbody>
              </Table>
          )}
        </Card>
      )}
    </div>
  )
}
