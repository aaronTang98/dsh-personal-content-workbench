import * as React from 'react'

const GATE_LABELS = { site: '站点', export: '导出', manual: '人工', draft_push: '草稿推送（后置）' }

export function PreflightList({ results = [], compact = false }) {
  if (!Array.isArray(results) || results.length === 0) {
    return <div data-pcw-preflight-empty="" style={{ fontSize: 12, opacity: 0.75 }}>暂无预检结果。</div>
  }
  return (
    <div data-pcw-preflight-list="" style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
      {results.map((result) => (
        <div key={result.channelId} data-pcw-preflight-channel={result.channelId} style={{ border: '1px solid var(--dsw-alias-border-secondary, rgba(128,128,128,0.3))', borderRadius: 8, padding: 10 }}>
          <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
            <strong style={{ fontSize: 13 }}>{result.channelId}</strong>
            <span style={{ fontSize: 12, opacity: 0.75 }}>adapter: {result.adapterId}</span>
            {Object.entries(result.gateStatus ?? {}).map(([gate, pass]) => (
              <span key={gate} data-pcw-gate={gate} style={{ fontSize: 11, padding: '2px 6px', borderRadius: 10, background: pass ? 'rgba(40,160,90,0.15)' : 'rgba(200,50,50,0.15)' }}>
                {GATE_LABELS[gate] ?? gate}: {pass ? '通过' : '阻断'}
              </span>
            ))}
          </div>
          {!compact && (
            <ul style={{ margin: '8px 0 0', paddingLeft: 18, fontSize: 12, display: 'flex', flexDirection: 'column', gap: 4 }}>
              {(result.checks ?? []).map((check, index) => (
                <li key={`${check.id}-${index}`} data-pcw-check-id={check.id} data-pcw-check-severity={check.severity} style={{ opacity: check.severity === 'info' ? 0.75 : 1 }}>
                  <span style={{ fontWeight: check.severity === 'block' ? 600 : 400 }}>{check.severity === 'block' ? '阻断' : check.severity === 'warn' ? '提醒' : '信息'}</span>
                  {' · '}{check.id}：{check.message}
                </li>
              ))}
            </ul>
          )}
        </div>
      ))}
    </div>
  )
}
