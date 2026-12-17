import * as React from 'react'
import { buildAiAssistPrompt, openAiAssistSession, copyPromptText } from '../aiAssistPrompt.js'
import { Button, Card, InlineNotice, Textarea } from '../ui.jsx'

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
    <Card title="AI 辅助" subtitle="准备提示词，不内嵌生成；AI 不能确认或发布。" data-pcw-ai-assist="">
      <p className="pcw-muted">准备含文章上下文、可用 content_* 工具与“发布需人工确认”约束的提示词；宿主未提供可验证会话接口时自动降级为复制提示词/显示只读提示词。工作台不内嵌 AI 生成，不保存密钥，也不允许 AI 代为确认/发布。</p>
      <div className="pcw-row">
        <Button variant="primary" size="sm" data-pcw-ai-open="" onClick={openSession}>打开 DSH 会话</Button>
        <Button size="sm" data-pcw-ai-copy="" onClick={copyPrompt}>复制提示词</Button>
        <Button size="sm" variant="ghost" data-pcw-ai-prompt-toggle="" onClick={() => setPromptVisible((v) => !v)} aria-expanded={promptVisible}>
          {promptVisible ? '收起提示词' : '查看提示词'}
        </Button>
      </div>
      {status && <InlineNotice tone="info" data-pcw-ai-status="" role="status">{status}</InlineNotice>}
      {promptVisible && (
        <Textarea className="pcw-ai-prompt" data-pcw-ai-prompt="" readOnly value={prompt} rows={10} aria-label="AI 辅助提示词（只读）" />
      )}
    </Card>
  )
}
