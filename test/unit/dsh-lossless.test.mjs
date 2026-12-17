import test from 'node:test'
import assert from 'node:assert/strict'
import { validateDshLossless, assertDshLossless } from '../helpers/dsh-lossless.mjs'

test('DSH lossless JSON validator: accepts plain JSON and rejects undefined/NaN/Infinity/function/symbol/bigint/cycle/sparse/non-plain', () => {
  assert.equal(validateDshLossless({ ok: true, items: [1, 'a', null, false], nested: { note: '仅导出（草稿推送后置）' } }).ok, true)
  assert.equal(assertDshLossless({ a: [1, 2, 3] }), true)
  const bads = [
    [{ a: undefined }, 'own-undefined'],
    [{ a: [undefined] }, 'undefined'],
    [{ a: Number.NaN }, 'NaN'],
    [{ a: Infinity }, 'Infinity'],
    [{ a: -Infinity }, 'Infinity'],
    [{ a: () => {} }, 'function'],
    [{ a: Symbol('x') }, 'symbol'],
    [{ a: 1n }, 'bigint'],
    [{ d: new Date() }, 'non-plain-object'],
    [{ m: new Map() }, 'non-plain-object'],
    [{ s: new Set() }, 'non-plain-object'],
    [{ b: Buffer.from('x') }, 'non-plain-object'],
  ]
  for (const [value, reason] of bads) {
    const result = validateDshLossless(value)
    assert.equal(result.ok, false, JSON.stringify(Object.keys(value)))
    if (reason === 'non-plain-object') assert.ok(result.reason.startsWith('non-plain-object'))
    else assert.equal(result.reason, reason)
  }
  const cyclic = { a: 1 }
  cyclic.self = cyclic
  assert.equal(validateDshLossless(cyclic).reason, 'cycle')
  const sparse = []
  sparse[1] = 'x'
  assert.equal(validateDshLossless(sparse).reason, 'sparse-array')
  const oldBug = { channels: [{ id: 'jianshu', note: undefined }, { id: 'wechat', note: '仅导出（草稿推送后置）' }] }
  assert.equal(validateDshLossless(oldBug).ok, false)
  assert.equal(validateDshLossless(oldBug).reason, 'own-undefined')
  const fixed = { channels: [{ id: 'jianshu' }, { id: 'wechat', note: '仅导出（草稿推送后置）' }] }
  assert.equal(validateDshLossless(fixed).ok, true)
})
