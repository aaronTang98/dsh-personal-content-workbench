import * as React from 'react'
import { Button, Card, EmptyState, PageHeader, StatusBadge, Table, ideaStatusLabel } from '../ui.jsx'

export function Ideas({ state, onRefresh }) {
  const ideas = state?.data?.ideas ?? []
  const [expandedId, setExpandedId] = React.useState(null)
  return (
    <div data-pcw-view="ideas" className="pcw-view">
      <PageHeader
        title="选题池"
        summary={`共 ${ideas.length} 个选题`}
        actions={<Button variant="ghost" onClick={() => onRefresh?.()}>刷新</Button>}
      />
      {ideas.length === 0 ? (
        <Card>
          <EmptyState
            name="ideas-empty"
            icon="○"
            title="还没有选题"
            description="可以在 DSH 会话中让 AI 从 topic-pool.md 导入选题，或先在会话中创建选题，然后点击刷新状态。"
            action={<Button variant="primary" onClick={() => onRefresh?.()}>刷新状态</Button>}
          />
        </Card>
      ) : (
        <Card>
          <>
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
                  {ideas.map((idea) => {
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
          </>
        </Card>
      )}
    </div>
  )
}
