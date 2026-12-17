import * as React from 'react'

// Icon-only button primitive with mandatory accessible name.
export function IconButton({ label, className = '', type = 'button', disabled = false, loading = false, children, ...rest }) {
  if (!label || typeof label !== 'string' || label.trim() === '') {
    throw new Error('IconButton requires a non-empty accessible label')
  }
  return (
    <button
      type={type}
      className={`pcw-icon-btn ${className}`.trim()}
      aria-label={label}
      title={rest.title ?? label}
      disabled={Boolean(disabled || loading)}
      aria-busy={loading ? 'true' : undefined}
      {...rest}
    >
      {children}
    </button>
  )
}
