export const MANUAL_PRESETS = {
  jianshu: {
    id: 'jianshu',
    channelId: 'jianshu',
    name: '简书',
    hints: ['标题与摘要会显示在文章页顶部', '正文可粘贴富文本或 Markdown 渲染结果', '图片按顺序上传到简书并确认显示'],
  },
  generic: {
    id: 'generic',
    channelId: 'generic',
    name: '通用手工渠道',
    hints: ['按目标平台要求填写标题/摘要', '正文与图片按顺序粘贴/上传', '发布后回填最终文章 URL 以便记录'],
  },
}

export function resolvePreset(id) {
  const key = String(id ?? '').trim()
  return MANUAL_PRESETS[key] ?? null
}

export function listPresets() {
  return Object.values(MANUAL_PRESETS).map((preset) => ({ ...preset, hints: [...preset.hints] }))
}
