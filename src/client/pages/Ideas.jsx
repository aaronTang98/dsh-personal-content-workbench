import * as React from 'react'

export function Ideas({ state }) {
  const ideas = state?.data?.ideas ?? []
  return (
    <div data-pcw-view="ideas" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
      <strong style={{ fontSize: 15 }}>选题池</strong>
      <div style={{ overflowX: 'auto' }}>
        <table style={{ borderCollapse: 'collapse', fontSize: 12, width: '100%' }}>
          <thead>
            <tr>
              {['标题', '栏目', '状态', '核心角度', '素材/切入点', '视觉设计'].map((head) => (
                <th key={head} style={{ textAlign: 'left', borderBottom: '1px solid var(--dsw-alias-border-secondary, rgba(128,128,128,0.3))', padding: '6px 8px' }}>{head}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {ideas.map((idea) => (
              <tr key={idea.id} data-pcw-idea={idea.id}>
                <td style={{ padding: '6px 8px', borderBottom: '1px solid var(--dsw-alias-border-secondary, rgba(128,128,128,0.15))' }}>{idea.title}</td>
                <td style={{ padding: '6px 8px' }}>{idea.column || '—'}</td>
                <td style={{ padding: '6px 8px' }}>{idea.status}</td>
                <td style={{ padding: '6px 8px' }}>{idea.angle || '—'}</td>
                <td style={{ padding: '6px 8px' }}>{idea.sourceRefs || '—'}</td>
                <td style={{ padding: '6px 8px' }}>{idea.visualNote || '—'}</td>
              </tr>
            ))}
            {ideas.length === 0 && <tr><td colSpan={6} style={{ padding: 8, opacity: 0.7 }}>暂无选题，可通过 /ideas/import 或工具导入。</td></tr>}
          </tbody>
        </table>
      </div>
    </div>
  )
}
