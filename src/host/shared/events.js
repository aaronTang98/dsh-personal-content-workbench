// Event emission adapter used by domain services; T3 supplies the DB-backed event service.
export const DEFAULT_ACTOR = Object.freeze({ type: 'ui', id: 'local' })

export function cloneActor(actor) {
  if (!actor || typeof actor !== 'object') return { ...DEFAULT_ACTOR }
  const type = typeof actor.type === 'string' && actor.type.length > 0 ? actor.type : 'ui'
  const id = typeof actor.id === 'string' && actor.id.length > 0 ? actor.id : 'local'
  return { ...actor, type, id }
}

export function resolveEventActor(actor, resolveActor) {
  if (actor && typeof actor === 'object') return cloneActor(actor)
  if (typeof resolveActor === 'function') {
    try {
      const resolved = resolveActor()
      if (resolved && typeof resolved === 'object') return cloneActor(resolved)
    } catch { /* ignore */ }
  }
  return { ...DEFAULT_ACTOR }
}

export function emitEvent(events, event) {
  if (!events) return null
  const payload = { ...event, actor: cloneActor(event.actor) }
  if (typeof events === 'function') return events(payload)
  if (typeof events.emit === 'function') return events.emit(payload)
  if (typeof events.record === 'function') return events.record(payload)
  return null
}
