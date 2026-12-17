import * as React from 'react'
import { Button } from './components/Button.jsx'
import { IconButton } from './components/IconButton.jsx'

export { Button, IconButton }

export const PcwUiContext = React.createContext({ notify: () => {} })
export function usePcwUi() { return React.useContext(PcwUiContext) }

import { ARTICLE_STATUS, TASK_STATUS, PUBLICATION_STATUS, IDEA_STATUS, TIER_LABEL, CHANNEL_LABEL, GATE_LABEL, LINK_KIND_LABEL, SEVERITY_LABEL, labelOf, articleStatusLabel, taskStatusLabel, publicationStatusLabel, ideaStatusLabel, tierLabel, channelLabel, linkKindLabel, severityLabel, statusTone, formatTime, formatBytes, shortHash, sourceLabel, jobTypeLabel, jobStatusLabel, backupReasonLabel, snapshotFormatLabel, authorLabel, credentialSourceLabel, configFieldLabel } from './ui-helpers.js'
export { ARTICLE_STATUS, TASK_STATUS, PUBLICATION_STATUS, IDEA_STATUS, TIER_LABEL, CHANNEL_LABEL, GATE_LABEL, LINK_KIND_LABEL, SEVERITY_LABEL, labelOf, articleStatusLabel, taskStatusLabel, publicationStatusLabel, ideaStatusLabel, tierLabel, channelLabel, linkKindLabel, severityLabel, statusTone, formatTime, formatBytes, shortHash, sourceLabel, jobTypeLabel, jobStatusLabel, backupReasonLabel, snapshotFormatLabel, authorLabel, credentialSourceLabel, configFieldLabel }

export function Badge({ tone = 'neutral', children, dot = false, className = '', ...rest }) {
  return (
    <span className={`pcw-badge pcw-badge-${tone} ${className}`.trim()} {...rest}>
      {dot && <span className="pcw-badge-dot" aria-hidden="true" />}
      {children}
    </span>
  )
}

export function StatusBadge({ value, label, tone, ...rest }) {
  return <Badge tone={tone ?? statusTone(value)} {...rest}>{label ?? value ?? '未知'}</Badge>
}

export const Tag = Badge
export const Section = Card
export const FormField = Field
export const Input = TextInput
export const ErrorState = ErrorBanner

export function Spinner({ label = '加载中…' }) {
  return (
    <span className="pcw-spinner-wrap" role="status">
      <span className="pcw-spinner" aria-hidden="true" />
      <span>{label}</span>
    </span>
  )
}

export function Skeleton({ lines = 3, label = '正在加载' }) {
  return (
    <div className="pcw-skeleton" role="status" aria-label={label} data-pcw-skeleton="" aria-busy="true">
      {Array.from({ length: lines }).map((_, index) => (
        <span key={index} className={`pcw-skeleton-line pcw-skeleton-line-${(index % 3) + 1}`} />
      ))}
    </div>
  )
}

export function EmptyState({ title, description, action, icon = '○', name = 'empty' }) {
  return (
    <div className="pcw-empty" role="status" data-pcw-empty={name}>
      <span className="pcw-empty-icon" aria-hidden="true">{icon}</span>
      <strong className="pcw-empty-title">{title}</strong>
      {description && <div className="pcw-empty-desc">{description}</div>}
      {action && <div className="pcw-empty-action" data-pcw-empty-action="">{action}</div>}
    </div>
  )
}

export function ErrorBanner({ error, onRetry, retryLabel = '重试', fullPage = false, errorState = false, staleBanner = false }) {
  if (!error) return null
  return (
    <div
      className={fullPage ? 'pcw-card pcw-error-state' : 'pcw-alert pcw-alert-danger'}
      role="alert"
      data-pcw-error={error.code || ''}
      data-pcw-error-code={error.code || ''}
      data-pcw-stale-banner={staleBanner ? '' : undefined}
      data-pcw-error-state={errorState || fullPage ? '' : undefined}
    >
      <span className="pcw-alert-text">{error.message || '操作失败，请稍后重试。'}</span>
      {onRetry && <Button size="sm" variant={fullPage ? 'primary' : 'ghost'} data-pcw-retry="" onClick={onRetry}>{retryLabel}</Button>}
    </div>
  )
}

