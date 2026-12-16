import { createError } from '../../shared/errors.js'
import { buildGateStatus, codepointLength, contentChecks, createBaseAdapter, makeCheck, validShortTitle } from '../shared.js'

export function createWechatAdapter(deps = {}) {
  const base = createBaseAdapter({
    id: 'wechat',
    name: '微信公众号',
    tier: 'export',
    capabilities: {
      tier: 'export',
      canDraft: false,
      canPublish: false,
      canUpdate: false,
      draftPushImplemented: false,
      verifiedAt: null,
      note: '仅导出（草稿推送后置）',
    },
    configSchema: {
      type: 'object',
      properties: {
        themeId: { type: 'string' },
        brandName: { type: 'string' },
        brandLineTemplate: { type: 'string' },
        defaultAuthor: { type: 'string' },
      },
      additionalProperties: false,
    },
  })
  return {
    ...base,
    async preflight({ article, version }) {
      if (!version) {
        const checks = [makeCheck('meta.version.missing', 'block', ['site', 'export', 'manual', 'draft_push'], '缺少当前版本')]
        return { checks, gateStatus: buildGateStatus(checks) }
      }
      const { checks, title, body, meta } = contentChecks(article, version)
      const short = validShortTitle(article)
      const effective = short ?? title
      const length = codepointLength(effective)
      const suggested = Array.from(String(title ?? '')).slice(0, 32).join('')
      if (length > 32) {
        checks.push(makeCheck(
          'wechat.title.length',
          'block',
          ['draft_push'],
          `标题超 32 字（当前 ${length} 字；微信草稿 API 限制，草稿推送后置，不影响导出/人工粘贴）`,
          { currentLength: length, limit: 32, suggestedShortTitle: suggested },
        ))
      }
      if (meta?.author && codepointLength(meta.author) > 16) {
        checks.push(makeCheck('wechat.author.length', 'block', ['draft_push'], '作者超 16 字（草稿推送后置）'))
      }
      if (meta?.description && codepointLength(meta.description) > 120) {
        checks.push(makeCheck('wechat.digest.length', 'block', ['draft_push'], '摘要超 120 字（草稿推送后置）'))
      }
      checks.push(makeCheck('wechat.draft.capability', 'info', [], '草稿推送能力未启用（仅导出（草稿推送后置））'))
      return { checks, gateStatus: buildGateStatus(checks) }
    },
    async prepare({ article, version, options }) {
      // T5 stub: real wechat render/cover/export is implemented by T8/T9.
      return { artifacts: [], summary: { stub: true, channelId: 'wechat', articleId: article?.id ?? null, versionId: version?.id ?? null, options: options ?? {} } }
    },
    async publish() {
      throw createError('capability_unavailable', '微信公众号仅支持导出基线，不支持系统发布/草稿推送')
    },
  }
}
