import * as React from 'react'

// Unified button primitive. This is the only place (with IconButton.jsx) where a raw <button> may exist.
export function Button({
  variant = 'secondary',
  size = 'md',
  className = '',
  type = 'button',
  loading = false,
  disabled = false,
  children,
  ...rest
}) {
  const isRaw = variant === 'raw'
  const classes = isRaw
    ? `pcw-raw-btn ${className}`.trim()
    : `pcw-btn pcw-btn-${variant} pcw-btn-${size} ${className}`.trim()
  const isDisabled = Boolean(disabled || loading)
  return (
    <button
      type={type}
      className={classes}
      disabled={isDisabled}
      aria-busy={loading ? 'true' : undefined}
      data-pcw-busy={loading ? 'true' : undefined}
      {...rest}
    >
      {loading ? '处理中…' : children}
    </button>
  )
}
