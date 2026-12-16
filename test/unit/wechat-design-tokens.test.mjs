import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import {
  THEME_ID, THEME_IDS, THEMES, TOKENS_SCHEMA_VERSION, DEFAULT_THEME,
  validateTokens, resolveDesignTokens, loadTheme, listThemes,
} from '../../src/host/wechat/design-tokens.js'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
const THEME_DIR = path.join(ROOT, 'src', 'host', 'wechat', 'themes')

test('T8 design tokens: only one default theme with schema_version:1 and complete token set', () => {
  const files = fs.readdirSync(THEME_DIR).filter((name) => name.endsWith('.json'))
  assert.deepEqual(files, ['default.json'])
  assert.equal(THEME_ID, 'default')
  assert.deepEqual([...THEME_IDS], ['default'])
  assert.deepEqual(Object.keys(THEMES), ['default'])
  assert.deepEqual(listThemes().map((theme) => theme.id), ['default'])
  const raw = JSON.parse(fs.readFileSync(path.join(THEME_DIR, 'default.json'), 'utf8'))
  assert.equal(raw.schema_version, 1)
  assert.equal(raw.themeId, 'default')
  assert.equal(TOKENS_SCHEMA_VERSION, 1)
  assert.equal(DEFAULT_THEME.schema_version, 1)
  assert.equal(raw.fontSize.body >= 15, true)
  for (const value of Object.values(raw.colors)) assert.match(value, /^#[0-9a-fA-F]{6}$/)
  for (const key of ['primary', 'text', 'heading', 'border', 'background']) assert.ok(raw.colors[key])
  const loaded = loadTheme('default')
  assert.equal(loaded.warnings.length, 0)
  assert.equal(loaded.schemaVersion, 1)
  assert.equal(loaded.themeId, 'default')
  assert.equal(loaded.tokens.fontSize.body, 16)
  assert.equal(loaded.tokens.imageWidth, 100)
  assert.equal(Object.isFrozen(loaded.tokens), true)
  assert.equal(validateTokens({}).ok, true)
  assert.equal(resolveDesignTokens({}).themeId, 'default')
})

test('T8 design tokens: invalid values safely fallback with warnings (never throw); partial overrides accepted; unknown theme falls back', () => {
  const bad = validateTokens({
    schema_version: 1,
    themeId: 'default',
    colors: { primary: '#12ab', text: 'red', heading: '#123456', unknown: '#000000' },
    fontFamily: 'Arial;}</style><script>alert(1)</script>',
    fontSize: { body: 14, h1: 0, h2: 20, code: 80 },
    lineHeight: { body: 0.5, heading: 1.4, code: '1.5' },
    spacing: { paragraph: -1, section: 24, list: 500, blockquote: 14, image: '16', code: 16 },
    imageWidth: 200,
    imageRadius: 100,
  })
  assert.equal(bad.ok, false)
  assert.ok(bad.warnings.length >= 10)
  assert.equal(bad.tokens.colors.primary, '#07C160')
  assert.equal(bad.tokens.colors.text, '#222222')
  assert.equal(bad.tokens.colors.heading, '#123456')
  assert.equal(bad.tokens.fontFamily, DEFAULT_THEME.fontFamily)
  assert.equal(bad.tokens.fontSize.body, 16)
  assert.equal(bad.tokens.fontSize.h1, 24)
  assert.equal(bad.tokens.fontSize.h2, 20)
  assert.equal(bad.tokens.fontSize.code, 14)
  assert.equal(bad.tokens.lineHeight.body, 1.75)
  assert.equal(bad.tokens.lineHeight.code, 1.5)
  assert.equal(bad.tokens.spacing.paragraph, 16)
  assert.equal(bad.tokens.spacing.list, 8)
  assert.equal(bad.tokens.imageWidth, 100)
  assert.equal(bad.tokens.imageRadius, 8)
  assert.ok(bad.warnings.some((warning) => warning.id === 'tokens.color.invalid'))
  assert.ok(bad.warnings.some((warning) => warning.id === 'tokens.font_size.invalid'))
  assert.ok(bad.warnings.some((warning) => warning.id === 'tokens.image_width.invalid'))
  assert.equal(bad.warnings.every((warning) => typeof warning.field === 'string' && typeof warning.message === 'string'), true)
  // valid partial overrides keep schema and untouched fields
  const partial = validateTokens({ schema_version: 1, colors: { primary: '#AABBCC' }, fontSize: { body: 15 }, imageWidth: '80%' })
  assert.equal(partial.ok, true)
  assert.equal(partial.warnings.length, 0)
  assert.equal(partial.tokens.colors.primary, '#AABBCC')
  assert.equal(partial.tokens.colors.text, '#222222')
  assert.equal(partial.tokens.fontSize.body, 15)
  assert.equal(partial.tokens.imageWidth, 80)
  // schema_version unsupported -> safe fallback to defaults + warning
  const schemaBad = validateTokens({ schema_version: 2, colors: { primary: '#000000' } })
  assert.equal(schemaBad.ok, false)
  assert.ok(schemaBad.warnings.some((warning) => warning.id === 'tokens.schema_version.unsupported'))
  assert.equal(schemaBad.tokens.colors.primary, '#07C160')
  // unknown theme -> fallback warning, never throws
  const unknown = loadTheme('not-a-theme')
  assert.equal(unknown.themeId, 'default')
  assert.ok(unknown.warnings.some((warning) => warning.id === 'tokens.theme.unknown'))
  assert.doesNotThrow(() => validateTokens(null))
  assert.doesNotThrow(() => validateTokens(42))
  assert.doesNotThrow(() => validateTokens({ colors: 'x', fontSize: [], spacing: 3 }))
  // fontFamily strict whitelist: injection characters rejected + safe fallback
  for (const evil of [
    'x" style="background:url(javascript:alert(1))',
    'x" onmouseover="alert(1)',
    'Arial\\\nfoo',
    'Arial;color:red',
    'Arial(url)',
    'Arial:bold',
    'Arial=foo',
    'Arial<tag>',
    'x`y',
    '   ',
  ]) {
    const r = validateTokens({ schema_version: 1, fontFamily: evil })
    assert.equal(r.ok, false, JSON.stringify(evil))
    assert.ok(r.warnings.some((w) => w.id === 'tokens.font_family.invalid' && w.field === 'fontFamily'), JSON.stringify(evil))
    assert.equal(r.tokens.fontFamily, DEFAULT_THEME.fontFamily)
  }
  const safeFont = validateTokens({ schema_version: 1, fontFamily: "'Noto Sans SC', Arial, sans-serif" })
  assert.equal(safeFont.ok, true)
  assert.equal(safeFont.tokens.fontFamily, "'Noto Sans SC', Arial, sans-serif")
  assert.equal(validateTokens({ schema_version: 1, fontFamily: DEFAULT_THEME.fontFamily }).ok, true)
})
