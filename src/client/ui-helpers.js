export const ARTICLE_STATUS = {
  idea: '想法', outline: '大纲', drafting: '写作', in_review: '审校', ready: '就绪',
  publishing: '发布中', published: '已发布', needs_revision: '需修订', archived: '归档',
}
export const TASK_STATUS = { todo: '待办', doing: '进行中', blocked: '阻塞', review: '评审', done: '完成' }
export const PUBLICATION_STATUS = {
  pending: '待确认', draft_pushed: '草稿已推（后置）', published: '已发布', failed: '失败',
  stale: '已过期', not_applicable: '不适用', manual_done: '手工完成', cancelled: '不适用',
}
export const IDEA_STATUS = { idea: '想法', writing: '写作中', ready: '可发布', published: '已发布', dropped: '放弃' }
export const TIER_LABEL = { auto: '自动发布', draft: '草稿', export: '导出', manual: '手工' }
export const CHANNEL_LABEL = { 'site-vitepress': '站点 VitePress', wechat: '微信公众号', jianshu: '简书', generic: '通用渠道' }
export const GATE_LABEL = { site: '站点', export: '导出', manual: '人工', draft_push: '草稿推送（后置）' }
export const LINK_KIND_LABEL = { external: '外部链接', requirement: '需求', engineering: '工程' }
export const SEVERITY_LABEL = { block: '阻断', warn: '提醒', info: '信息' }

export function labelOf(map, value, fallback = '未知') {
  if (value === null || value === undefined || value === '') return fallback
  return map[value] ?? (fallback === undefined ? '其他' : fallback)
}
export function articleStatusLabel(value) { return labelOf(ARTICLE_STATUS, value) }
export function taskStatusLabel(value) { return labelOf(TASK_STATUS, value) }
export function publicationStatusLabel(value) { return labelOf(PUBLICATION_STATUS, value) }
export function ideaStatusLabel(value) { return labelOf(IDEA_STATUS, value, '未知状态') }
export function tierLabel(value) { return labelOf(TIER_LABEL, value, '—') }
export function channelLabel(value) { return labelOf(CHANNEL_LABEL, value, '未知渠道') }
export function linkKindLabel(value) { return labelOf(LINK_KIND_LABEL, value, '其他') }
export function severityLabel(value) { return labelOf(SEVERITY_LABEL, value, '信息') }

export function statusTone(value) {
  if (['published', 'ready', 'manual_done', 'done', 'configured', 'succeeded'].includes(value)) return 'success'
  if (['failed', 'blocked', 'stale', 'error', 'needs_revision'].includes(value)) return 'danger'
  if (['pending', 'in_review', 'review', 'publishing', 'doing', 'drafting', 'warn'].includes(value)) return 'warn'
  if (['info', 'outline', 'idea'].includes(value)) return 'info'
  return 'neutral'
}
export function formatTime(value) {
  if (!value) return '—'
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return String(value)
  return date.toLocaleString('zh-CN', { hour12: false })
}
export function formatBytes(bytes) {
  const value = Number(bytes)
  if (!Number.isFinite(value) || value < 0) return '—'
  if (value < 1024) return `${value} B`
  if (value < 1024 * 1024) return `${(value / 1024).toFixed(1)} KB`
  return `${(value / (1024 * 1024)).toFixed(1)} MB`
}
export function shortHash(value, size = 12) {
  if (!value) return '—'
  const text = String(value)
  return text.length <= size ? text : `${text.slice(0, size)}…`
}

export const VERSION_SOURCE_LABEL = { yuque: '语雀', manual: '手动', refresh: '刷新', import: '导入' }
export const JOB_TYPE_LABEL = { 'wechat.prepare': '公众号导出', 'manual-export.prepare': '手工导出', 'site.preview_build': '站点预览', 'site.sync_build': '站点同步构建', 'site.deploy': '站点部署', 'yuque.refresh': '语雀刷新' }
export const JOB_STATUS_LABEL = { queued: '排队中', running: '运行中', succeeded: '已完成', failed: '失败', cancelled: '已取消', interrupted: '已中断' }
export const BACKUP_REASON_LABEL = { startup: '启动备份', 'pre-migrate': '迁移前备份', manual: '手动快照', 'pre-restore': '恢复前快照' }
export function sourceLabel(value) { return labelOf(VERSION_SOURCE_LABEL, value, '—') }
export function jobTypeLabel(value) { return labelOf(JOB_TYPE_LABEL, value, '后台任务') }
export function jobStatusLabel(value) { return labelOf(JOB_STATUS_LABEL, value, '未知状态') }
export function backupReasonLabel(value) { return labelOf(BACKUP_REASON_LABEL, value, '手动快照') }
export function snapshotFormatLabel() { return '本地快照' }
export const CREDENTIAL_SOURCE_LABEL = { dsh: 'DSH 凭证服务', file: '本地凭证文件', 'legacy-file': '本地凭证文件', legacy: '本地凭证文件', none: '无', env: '环境变量' }
export const CONFIG_FIELD_LABEL = { preset: '预设', blogRepoDir: '站点仓库目录', siteBaseUrl: '站点基础地址', pagesRepoUrl: '发布仓库地址', branch: '分支', theme: '主题', template: '模板', coverTemplate: '封面模板' }
export function credentialSourceLabel(value) { return labelOf(CREDENTIAL_SOURCE_LABEL, value, value ? '其他来源' : '无') }
export function configFieldLabel(key) { return CONFIG_FIELD_LABEL[key] ?? '其他配置' }
export function authorLabel(value) { return !value || value === 'ui:local' ? '本地用户' : String(value) }
