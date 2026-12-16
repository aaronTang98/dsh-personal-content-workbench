// Secret registry + text redaction shared by credential store, logging and snapshots.
const VALUE_PATTERNS = [
  [/access_token=[^&\s]+/gi, 'access_token=[REDACTED]'],
  [/secret=[^&\s]+/gi, 'secret=[REDACTED]'],
  [/X-Auth-Token\s*[:=]\s*[^\s,;]+/gi, 'X-Auth-Token: [REDACTED]'],
  [/Authorization\s*:\s*[^\r\n]+/gi, 'Authorization: [REDACTED]'],
]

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
