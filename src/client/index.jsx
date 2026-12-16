import * as React from 'react'

// DSH web client plugin: export inject=['slots'] + apply(ctx).
export const inject = ['slots']

export const PANEL_ID = 'personal-content-workbench'

export function PcwIcon() {
  return (
    <svg
      width="18"
      height="18"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <rect x="3.5" y="4" width="17" height="16" rx="2.5" />
      <path d="M8 9h8M8 12.5h8M8 16h5" />
    </svg>
  )
}

export function WorkbenchPanel() {
  const [state, setState] = React.useState({ phase: 'loading', status: 0, json: null, error: '' })

  React.useEffect(() => {
    let alive = true
    fetch('/content-api/ping', {
      method: 'GET',
      headers: { accept: 'application/json' },
      credentials: 'same-origin',
      cache: 'no-store',
    })
      .then(async (response) => {
        const json = await response.json().catch(() => null)
        if (!alive) return
        setState({
          phase: response.ok && json && json.ok === true ? 'ok' : 'error',
          status: response.status,
          json,
          error: '',
        })
      })
      .catch((error) => {
        if (!alive) return
        setState({ phase: 'error', status: 0, json: null, error: String(error?.message ?? error) })
      })
    return () => {
      alive = false
    }
  }, [])

  const pong = state.json?.data?.pong === true
  const summary =
    state.phase === 'loading'
      ? '正在连接 /content-api/ping …'
      : state.phase === 'ok'
        ? `ping 成功（HTTP ${state.status}）：${pong ? 'pong: true' : 'pong 缺失'}`
        : `ping 失败（HTTP ${state.status || 'ERR'}）：${state.error || state.json?.message || '未知错误'}`

  return (
    <div
      data-pcw-panel="main"
      style={{
        padding: '20px 24px',
        display: 'flex',
        flexDirection: 'column',
        gap: 12,
        color: 'var(--dsw-alias-label-primary, inherit)',
      }}
    >
      <h2 style={{ margin: 0, fontSize: 18, fontWeight: 600 }}>内容工作台</h2>
      <div data-pcw-ping-status={state.phase} style={{ fontSize: 13, opacity: 0.85 }}>
        {summary}
      </div>
      <pre
        data-pcw-ping-body=""
        style={{
          margin: 0,
          padding: 12,
          borderRadius: 8,
          border: '1px solid var(--dsw-alias-border-secondary, rgba(128, 128, 128, 0.3))',
          fontSize: 12,
          whiteSpace: 'pre-wrap',
          overflow: 'auto',
        }}
      >
        {JSON.stringify(state.json, null, 2)}
      </pre>
    </div>
  )
}

export function apply(ctx) {
  const disposers = []
  disposers.push(
    ctx.slots.inject('main', () =>
      ctx.slots.register({ name: 'main', key: PANEL_ID }, WorkbenchPanel),
    ),
  )
  disposers.push(
    ctx.slots.inject('sidebar.panellist', () =>
      ctx.slots.register(
        { name: 'sidebar.panellist', id: PANEL_ID, order: 14, label: () => '内容工作台' },
        PcwIcon,
      ),
    ),
  )
  const disposeAll = () => {
    for (const dispose of disposers.splice(0).reverse()) {
      if (typeof dispose === 'function') dispose()
    }
  }
  if (typeof ctx.effect === 'function') ctx.effect(() => disposeAll)
  return disposeAll
}
