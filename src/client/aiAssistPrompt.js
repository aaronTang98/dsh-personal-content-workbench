// T12 pure client helpers: AI-assist prompt preview + DSH session open with explicit copy fallback.
export const CONTENT_TOOLS = [
  'content_list_ideas', 'content_create_idea', 'content_update_idea', 'content_list_articles', 'content_get_article',
  'content_get_version', 'content_create_article', 'content_refresh_yuque', 'content_preflight', 'content_prepare_channel',
  'content_import_topic_pool', 'content_request_publish', 'content_list_tasks', 'content_update_task', 'content_add_comment',
  'content_list_channels', 'content_get_job', 'content_get_job_log',
]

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
    `需要修订：${article?.needsRevision || article?.status === 'needs_revision' || article?.sourceUpdated || reviseTasks.length > 0 ? '是' : '否'}`,
    `受影响渠道：${affected.length > 0 ? affected.join(', ') : '（无）'}`,
    `修订任务：${reviseTasks.length > 0 ? reviseTasks.map((task) => `${task.title || task.id}（${task.status}）`).join('；') : '无'}`,
    ...reviseTasks.map((task) => `  - 任务 ${task.id || task.title}：旧版本 ${task.fromVersionId || '—'} → 新版本 ${task.relatedVersionId || '—'}；受影响渠道 ${(task.channelIds ?? []).join('、') || '—'}`),
    '',
    '可用 content_* 工具（共 18 个；以只读查询、本地准备为主；AI 只能调用这些工具，不能执行 confirm/deploy/mark-published/凭证写/恢复/删除）：',
    CONTENT_TOOLS.join('、'),
    '',
    '重要约束：',
    '- 发布需人工确认：AI 不能确认 Gate A/B、不能 deploy、不能回填发布链接（mark-published）、不能写凭证。',
    '- 所有发布动作都必须由人工在工作台确认；AI 不得绕过预检/审校门禁。',
    '- 不要请求或输出任何密钥、token、Cookie；不要尝试绕过预检/审校门禁。',
    '- 如需修改文章，请给出具体修订建议/清单，由人工在语雀或工作台完成并重新预检。',
    '- 输出语言：中文。',
  ]
  return lines.join('\n')
}

export async function copyPromptText(prompt, clipboard) {
  try {
    if (clipboard && typeof clipboard.writeText === 'function') {
      await clipboard.writeText(prompt)
      return true
    }
  } catch { /* fall through */ }
  return false
}

export async function openAiAssistSession({ prompt = '', hostBridge = null, clipboard = null, copy = copyPromptText } = {}) {
  const opener = hostBridge && typeof hostBridge.openSession === 'function' ? hostBridge.openSession.bind(hostBridge) : null
  if (!opener) {
    const copied = await copy(prompt, clipboard)
    return {
      opened: false,
      copied,
      promptVisible: true,
      status: copied
        ? '未检测到可用的 DSH 会话接口，已降级为复制提示词；请手动打开 DSH 会话并粘贴提示词'
        : '未检测到可用的 DSH 会话接口，已显示只读提示词；请手动复制后打开 DSH 会话',
    }
  }
  try {
    const result = await opener({ prompt })
    if (result === false || (result && typeof result === 'object' && result.ok === false)) {
      const copied = await copy(prompt, clipboard)
      return {
        opened: false,
        copied,
        promptVisible: true,
        status: copied
          ? 'DSH 会话接口暂不可用，已降级为复制提示词；请手动打开 DSH 会话并粘贴提示词'
          : 'DSH 会话接口暂不可用，已显示只读提示词；请手动复制后打开 DSH 会话',
      }
    }
    return { opened: true, copied: false, promptVisible: false, status: '已通过宿主接口请求打开 DSH 会话' }
  } catch {
    const copied = await copy(prompt, clipboard)
    return {
      opened: false,
      copied,
      promptVisible: true,
      status: copied
        ? '打开 DSH 会话失败，已降级为复制提示词；请手动打开 DSH 会话并粘贴提示词'
        : '打开 DSH 会话失败，已显示只读提示词；请手动复制后打开 DSH 会话',
    }
  }
}
