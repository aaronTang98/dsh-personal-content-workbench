// Raw JSON Schema subset guard for ctx.tools.register definitions (contract §13.2.6).
// Allowed constraints: type/oneOf/properties/required/additionalProperties/items/enum/const
// plus annotations description/title/default/examples.
const TYPES = new Set(['object', 'array', 'string', 'number', 'integer', 'boolean', 'null'])
const CONSTRAINT_KEYS = new Set(['type', 'oneOf', 'properties', 'required', 'additionalProperties', 'items', 'enum', 'const'])
const ANNOTATION_KEYS = new Set(['description', 'title', 'default', 'examples'])
const ONE_OF_SIBLINGS = ['properties', 'required', 'additionalProperties', 'items', 'enum', 'const']

export class ToolSchemaError extends Error {
  constructor(message) {
    super(message)
    this.name = 'ToolSchemaError'
    this.code = 'invalid_tool_schema'
  }
}

function isPlainObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

function assertNode(node, path, violations) {
  if (!isPlainObject(node)) {
    violations.push(`${path} must be a schema object`)
    return
  }
  const keys = Object.keys(node)
  for (const key of keys) {
    if (!CONSTRAINT_KEYS.has(key) && !ANNOTATION_KEYS.has(key)) {
      violations.push(`${path}.${key} is not a supported keyword`)
    }
  }
  const hasType = Object.hasOwn(node, 'type')
  const hasOneOf = Object.hasOwn(node, 'oneOf')
  if (hasType && hasOneOf) {
    violations.push(`${path} cannot declare both type and oneOf`)
    return
  }
  if (hasOneOf) {
    for (const key of ONE_OF_SIBLINGS) if (Object.hasOwn(node, key)) violations.push(`${path}.${key} is not supported beside oneOf`)
    if (!Array.isArray(node.oneOf) || node.oneOf.length < 2) {
      violations.push(`${path}.oneOf must be an array of at least two schemas`)
    } else {
      node.oneOf.forEach((child, index) => assertNode(child, `${path}.oneOf[${index}]`, violations))
    }
    return
  }
  if (!hasType) {
    // annotation-only schema (unconstrained JSON value) is allowed
    return
  }
  if (typeof node.type !== 'string' || !TYPES.has(node.type)) {
    violations.push(`${path}.type must be one of ${[...TYPES].join('/')}`)
    return
  }
  const type = node.type
  const allowedByType = {
    properties: ['object'],
    required: ['object'],
    additionalProperties: ['object'],
    items: ['array'],
    enum: ['string', 'number', 'integer', 'boolean', 'null'],
    const: ['string', 'number', 'integer', 'boolean', 'null'],
  }
  for (const [key, types] of Object.entries(allowedByType)) {
    if (Object.hasOwn(node, key) && !types.includes(type)) violations.push(`${path}.${key} is not supported on type "${type}"`)
  }
  if (type === 'object') {
    if (Object.hasOwn(node, 'properties')) {
      if (!isPlainObject(node.properties)) violations.push(`${path}.properties must be an object of schemas`)
      else for (const [key, child] of Object.entries(node.properties)) assertNode(child, `${path}.properties.${key}`, violations)
    }
    if (Object.hasOwn(node, 'required') && (!Array.isArray(node.required) || node.required.some((item) => typeof item !== 'string'))) {
      violations.push(`${path}.required must be an array of strings`)
    }
    if (Object.hasOwn(node, 'additionalProperties') && typeof node.additionalProperties !== 'boolean' && !isPlainObject(node.additionalProperties)) {
      violations.push(`${path}.additionalProperties must be a boolean or schema object`)
    } else if (isPlainObject(node.additionalProperties)) {
      assertNode(node.additionalProperties, `${path}.additionalProperties`, violations)
    }
  }
  if (type === 'array' && Object.hasOwn(node, 'items')) assertNode(node.items, `${path}.items`, violations)
}

export function validateToolSchema(schema) {
  const violations = []
  assertNode(schema, 'schema', violations)
  return { ok: violations.length === 0, violations }
}

export function assertToolSchema(schema) {
  const result = validateToolSchema(schema)
  if (!result.ok) throw new ToolSchemaError(`unsupported tool schema: ${result.violations.join('; ')}`)
  return true
}

export function assertContentToolDefinition(definition) {
  if (!isPlainObject(definition)) throw new ToolSchemaError('tool definition must be an object')
  const { name, description, parameters, output, execute } = definition
  if (typeof name !== 'string' || !/^content_[a-z0-9_]+$/.test(name)) throw new ToolSchemaError(`tool name must match content_*: ${String(name)}`)
  if (typeof description !== 'string' || description.length === 0) throw new ToolSchemaError(`tool ${name} requires a description`)
  if (!isPlainObject(parameters) || parameters.type !== 'object') throw new ToolSchemaError(`tool ${name} parameters must be an object-rooted raw JSON Schema`)
  assertToolSchema(parameters)
  if (!isPlainObject(output) || typeof output.render !== 'function' || output.schema === undefined) {
    throw new ToolSchemaError(`tool ${name} must declare output { schema, render }`)
  }
  assertToolSchema(output.schema)
  if (typeof execute !== 'function') throw new ToolSchemaError(`tool ${name} requires an execute function`)
  return true
}
