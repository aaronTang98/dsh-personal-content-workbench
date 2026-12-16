import { createError } from '../../shared/errors.js'
import { buildGateStatus, contentChecks, createBaseAdapter, makeCheck } from '../shared.js'

export function createManualExportAdapter(deps = {}) {
  const base = createBaseAdapter({
    id: 'manual-export',
    name: '手工导出',
    tier: 'export',
    capabilities: { tier: 'export', canDraft: false, canPublish: false, canUpdate: false, draftPushImplemented: false, verifiedAt: null },
    configSchema: { type: 'object', properties: { preset: { type: 'string' } }, additionalProperties: false },
  })
  return {
    ...base,
    async preflight({ article, version }) {
      if (!version) {
        const checks = [makeCheck('meta.version.missing', 'block', ['site', 'export', 'manual', 'draft_push'], '缺少当前版本')]
        return { checks, gateStatus: buildGateStatus(checks) }
      }
      const { checks } = contentChecks(article, version)
      return { checks, gateStatus: buildGateStatus(checks) }
    },
    async prepare({ article, version, options }) {
      return { artifacts: [], summary: { stub: true, channelId: 'manual-export', articleId: article?.id ?? null, versionId: version?.id ?? null, options: options ?? {} } }
    },
    async publish() {
      throw createError('capability_unavailable', '手工导出渠道不支持系统发布，请使用导出包并人工回填')
    },
  }
}
