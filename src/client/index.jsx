import * as React from 'react'
import { createContentApi, createPoller } from './api.js'
import { Dashboard } from './pages/Dashboard.jsx'
import { Ideas } from './pages/Ideas.jsx'
import { Pipeline } from './pages/Pipeline.jsx'
import { ArticleDetail } from './pages/ArticleDetail.jsx'
import { PublishRun } from './pages/PublishRun.jsx'
import { ChannelsSettings } from './pages/ChannelsSettings.jsx'
import { Button, ErrorBanner, PcwUiContext, Skeleton, Toast } from './ui.jsx'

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

function phaseText(state) {
  if (state.phase === 'loading') return '正在加载状态…'
  if (state.phase === 'error') return '状态加载失败'
  if (state.phase === 'stale') return '刷新失败，展示上次数据'
  return state.notModifiedCount > 0 ? `已同步（数据未变更 ${state.notModifiedCount} 次）` : '已同步'
}

export function WorkbenchPanel({ initialView = 'dashboard', pollIntervalMs = 2500, fetchImpl } = {}) {
  const api = React.useMemo(() => createContentApi({ fetchImpl }), [fetchImpl])
  const [view, setView] = React.useState(initialView)
  const [selectedArticleId, setSelectedArticleId] = React.useState(null)
  const [selectedPublicationId, setSelectedPublicationId] = React.useState(null)
  const [reloadKey, setReloadKey] = React.useState(0)
  const [toast, setToast] = React.useState(null)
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
  const notify = (message, tone = 'info') => setToast({ message, tone })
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
  const fatalError = state.phase === 'error' && !state.data
  const uiValue = React.useMemo(() => ({ notify }), [])

  return (
    <PcwUiContext.Provider value={uiValue}>
      <div data-pcw-panel="main" className="pcw-root">
        <header className="pcw-shell-head">
          <div className="pcw-brand">
            <span className="pcw-brand-icon"><PcwIcon /></span>
            <div>
              <h1 className="pcw-shell-title">内容工作台</h1>
              <div className="pcw-shell-sub">个人内容流水线 · 选题、版本、预检、发布与修订</div>
            </div>
            <span className="pcw-brand-dot" aria-hidden="true" />
          </div>
          <div className="pcw-shell-status">
            <a className="pcw-skip-link" href="#pcw-main-content" data-pcw-skip-link="">跳到主要内容</a>
            <span className="pcw-phase" data-pcw-state-phase={state.phase}>
              {phaseText(state)}{state.phase === 'ready' && state.data?.revision !== undefined ? ` · 数据版本 ${state.data.revision}` : ''}
            </span>
            <Button variant="secondary" data-pcw-refresh="" onClick={refresh}>刷新状态</Button>
          </div>
        </header>
        {error && !fatalError && (
          <ErrorBanner error={error} onRetry={refresh} staleBanner={state.phase === 'stale'} />
        )}
        <nav className="pcw-nav" aria-label="内容工作台视图">
          {VIEWS.map((item) => (
            <div key={item.id} className="pcw-nav-item">
              <Button
                variant="ghost"
                className="pcw-nav-btn"
                data-pcw-nav={item.id}
                aria-current={view === item.id ? 'page' : undefined}
                aria-label={item.label}
                onClick={() => setView(item.id)}
              >
                {item.label}
              </Button>
            </div>
          ))}
        </nav>
        <main id="pcw-main-content" tabIndex={-1} data-pcw-view-container="" className="pcw-view-container" aria-busy={state.phase === 'loading' ? 'true' : undefined}>
          {fatalError ? (
            <ErrorBanner error={error} onRetry={refresh} fullPage errorState />
          ) : state.phase === 'loading' && !state.data ? (
            <Skeleton lines={6} label="正在加载内容工作台" />
          ) : (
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
          )}
        </main>
        <Toast toast={toast} onDismiss={() => setToast(null)} />
      </div>
    </PcwUiContext.Provider>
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
