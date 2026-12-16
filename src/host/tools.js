// Tool definitions are populated by T5/T6; T1 provides the registry wrapper and schema guard.
import { assertContentToolDefinition } from './tools/schema.js'

export { assertContentToolDefinition, assertToolSchema, validateToolSchema, ToolSchemaError } from './tools/schema.js'

export function createContentTools(_services) {
  // Phase 1 content_* tools are added in T5/T6; keep the factory contract stable from T1.
  return []
}

export function registerContentTools(ctx, tools = []) {
  const disposers = []
  try {
    for (const tool of tools) {
      assertContentToolDefinition(tool)
      const dispose = ctx.tools.register(tool)
      if (typeof dispose === 'function') disposers.push(dispose)
    }
  } catch (error) {
    for (const dispose of disposers.splice(0).reverse()) {
      try { dispose() } catch { /* ignore */ }
    }
    throw error
  }
  return () => {
    for (const dispose of disposers.splice(0).reverse()) {
      try { dispose() } catch { /* ignore */ }
    }
  }
}
