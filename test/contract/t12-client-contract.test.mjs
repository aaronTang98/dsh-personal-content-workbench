import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..')
const clientFiles = ['src/client/aiAssistPrompt.js', 'src/client/components/AiAssistEntry.jsx', 'src/client/pages/ArticleDetail.jsx', 'src/client/pages/PublishRun.jsx', 'src/client/api.js']
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8')

test('T12 client contract: AI assist/revise task board/links UI/manual export+mark-published present; no embedded AI/iframe/credentials/wechat API/network calls in client UI', () => {
  const src = clientFiles.map(read).join('\n')
  for (const text of ['AI 辅助', '打开 DSH 会话', '复制提示词', '修订任务', '修订提示', '外部链接', '添加外部链接', '删除链接', '生成手工导出包', '回填发布链接']) {
    assert.equal(src.includes(text), true, `missing UI label: ${text}`)
  }
  assert.match(src, /buildAiAssistPrompt/)
  assert.match(src, /发布需人工确认/)
  assert.match(src, /content_prepare_channel/)
  assert.match(src, /openAiAssistSession/)
  assert.equal(/dispatchEvent|CustomEvent|dsh:open-session/.test(src), false, 'must not rely on unverified dispatchEvent session opening')
  assert.match(src, /不能确认 Gate A\/B/)
  assert.equal(/<iframe|dangerouslySetInnerHTML|WebSocket|EventSource/.test(src), false, 'no iframe/raw HTML/websocket/SSE in client')
  assert.equal(/type=["']password["']|access_token|appSecret|mp\.weixin|api\.weixin|Authorization|Bearer /.test(src), false, 'no credential/wechat API surface in client')
  assert.equal(/\b(openai|anthropic|langchain|generateContent)\b/i.test(src), false, 'no embedded AI SDK/generation')
  const distPath = path.join(ROOT, 'dist', 'client.js')
  const dist = fs.readFileSync(distPath, 'utf8')
  for (const text of ['AI 辅助', '打开 DSH 会话', '复制提示词', '修订任务', '修订提示', '外部链接', '添加外部链接', '生成手工导出包', '回填发布链接', '发布需人工确认', 'content_prepare_channel']) {
    assert.equal(dist.includes(text), true, `dist missing UI label: ${text}`)
  }
  assert.equal(/<iframe|access_token|appSecret|api\.weixin/.test(dist), false, 'dist has no iframe/wechat credential surface')
  // contract tools count/names remain exactly 18 and no forbidden tool exposed
  const toolsSrc = read('src/host/tools.js')
  const names = [...toolsSrc.matchAll(/add\('(content_[a-z0-9_]+)'/g)].map((m) => m[1])
  assert.equal(names.length, 18, `expected 18 content_* tools, got ${names.length}`)
  assert.equal(names.filter((name) => /(confirm|deploy|mark_published|set_credential|restore_backup|delete_|wechat_draft)/.test(name)).length, 0)
  const expected = ['content_list_ideas','content_create_idea','content_update_idea','content_list_articles','content_get_article','content_get_version','content_create_article','content_refresh_yuque','content_preflight','content_prepare_channel','content_import_topic_pool','content_request_publish','content_list_tasks','content_update_task','content_add_comment','content_list_channels','content_get_job','content_get_job_log']
  assert.deepEqual(names.slice().sort(), expected.slice().sort())
})
