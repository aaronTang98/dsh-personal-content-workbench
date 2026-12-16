import test from 'node:test'
import assert from 'node:assert/strict'
import { validateToolSchema, assertToolSchema, assertContentToolDefinition, ToolSchemaError } from '../../src/host/tools/schema.js'
import { createContentTools, registerContentTools } from '../../src/host/tools.js'

const goodTool = {
  name: 'content_demo',
  description: 'demo tool',
  parameters: { type: 'object', properties: { id: { type: 'string', description: 'id' } }, required: ['id'], additionalProperties: false },
  output: {
    schema: { type: 'object', properties: { ok: { type: 'boolean' } }, required: ['ok'], additionalProperties: false },
    render: (_args, value) => [{ type: 'text', text: JSON.stringify(value) }],
  },
  async execute(args) { return { ok: true, id: args.id } },
}

test('raw JSON Schema subset accepts allowed keywords and rejects unsupported ones', () => {
  assert.equal(validateToolSchema(goodTool.parameters).ok, true)
  assert.equal(validateToolSchema({ type: 'string', enum: ['a', 'b'], description: 'x' }).ok, true)
  assert.equal(validateToolSchema({ oneOf: [{ type: 'string' }, { type: 'integer' }] }).ok, true)
  assert.equal(validateToolSchema({ type: 'array', items: { type: 'object', properties: { n: { type: 'number' } }, additionalProperties: true } }).ok, true)
  assert.equal(validateToolSchema({}).ok, true)

  for (const badSchema of [
    { type: 'string', minLength: 1 },
    { type: 'string', format: 'uuid' },
    { type: 'object', properties: {}, additionalProperties: 'yes' },
    { type: 'object', required: [1] },
    { type: 'array', items: { type: 'bogus' } },
    { type: 'string', oneOf: [{ type: 'string' }, { type: 'integer' }] },
    { type: 'object', properties: { a: { type: 'string', pattern: 'x' } } },
  ]) {
    const result = validateToolSchema(badSchema)
    assert.equal(result.ok, false, JSON.stringify(badSchema))
    assert.throws(() => assertToolSchema(badSchema), ToolSchemaError)
  }
})

test('assertContentToolDefinition validates register shape and rejects malformed definitions', () => {
  assert.equal(assertContentToolDefinition(goodTool), true)
  const badDefs = [
    { ...goodTool, name: 'bad_name' },
    { ...goodTool, description: '' },
    { ...goodTool, parameters: { type: 'string' } },
    { ...goodTool, output: { schema: { type: 'string', minLength: 1 }, render: () => [] } },
    { ...goodTool, output: { schema: { type: 'object' } } },
    { ...goodTool, execute: 'nope' },
  ]
  for (const bad of badDefs) assert.throws(() => assertContentToolDefinition(bad), ToolSchemaError)
})

test('createContentTools returns the 18 T5 content_* tools and registerContentTools registers/disposes with rollback', () => {
  const contentTools = createContentTools({})
  assert.equal(contentTools.length, 18)
  for (const tool of contentTools) assert.equal(assertContentToolDefinition(tool), true)
  const registered = new Map()
  const ctx = {
    tools: {
      register(tool) {
        if (registered.has(tool.name)) throw new Error('duplicate')
        registered.set(tool.name, tool)
        return () => registered.delete(tool.name)
      },
    },
  }
  const dispose = registerContentTools(ctx, [goodTool])
  assert.equal(registered.size, 1)
  assert.equal(registered.get('content_demo').parameters.type, 'object')
  dispose()
  assert.equal(registered.size, 0)

  assert.throws(() => registerContentTools(ctx, [goodTool, { ...goodTool, name: 'content_bad', parameters: { type: 'object', properties: { a: { type: 'string', minLength: 2 } } } }]), ToolSchemaError)
  assert.equal(registered.size, 0, 'partial registration must roll back on invalid later tool')
})
