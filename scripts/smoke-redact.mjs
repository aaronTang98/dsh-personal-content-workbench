// OBS-13: redact/scan smoke evidence for auth tokens, cookies, secrets, Bearer and Authorization values.
export function redactSensitive(text) {
  return String(text ?? '')
    .replace(/token=[A-Za-z0-9_-]+/g, 'token=[REDACTED]')
    .replace(/dsh-auth-[A-Za-z0-9_-]+/g, 'dsh-auth-[REDACTED]')
    .replace(/\b(cookie|secret|api[_-]?key|access[_-]?token)=([A-Za-z0-9._~+\/-]+)/gi, '$1=[REDACTED]')
    .replace(/\bBearer\s+[A-Za-z0-9._~+\/-]+/gi, 'Bearer [REDACTED]')
    .replace(/(Authorization\s*[:=]\s*)(?:Bearer\s+)?[A-Za-z0-9._~+\/-]+/gi, '$1[REDACTED]')
}

export const SENSITIVE_LEAK_RE = /token=(?!\[REDACTED\])[A-Za-z0-9_-]+|dsh-auth-(?!\[REDACTED\])[A-Za-z0-9_-]+|\b(?:cookie|secret|api[_-]?key|access[_-]?token)=(?!\[REDACTED\])[A-Za-z0-9._~+\/-]+|\bBearer\s+(?!\[REDACTED\])[A-Za-z0-9._~+\/-]+|Authorization\s*[:=]\s*(?!\[REDACTED\])[A-Za-z0-9._~+\/-]+/i

export function findSensitiveLeak(text) {
  const s = String(text ?? '')
  const m = SENSITIVE_LEAK_RE.exec(s)
  return m ? m[0] : null
}
