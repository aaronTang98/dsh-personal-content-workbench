import { createError } from '../shared/errors.js'

export const ACTOR_TYPES = ['ui', 'agent', 'system', 'test']
export const DEFAULT_UI_ACTOR = Object.freeze({ type: 'ui', id: 'ui:local' })

export function isValidActor(actor) {
  return Boolean(
    actor && typeof actor === 'object' && !Array.isArray(actor) &&
    ACTOR_TYPES.includes(actor.type) &&
    typeof actor.id === 'string' && actor.id.trim().length > 0,
  )
}

export function normalizeActor(actor) {
  if (!isValidActor(actor)) {
    throw createError('bad_request', 'actor 形状非法（需要 {type: ui|agent|system|test, id: 非空字符串}）', { field: 'actor' })
  }
  return { type: actor.type, id: actor.id.trim() }
}

export function assertValidActor(actor) {
  normalizeActor(actor)
  return true
}

export function actorString(actor) {
  if (actor === null || actor === undefined) return null
  const normalized = normalizeActor(actor)
  return `${normalized.type}:${normalized.id}`
}
