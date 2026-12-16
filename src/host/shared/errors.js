export const STATUS_BY_CODE = {
  bad_request: 400,
  unauthorized: 401,
  forbidden: 403,
  not_found: 404,
  conflict: 409,
  invalid_state_transition: 409,
  review_blocked: 409,
  preview_required: 409,
  capability_unavailable: 409,
  credential_missing: 409,
  not_retryable: 409,
  needs_confirmation: 428,
  confirm_invalid: 410,
  confirm_digest_mismatch: 409,
  preflight_failed: 422,
  unsupported_document: 422,
  busy: 429,
  external_auth: 502,
  external_http: 502,
  external_timeout: 504,
  migration_failed: 503,
  internal: 500,
  production_data_dir_forbidden: 400,
  secret_leak: 500,
  config_invalid: 400,
  snapshot_invalid: 400,
  snapshot_not_found: 404,
  invalid_dsh_credential_key: 400,
  unknown_credential_key: 400,
  credential_store_insecure: 500,
  dsh_backend_unavailable: 503,
  confirm_required: 400,
  invalid_gate: 400,
  invalid_token: 401,
  invalid_url: 400,
  file_not_found: 404,
  path_forbidden: 400,
}

export class AppError extends Error {
  constructor(code, message, details, status) {
    super(message || code)
    this.name = 'AppError'
    this.code = code
    this.status = status ?? STATUS_BY_CODE[code] ?? 500
    if (details !== undefined) this.details = details
  }
}

export function createError(code, message, details, status) {
  return new AppError(code, message, details, status)
}

export function isAppError(error) {
  return error instanceof AppError || (error && typeof error.code === 'string' && typeof error.status === 'number' && typeof error.message === 'string')
}

export function normalizeError(error, fallbackCode = 'internal') {
  if (error instanceof AppError) return error
  if (error && typeof error.code === 'string' && error.code !== 'ERR_ASSERTION' && STATUS_BY_CODE[error.code]) {
    return new AppError(error.code, error.message, error.details, error.status ?? STATUS_BY_CODE[error.code])
  }
  return new AppError(fallbackCode, String(error?.message ?? error ?? 'internal error'))
}

export function errorEnvelope(error) {
  const appError = normalizeError(error)
  const envelope = { ok: false, code: appError.code, message: appError.message }
  if (appError.details !== undefined) envelope.details = appError.details
  return envelope
}
