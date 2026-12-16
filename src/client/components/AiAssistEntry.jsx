import * as React from 'react'

// T12 AI auxiliary entry: prepares a local prompt for the DSH session and falls back to copying it.
// No embedded AI generation, no network calls, no credentials/iframe/input for secrets.
export function buildAiAssistPrompt({ article, tasks = [], versions = [] } = {}) {
  const title = article?.title ?? '（未选择文章）'
  const status = article?.status ?? 'unknown'
  const currentVersion = versions.find((v) => v.id === article?.currentVersionId) ?? versions[0] ?? null
  const reviseTasks = (tasks ?? []).filter((task) => task.type === 'revise')
  const affected = [...new Set(reviseTasks.flatMap((task) => task.channelIds ?? []).filter(Boolean))]
  const lines = [
    '你是个人内容工作台的人工辅助协作者。请只基于下列本地上下文给出建议；不要编造已发布事实。',
    '',
    `文章标题：${title}`,
    `文章状态：${status}`,
    `当前版本：${currentVersion ? `${currentVersion.id}（v${currentVersion.versionNo ?? '?'}，hash ${String(currentVersion.contentHash ?? '').slice(0, 12)}）` : '无'}`,
    `需要修订：${article?.needsRevision || reviseTasks.length > 0 ? '是' : '否'}`,
    `受影响渠道：${affected.length > 0 ? affected.join(', ') : '（无）'}`,
    `修订任务：${reviseTasks.length > 0 ? reviseTasks.map((task) => `${task.title || task.id}（${task.status}）`).join('；') : '无'}`,
    '',
    '约束：',
    '- 你不能确认 Gate A/B、不能执行 deploy、不能回填发布链接或写凭证；这些操作必须由人工在工作台确认。',
    '- 不要请求或输出任何密钥、token、Cookie；不要尝试绕过预检/审校门禁。',
    '- 如需修改文章，请给出具体修订建议/清单，由人工在语雀或工作台完成并重新预检。',
    '- 输出语言：中文。',
  ]
  return lines.join('\n')
}

export function AiAssistEntry({ article, tasks = [], versions = [] }) {
  const [promptVisible, setPromptVisible] = React.useState(false)
  const [status, setStatus] = React.useState('')
  const prompt = React.useMemo(() => buildAiAssistPrompt({ article, tasks, versions }), [article, tasks, versions])
  const copyPrompt = async () => {
    try {
      if (typeof navigator !== 'undefined' && navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
        await navigator.clipboard.writeText(prompt)
        setStatus('提示词已复制')
        return
      }
    } catch { /* fallback to visible prompt */ }
    setPromptVisible(true)
    setStatus('无法自动复制，请手动复制下方提示词')
  }
  const openSession = () => {
    let dispatched = false
    try {
      if (typeof window !== 'undefined' && typeof window.dispatchEvent === 'function' && typeof CustomEvent === 'function') {
        window.dispatchEvent(new CustomEvent('dsh:open-session', { detail: { prompt, title: `AI 辅助：${article?.title ?? ''}` } }))
        dispatched = true
      }
    } catch { dispatched = false }
    if (dispatched) setStatus('已请求打开 DSH 会话；若未打开，请使用「复制提示词」降级')
    else { setPromptVisible(true); copyPrompt() }
  }
  return (
    <div data-pcw-ai-assist="" style={{ border: '1px solid var(--dsw-alias-border-secondary, rgba(128,128,128,0.3))', borderRadius: 8, padding: 10, display: 'flex', flexDirection: 'column', gap: 6 }}>
      <strong>AI 辅助</strong>
      <div style={{ opacity: 0.8 }}>准备含文章上下文与约束的提示词，在 DSH 会话中由你手动继续；工作台不内嵌 AI 生成，不保存密钥，也不允许 AI 代为确认/发布。</div>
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
