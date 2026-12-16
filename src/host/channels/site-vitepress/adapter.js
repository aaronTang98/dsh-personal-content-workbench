import { createError } from '../../shared/errors.js'
import { buildGateStatus, createBaseAdapter, contentChecks, makeCheck, requireAdapterMethod } from '../shared.js'

export function createSiteVitepressAdapter(deps = {}) {
  const base = createBaseAdapter({
    id: 'site-vitepress',
    name: 'VitePress 站点',
    tier: 'auto',
    capabilities: {
      tier: 'auto',
      canDraft: false,
      canPublish: true,
      canUpdate: true,
      irreversibleActions: ['deploy'],
      draftPushImplemented: false,
      verifiedAt: null,
    },
    configSchema: {
      type: 'object',
      properties: {
        blogRepoDir: { type: 'string' },
        pagesRepoUrl: { type: 'string' },
        siteBaseUrl: { type: 'string' },
        branch: { type: 'string' },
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
      const { checks, body, meta } = contentChecks(article, version)
      if (meta?.blog === false || meta?.status === 'draft' || meta?.status === 'internal') {
        checks.push(makeCheck('site.meta.draft', 'block', ['site'], 'frontmatter 为 blog:false/status:draft/内部文档，不能发布到站点'))
      }
      if (typeof body === 'string' && /(^|\n)\s*yuque_sync\s*:\s*false\s*(\n|$)/i.test(body)) {
        checks.push(makeCheck('site.meta.yuque_sync_false', 'block', ['site'], 'frontmatter yuque_sync:false，拒绝强制覆盖'))
      }
      return { checks, gateStatus: buildGateStatus(checks) }
    },
    // T5 stub: real temporary-clone preview/Gate A is implemented by T10.
    async prepare({ article, version, options }) {
      return {
        artifacts: [],
        summary: { stub: true, channelId: 'site-vitepress', articleId: article?.id ?? null, versionId: version?.id ?? null, options: options ?? {} },
      }
    },
    async gateA({ article, version, options }) {
      return {
        commitBefore: null,
        commitAfter: null,
        changedFiles: [],
        artifactPaths: [],
        review: { ok: true },
        options: options ?? {},
        stub: true,
      }
    },
    async publish({ article, version, publication, options }) {
      return {
        ok: true,
        targetUrl: options?.targetUrl ?? null,
        deploySha: options?.deploySha ?? null,
        meta: { stub: true, articleId: article?.id ?? null, versionId: version?.id ?? null, publicationId: publication?.id ?? null },
      }
    },
  }
}
