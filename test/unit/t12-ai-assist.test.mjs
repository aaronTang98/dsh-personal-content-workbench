import test from 'node:test'
import assert from 'node:assert/strict'
import { buildAiAssistPrompt, openAiAssistSession, CONTENT_TOOLS } from '../../src/client/aiAssistPrompt.js'

test('T12 AI assist prompt/session: prompt lists 18 content_* tools + manual-confirm constraints; host bridge available calls bridge, unavailable/false/throw falls back to copy/readonly without claiming opened', async () => {
  const prompt = buildAiAssistPrompt({
    article: { id: 'a1', title: '测试文章', status: 'needs_revision', currentVersionId: 'v2', needsRevision: true, sourceUpdated: true },
    versions: [{ id: 'v2', versionNo: 2, contentHash: 'abcdef1234567890' }],
    tasks: [{ id: 't1', type: 'revise', title: '修订任务', status: 'todo', fromVersionId: 'v1', relatedVersionId: 'v2', channelIds: ['jianshu', 'wechat'] }],
  })
  assert.equal(CONTENT_TOOLS.length, 18)
  for (const name of CONTENT_TOOLS) assert.equal(prompt.includes(name), true, `prompt missing tool ${name}`)
  assert.match(prompt, /发布需人工确认/)
  assert.match(prompt, /不能确认 Gate A\/B/)
  assert.match(prompt, /不能 deploy/)
  assert.match(prompt, /不能写凭证/)
  assert.match(prompt, /旧版本 v1 → 新版本 v2/)
  assert.match(prompt, /jianshu、wechat/)
  assert.match(prompt, /共 18 个/)
  assert.match(prompt, /content_prepare_channel/)
  assert.match(prompt, /content_get_job_log/)
  // available host bridge: called, no clipboard, no fallback claim
  let openedArgs = null
  let copied = 0
  const bridge = { async openSession(input) { openedArgs = input; return { ok: true } } }
  const clipboard = { async writeText() { copied += 1 } }
  const ok = await openAiAssistSession({ prompt, hostBridge: bridge, clipboard })
  assert.equal(ok.opened, true)
  assert.equal(ok.copied, false)
  assert.equal(ok.promptVisible, false)
  assert.equal(openedArgs.prompt, prompt)
  assert.equal(copied, 0)
  assert.equal(ok.status.includes('已通过宿主接口'), true)
  // unavailable (no bridge): automatically copies and shows readonly prompt; never claims opened
  const missing = await openAiAssistSession({ prompt, clipboard })
  assert.equal(missing.opened, false)
  assert.equal(missing.copied, true)
  assert.equal(missing.promptVisible, true)
  assert.equal(copied, 1)
  assert.match(missing.status, /降级为复制提示词/)
  assert.equal(missing.status.includes('已通过宿主接口'), false)
  // unavailable + clipboard failure: shows readonly prompt, copied false, still no opened claim
  const noClip = await openAiAssistSession({ prompt, clipboard: null })
  assert.equal(noClip.opened, false)
  assert.equal(noClip.copied, false)
  assert.equal(noClip.promptVisible, true)
  assert.match(noClip.status, /只读提示词/)
  // bridge returns false / throws: fallback copy
  for (const badBridge of [{ async openSession() { return false } }, { async openSession() { throw new Error('no host') } }]) {
    const before = copied
    const fallback = await openAiAssistSession({ prompt, hostBridge: badBridge, clipboard })
    assert.equal(fallback.opened, false)
    assert.equal(fallback.promptVisible, true)
    assert.equal(fallback.copied, true)
    assert.equal(copied, before + 1)
    assert.equal(fallback.status.includes('已通过宿主接口'), false)
  }
})
