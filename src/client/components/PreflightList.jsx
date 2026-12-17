import * as React from 'react'
import { Badge, Card, EmptyState, GATE_LABEL, SEVERITY_LABEL, channelLabel, severityLabel } from '../ui.jsx'

function CheckRow({ check, index }) {
  const tone = check.severity === 'block' ? 'danger' : check.severity === 'warn' ? 'warn' : 'info'
  return (
    <li className={`pcw-check pcw-check-${tone}`} data-pcw-check-id={check.id} data-pcw-check-severity={check.severity}>
      <Badge tone={tone}>{severityLabel(check.severity)}</Badge>
      <span className="pcw-break"><span className="pcw-mono">{check.id}</span>：{check.message}</span>
    </li>
  )
}

export function PreflightList({ results = [], compact = false }) {
  if (!Array.isArray(results) || results.length === 0) {
    return (
      <div data-pcw-preflight-empty="">
        <EmptyState name="publish-preflight-empty" title="尚未运行预检" description="选择文章与渠道后点击运行预检；阻断项会优先显示。" icon="✓" />
      </div>
    )
  }
  return (
    <div data-pcw-preflight-list="" className="pcw-stack">
      {results.map((result) => {
        const checks = result.checks ?? []
        const blocks = checks.filter((check) => check.severity === 'block')
        const warns = checks.filter((check) => check.severity === 'warn')
        const infos = checks.filter((check) => check.severity !== 'block' && check.severity !== 'warn')
        return (
          <Card
            key={result.channelId}
            title={`${channelLabel(result.channelId)} · 预检结果`}
            subtitle={`adapter：${result.adapterId || '—'}`}
            data-pcw-preflight-channel={result.channelId}
          >
            <div className="pcw-row">
              {Object.entries(result.gateStatus ?? {}).map(([gate, pass]) => (
                <Badge key={gate} tone={pass ? 'success' : 'danger'} data-pcw-gate={gate}>
                  {GATE_LABEL[gate] ?? gate}：{pass ? '通过' : '阻断'}
                </Badge>
              ))}
              {blocks.length > 0 && <Badge tone="danger" dot>阻断 {blocks.length}</Badge>}
              {warns.length > 0 && <Badge tone="warn">提醒 {warns.length}</Badge>}
            </div>
            {!compact && (
              <>
                {blocks.length > 0 && (
                  <div>
                    <div className="pcw-caption pcw-mb-4">阻断项（需先处理）</div>
                    <ul className="pcw-list">{blocks.map((check, index) => <CheckRow key={`${check.id}-${index}`} check={check} index={index} />)}</ul>
                  </div>
                )}
                {warns.length > 0 && (
                  <div>
                    <div className="pcw-caption pcw-mb-4">提醒</div>
                    <ul className="pcw-list">{warns.map((check, index) => <CheckRow key={`${check.id}-${index}`} check={check} index={index} />)}</ul>
                  </div>
                )}
                {infos.length > 0 && (
                  <div>
                    <div className="pcw-caption pcw-mb-4">信息</div>
                    <ul className="pcw-list">{infos.map((check, index) => <CheckRow key={`${check.id}-${index}`} check={check} index={index} />)}</ul>
                  </div>
                )}
                {checks.length === 0 && <div className="pcw-muted">本次预检没有额外检查项。</div>}
              </>
            )}
          </Card>
        )
      })}
    </div>
  )
}
