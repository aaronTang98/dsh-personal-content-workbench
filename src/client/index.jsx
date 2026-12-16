import * as React from 'react'
import { createContentApi, createPoller } from './api.js'
import { Dashboard } from './pages/Dashboard.jsx'
import { Ideas } from './pages/Ideas.jsx'
import { Pipeline } from './pages/Pipeline.jsx'
import { ArticleDetail } from './pages/ArticleDetail.jsx'
import { PublishRun } from './pages/PublishRun.jsx'
import { ChannelsSettings } from './pages/ChannelsSettings.jsx'

// DSH web client plugin: export inject=['slots'] + apply(ctx).
export const inject = ['slots']

export const PANEL_ID = 'personal-content-workbench'

export const VIEWS = [
  { id: 'dashboard', label: '总览', Component: Dashboard },
  { id: 'ideas', label: '选题池', Component: Ideas },
  { id: 'pipeline', label: '文章流水线', Component: Pipeline },
  { id: 'article', label: '文章详情', Component: ArticleDetail },
  { id: 'publish', label: '发布执行', Component: PublishRun },
  { id: 'channels', label: '渠道与设置', Component: ChannelsSettings },
]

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

export function WorkbenchPanel({ initialView = 'dashboard', pollIntervalMs = 2500, fetchImpl } = {}) {
  const api = React.useMemo(() => createContentApi({ fetchImpl }), [fetchImpl])
  const [view, setView] = React.useState(initialView)
  const [selectedArticleId, setSelectedArticleId] = React.useState(null)
  const [selectedPublicationId, setSelectedPublicationId] = React.useState(null)
  const [reloadKey, setReloadKey] = React.useState(0)
  const [state, setState] = React.useState({ phase: 'loading', data: null, etag: null, error: null, notModifiedCount: 0 })

  React.useEffect(() => {
    let alive = true
    let currentEtag = null
    let hasData = false
    const poller = createPoller({
      intervalMs: pollIntervalMs,
      poll: () => api.getState({ ifNoneMatch: currentEtag }),
      onResult: (response) => {
        if (!alive) return
        if (response.ok && response.notModified) {
          setState((previous) => ({ ...previous, phase: 'ready', notModifiedCount: previous.notModifiedCount + 1 }))
          return
        }
        if (response.ok) {
          if (response.etag) currentEtag = response.etag
          hasData = true
          setState({ phase: 'ready', data: response.data, etag: response.etag, error: null, notModifiedCount: 0 })
          return
        }
        setState((previous) => ({
          ...previous,
          phase: hasData || previous.data ? 'stale' : 'error',
          error: response,
        }))
      },
      onError: (error) => {
        if (!alive) return
        setState((previous) => ({
          ...previous,
          phase: hasData || previous.data ? 'stale' : 'error',
          error: { code: 'network_error', message: '网络请求失败，请确认本地宿主正在运行。', details: { cause: String(error?.message ?? error) } },
        }))
      },
    })
    poller.start()
    return () => {
      alive = false
      poller.stop()
    }
  }, [api, pollIntervalMs, reloadKey])

  const refresh = () => setReloadKey((value) => value + 1)
  const openArticle = (articleId, nextView = 'article') => {
    setSelectedArticleId(articleId)
    setView(nextView)
  }
  const openPublish = (articleId, publicationId) => {
    if (articleId) setSelectedArticleId(articleId)
    if (publicationId) setSelectedPublicationId(publicationId)
    setView('publish')
  }
  const ActiveComponent = VIEWS.find((item) => item.id === view)?.Component ?? Dashboard
  const error = state.error

  return (
    <div
      data-pcw-panel="main"
      style={{
        padding: '16px 20px',
        display: 'flex',
        flexDirection: 'column',
        gap: 12,
        color: 'var(--dsw-alias-label-primary, inherit)',
        minHeight: 0,
      }}
    >
      <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
        <h2 style={{ margin: 0, fontSize: 18, fontWeight: 600 }}>内容工作台</h2>
        <span data-pcw-state-phase={state.phase} style={{ fontSize: 11, opacity: 0.75 }}>
          {state.phase === 'loading' ? '正在加载状态…' : state.phase === 'error' ? '状态加载失败' : state.phase === 'stale' ? '状态刷新失败（展示上次数据）' : `revision ${state.data?.revision ?? '—'} · 未变更 ${state.notModifiedCount} 次`}
        </span>
        <button type="button" data-pcw-refresh="" onClick={refresh}>刷新状态</button>
      </div>
      {error && (
        <div role="alert" data-pcw-error={error.code || ''} style={{ fontSize: 12, color: 'var(--dsw-alias-label-danger, #c44)' }}>
          {error.message || '状态加载失败'}
        </div>
      )}
      <nav aria-label="内容工作台视图" style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
        {VIEWS.map((item) => (
          <button
            key={item.id}
            type="button"
            data-pcw-nav={item.id}
            aria-current={view === item.id ? 'page' : undefined}
            onClick={() => setView(item.id)}
            style={{ fontWeight: view === item.id ? 700 : 400 }}
          >
            {item.label}
          </button>
        ))}
      </nav>
      <div data-pcw-view-container="" style={{ minHeight: 0 }}>
        <ActiveComponent
          api={api}
          state={state}
          onRefresh={refresh}
          onOpenArticle={openArticle}
          onOpenPublish={openPublish}
          articleId={selectedArticleId}
          publicationId={selectedPublicationId}
          onSelectPublication={setSelectedPublicationId}
          onRefreshState={refresh}
          onBack={() => setView('pipeline')}
        />
      </div>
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
