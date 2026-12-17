// Strict JSON lossless validator matching DSH tool output rules (own undefined/NaN/Infinity/function/symbol/bigint/cycles/non-plain objects/sparse arrays rejected before JSON.stringify).
export function validateDshLossless(value, path = '$', seen = new Set()) {
  const type = typeof value
  if (type === 'undefined') return { ok: false, path, reason: 'undefined' }
  if (type === 'function' || type === 'symbol' || type === 'bigint') return { ok: false, path, reason: type }
  if (type === 'number' && !Number.isFinite(value)) return { ok: false, path, reason: Number.isNaN(value) ? 'NaN' : 'Infinity' }
  if (value === null || type === 'string' || type === 'boolean' || type === 'number') return { ok: true }
  if (seen.has(value)) return { ok: false, path, reason: 'cycle' }
  if (Array.isArray(value)) {
    seen.add(value)
    for (let i = 0; i < value.length; i += 1) {
      if (!Object.prototype.hasOwnProperty.call(value, i)) return { ok: false, path: `${path}[${i}]`, reason: 'sparse-array' }
      const result = validateDshLossless(value[i], `${path}[${i}]`, seen)
      if (!result.ok) return result
    }
    seen.delete(value)
    return { ok: true }
  }
  if (type === 'object') {
    const proto = Object.getPrototypeOf(value)
    if (proto !== Object.prototype && proto !== null) {
      const tag = Object.prototype.toString.call(value)
      return { ok: false, path, reason: `non-plain-object:${tag}` }
    }
    seen.add(value)
    for (const key of Object.keys(value)) {
      if (!Object.prototype.hasOwnProperty.call(value, key)) continue
      if (value[key] === undefined) return { ok: false, path: `${path}.${key}`, reason: 'own-undefined' }
      const result = validateDshLossless(value[key], `${path}.${key}`, seen)
      if (!result.ok) return result
    }
    seen.delete(value)
    return { ok: true }
  }
  return { ok: false, path, reason: type }
}

export function assertDshLossless(value, label = '$') {
  const result = validateDshLossless(value, label)
  if (!result.ok) throw new Error(`DSH lossless JSON violation at ${result.path}: ${result.reason}`)
  return true
}
