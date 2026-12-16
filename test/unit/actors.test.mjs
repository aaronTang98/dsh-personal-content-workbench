import test from 'node:test'
import assert from 'node:assert/strict'
import { ACTOR_TYPES, DEFAULT_UI_ACTOR, isValidActor, normalizeActor, assertValidActor } from '../../src/host/domain/actors.js'

test('actor shapes: valid ui/agent/system/test accepted, malformed/unknown rejected', () => {
  assert.deepEqual(ACTOR_TYPES, ['ui', 'agent', 'system', 'test'])
  assert.deepEqual(DEFAULT_UI_ACTOR, { type: 'ui', id: 'ui:local' })
  for (const actor of [
    { type: 'ui', id: 'ui:local' },
    { type: 'agent', id: 'content_refresh_yuque' },
    { type: 'system', id: 'system' },
    { type: 'test', id: 'test-1' },
  ]) {
    assert.equal(isValidActor(actor), true)
    assert.equal(assertValidActor(actor), true)
    assert.deepEqual(normalizeActor(actor), { type: actor.type, id: actor.id })
  }
  for (const bad of [
    null,
    undefined,
    'ui:local',
    {},
    { type: 'ui' },
    { type: 'ui', id: '' },
    { type: 'ui', id: '   ' },
    { type: 'robot', id: 'x' },
    { type: 'ui', id: 123 },
    [],
  ]) {
    assert.equal(isValidActor(bad), false, JSON.stringify(bad))
    assert.throws(() => normalizeActor(bad), (error) => error?.code === 'bad_request' && error?.status === 400)
    assert.throws(() => assertValidActor(bad), (error) => error?.code === 'bad_request')
  }
  // extra fields are stripped from normalized actor shape
  assert.deepEqual(normalizeActor({ type: 'ui', id: 'alice', displayName: 'Alice' }), { type: 'ui', id: 'alice' })
})
