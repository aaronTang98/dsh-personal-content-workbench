import * as React from 'react'
import { buildAiAssistPrompt, openAiAssistSession, copyPromptText } from '../aiAssistPrompt.js'

export { buildAiAssistPrompt } from '../aiAssistPrompt.js'

// T12 AI auxiliary entry: prepares local prompt; uses verified host bridge when supplied,
// otherwise explicitly degrades to copying/displaying the read-only prompt (no embedded AI/network/iframe/secret inputs).
export function AiAssistEntry({ article, tasks = [], versions = [], hostBridge = null }) {
  const [promptVisible, setPromptVisible] = React.useState(false)
  const [status, setStatus] = React.useState('')
  const prompt = React.useMemo(() => buildAiAssistPrompt({ article, tasks, versions }), [article, tasks, versions])
  const getClipboard = () => (typeof navigator !== 'undefined' && navigator.clipboard ? navigator.clipboard : null)
  const copyPrompt = async () => {
    const copied = await copyPromptText(prompt, getClipboard())
    setPromptVisible(true)
    setStatus(copied ? '提示词已复制，可粘贴到 DSH 会话' : '无法自动复制，已显示只读提示词，请手动复制')
  }
  const openSession = async () => {
    const result = await openAiAssistSession({
      prompt,
      hostBridge: hostBridge ?? (typeof window !== 'undefined' ? window.__PCW_HOST_BRIDGE__ : null),
      clipboard: getClipboard(),
    })
    if (result.promptVisible) setPromptVisible(true)
    setStatus(result.status)
  }
  return (
    <div data-pcw-ai-assist="" style={{ border: '1px solid var(--dsw-alias-border-secondary, rgba(128,128,128,0.3))', borderRadius: 8, padding: 10, display: 'flex', flexDirection: 'column', gap: 6 }}>
      <strong>AI 辅助</strong>
      <div style={{ opacity: 0.8 }}>准备含文章上下文、可用 content_* 工具与「发布需人工确认」约束的提示词；宿主未提供可验证会话接口时自动降级为复制提示词/显示只读提示词。工作台不内嵌 AI 生成，不保存密钥，也不允许 AI 代为确认/发布。</div>
      <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
        <button type="button" data-pcw-ai-open="" onClick={openSession}>打开 DSH 会话</button>
        <button type="button" data-pcw-ai-copy="" onClick={copyPrompt}>复制提示词</button>
        <button type="button" data-pcw-ai-prompt-toggle="" onClick={() => setPromptVisible((v) => !v)}>{promptVisible ? '收起提示词' : '查看提示词'}</button>
      </div>
      {status && <div data-pcw-ai-status="" role="status">{status}</div>}
      {promptVisible && <textarea data-pcw-ai-prompt="" readOnly value={prompt} rows={10} style={{ width: '100%', fontFamily: 'monospace', fontSize: 11 }} />}
    </div>
  )
}
