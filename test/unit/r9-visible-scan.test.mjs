import test from 'node:test'
import assert from 'node:assert/strict'
import { scanVisibleText, isExcludedVisibleContext, R9_FORBIDDEN_SOURCE } from '../../scripts/r9-visible-scan.mjs'

test('R9 visible text scanner: denies bare internal enums/snake/tool names (negative controls)', () => {
  for (const injected of ['manual_done', 'wechat.prepare', 'site-vitepress', 'outcome_unknown', 'stale', 'succeeded', 'needs_revision', 'gate_a', 'content_prepare_channel', 'article_abc', 'version_8f9a']) {
    const hits = scanVisibleText(`正常中文文案 ${injected} 结束`)
    assert.ok(hits.length > 0, `injected ${injected} must be detected`)
  }
  assert.ok(R9_FORBIDDEN_SOURCE.includes('manual_done'))
})

test('R9 visible text scanner: allows URLs/chinese/Gate labels and exempt technical contexts', () => {
  assert.deepEqual(scanVisibleText('已回填：https://www.jianshu.com/p/t13-browser（手工完成）'), [])
  assert.deepEqual(scanVisibleText('Gate A 确认 · 站点 VitePress · 简书 · 手工完成 · 已同步'), [])
  assert.ok(isExcludedVisibleContext('pre'))
  assert.ok(isExcludedVisibleContext('code'))
  assert.ok(isExcludedVisibleContext('textarea'))
  assert.ok(isExcludedVisibleContext('span', ['pcw-copy-preview']))
  assert.ok(isExcludedVisibleContext('div', [], true))
  assert.equal(isExcludedVisibleContext('span', ['pcw-muted'], false), false)
})
