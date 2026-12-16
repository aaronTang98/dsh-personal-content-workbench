// Secret registry + text/value redaction shared by credential store, logging, events, artifacts and snapshots.
const VALUE_PATTERNS = [
  [/access_token=(?!\[REDACTED\])[^&\s"']+/gi, 'access_token=[REDACTED]'],
  [/secret=(?!\[REDACTED\])[^&\s"']+/gi, 'secret=[REDACTED]'],
  [/X-Auth-Token\s*[:=]\s*(?!\[REDACTED\])[^\s,;"']+/gi, 'X-Auth-Token: [REDACTED]'],
  [/Authorization\s*:\s*(?!\[REDACTED\])[^\r\n"']+/gi, 'Authorization: [REDACTED]'],
]

const SENSITIVE_KEY_PATTERN = /(token|secret|password|authorization|cookie|api[_-]?key)/i

export function createSecretsRegistry() {
  const values = new Set()
  return {
    register(value) {
      if (typeof value === 'string' && value.length > 0) values.add(value)
    },
    unregister(value) {
      values.delete(value)
    },
    clear() {
      values.clear()
    },
    list() {
      return [...values]
    },
    redact(text) {
      return redactText(text, [...values])
    },
    has(value) {
      return values.has(value)
    },
  }
}

function knownValuesOf(registryOrValues) {
  if (Array.isArray(registryOrValues)) return registryOrValues.filter((v) => typeof v === 'string' && v.length > 0)
  if (registryOrValues && typeof registryOrValues.list === 'function') {
    return registryOrValues.list().filter((v) => typeof v === 'string' && v.length > 0)
  }
  return []
}

export function redactText(text, registryOrValues = []) {
  let output = typeof text === 'string' ? text : String(text ?? '')
  const known = knownValuesOf(registryOrValues).sort((a, b) => b.length - a.length)
  for (const value of known) {
    if (output.includes(value)) output = output.split(value).join('[REDACTED]')
  }
  for (const [pattern, replacement] of VALUE_PATTERNS) {
    output = output.replace(pattern, replacement)
  }
  return output
}

// Recursively redact a JSON-like value (nested objects/arrays) for logs, events, artifacts and export meta.
export function redactValue(value, registryOrValues = [], key = null) {
  if (key !== null && SENSITIVE_KEY_PATTERN.test(String(key))) return '[REDACTED]'
  if (typeof value === 'string') return redactText(value, registryOrValues)
  if (Array.isArray(value)) return value.map((item) => redactValue(item, registryOrValues))
  if (value && typeof value === 'object') {
    const out = {}
    for (const [childKey, childValue] of Object.entries(value)) {
      out[childKey] = redactValue(childValue, registryOrValues, childKey)
    }
    return out
  }
  return value
}

export function assertNoSecrets(text, registryOrValues = []) {
  const known = knownValuesOf(registryOrValues)
  for (const value of known) {
    if (text.includes(value)) {
      const error = new Error('snapshot/output contains a registered secret value')
      error.code = 'secret_leak'
      throw error
    }
  }
  return true
}