export function Card({ as: Tag = 'section', title, subtitle, actions, children, className = '', ...rest }) {
  return (
    <Tag className={`pcw-card ${className}`.trim()} {...rest}>
      {(title || subtitle || actions) && (
        <div className="pcw-card-head">
          <div className="pcw-card-heading">
            {title && <h3 className="pcw-card-title">{title}</h3>}
            {subtitle && <div className="pcw-card-subtitle">{subtitle}</div>}
          </div>
          {actions && <div className="pcw-card-actions">{actions}</div>}
        </div>
      )}
      <div className="pcw-card-body">{children}</div>
    </Tag>
  )
}

export function PageHeader({ title, summary, actions, level = 2 }) {
  const Heading = level === 1 ? 'h1' : 'h2'
  return (
    <header className="pcw-page-head">
      <div className="pcw-page-heading">
        <Heading className="pcw-page-title">{title}</Heading>
        {summary && <p className="pcw-page-summary">{summary}</p>}
      </div>
      {actions && <div className="pcw-page-actions">{actions}</div>}
    </header>
  )
}

export function Field({ label, hint, htmlFor, children, className = '' }) {
  return (
    <div className={`pcw-field ${className}`.trim()}>
      <label className="pcw-field-label" htmlFor={htmlFor}>{label}</label>
      {children}
      {hint && <span className="pcw-field-hint">{hint}</span>}
    </div>
  )
}

export function TextInput({ className = '', ...rest }) {
  return <input className={`pcw-input ${className}`.trim()} {...rest} />
}

export function Select({ className = '', children, ...rest }) {
  return <select className={`pcw-select ${className}`.trim()} {...rest}>{children}</select>
}

export function Textarea({ className = '', ...rest }) {
  return <textarea className={`pcw-textarea ${className}`.trim()} {...rest} />
}

export function Toast({ toast, onDismiss }) {
  if (!toast) return null
  const tone = toast.tone || 'info'
  return (
    <div className={`pcw-toast pcw-toast-${tone}`} role={tone === 'danger' || tone === 'error' ? 'alert' : 'status'} aria-live="polite" data-pcw-toast={tone} data-pcw-toast-kind={tone}>
      <span className="pcw-toast-text">{toast.message}</span>
      <IconButton label="关闭提示" className="pcw-icon-btn-sm" data-pcw-toast-close="" onClick={onDismiss}>×</IconButton>
    </div>
  )
}

export function InlineNotice({ tone = 'info', children, role = 'status', ...rest }) {
  return (
    <div className={`pcw-alert pcw-alert-${tone}`} role={role} {...rest}>
      <span className="pcw-alert-text">{children}</span>
    </div>
  )
}

export function useMediaQuery(query) {
  const getMatch = () => (typeof window !== 'undefined' && typeof window.matchMedia === 'function' ? window.matchMedia(query).matches : false)
  const [matches, setMatches] = React.useState(getMatch)
  React.useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return undefined
    const media = window.matchMedia(query)
    const onChange = () => setMatches(media.matches)
    onChange()
    if (typeof media.addEventListener === 'function') { media.addEventListener('change', onChange); return () => media.removeEventListener('change', onChange) }
    if (typeof media.addListener === 'function') { media.addListener(onChange); return () => media.removeListener(onChange) }
    return undefined
  }, [query])
  return matches
}

export function ExpandableRaw({ label = '查看原始 JSON', children }) {
  return (
    <details className="pcw-details">
      <summary>{label}</summary>
      <pre className="pcw-code">{children}</pre>
    </details>
  )
}

export function CodeBlock({ children, className = '', ...rest }) {
  return <pre className={`pcw-code ${className}`.trim()} {...rest}>{children}</pre>
}

export function LogViewer({ text, emptyText = '（暂无日志）', className = '', ...rest }) {
  return <pre className={`pcw-code pcw-log-viewer ${className}`.trim()} {...rest}>{text || emptyText}</pre>
}

export function DescriptionList({ items = [], className = '' }) {
  return (
    <dl className={`pcw-kv ${className}`.trim()}>
      {items.map((item) => (
        <React.Fragment key={item.label}>
          <dt>{item.label}</dt>
          <dd className={item.mono ? 'pcw-mono pcw-break' : 'pcw-break'}>{item.value}</dd>
        </React.Fragment>
      ))}
    </dl>
  )
}

export function Table({ caption, children, className = '', ...rest }) {
  return (
    <div className="pcw-table-wrap" data-pcw-table-scroll="">
      <table className={`pcw-table ${className}`.trim()} {...rest}>
        {caption && <caption className="pcw-caption">{caption}</caption>}
        {children}
      </table>
    </div>
  )
}
