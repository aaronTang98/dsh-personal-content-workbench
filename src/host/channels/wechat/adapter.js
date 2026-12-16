// T9 WeChat local-baseline adapter: combines renderer/preflight/cover/export; no WeChat API/credentials.
import path from 'node:path'
import { createError } from '../../shared/errors.js'
import { buildGateStatus, codepointLength, contentChecks, createBaseAdapter, makeCheck, validShortTitle } from '../shared.js'
import { parseGateMeta } from '../../domain/hash.js'
import { preflightWechat } from '../../wechat/preflight.js'
import { inspectWechatAssets } from '../../wechat/assets.js'
import { generateWechatCovers } from '../../wechat/cover.js'
import { prepareWechatExport } from '../../wechat/export.js'

export const WECHAT_CAPABILITIES = Object.freeze({
  tier: 'export',
  canDraft: false,
  canPublish: false,
  canUpdate: false,
  draftPushImplemented: false,
  verifiedAt: null,
  note: '仅导出（草稿推送后置）',
})

export function createWechatAdapter(deps = {}) {
  const config = deps.config ?? {}
  const base = createBaseAdapter({
    id: 'wechat',
    name: '微信公众号',
    tier: 'export',
    capabilities: { ...WECHAT_CAPABILITIES },
    configSchema: {
      type: 'object',
      properties: {
        themeId: { type: 'string' },
        brandName: { type: 'string' },
        brandLineTemplate: { type: 'string' },
        defaultAuthor: { type: 'string' },
        fontPath: { type: 'string' },
        fontPaths: { type: 'array', items: { type: 'string' } },
      },
      additionalProperties: false,
    },
  })

  function resolveCoverStatus({ title, digest, subtitle, author, options }) {
    if (options && options.cover && typeof options.cover === 'object') return options.cover
    try {
      const covers = generateWechatCovers({
        title,
        digest,
        subtitle,
        author,
        brandName: config.wechat?.brandName ?? config.brandName,
        brandLineTemplate: config.wechat?.brandLineTemplate,
        tokens: config.wechat?.tokens,
        config,
        clock: deps.clock,
        now: options?.now ?? deps.clock?.now?.(),
        generatedAt: options?.generatedAt ?? deps.clock?.nowIso?.(),
        fontPath: options?.fontPath ?? config.wechat?.fontPath,
        fontPaths: options?.fontPaths ?? config.wechat?.fontPaths,
        ResvgImpl: options?.ResvgImpl,
      })
      return { ok: true, width: covers.cover235.width, height: covers.cover235.height, cover11: { width: covers.cover11.width, height: covers.cover11.height } }
    } catch (error) {
      return { ok: false, reason: 'cover_error', message: String(error?.message ?? error) }
    }
  }

  return {
    ...base,
    secretKeys: [],
    async preflight({ article, version, target, options } = {}) {
      if (!version) {
        const checks = [makeCheck('meta.version.missing', 'block', ['site', 'export', 'manual', 'draft_push'], '缺少当前版本')]
        return { checks, gateStatus: buildGateStatus(checks) }
      }
      const { title, body, meta: rawMeta } = contentChecks(article, version)
      const meta = { ...parseGateMeta(body), ...(rawMeta ?? {}) }
      const mdAuthor = /^---\r?\n([\s\S]*?)\r?\n---/.exec(String(body ?? ''))?.[1]?.match(/^author:\s*["']?([^\n"']+)["']?\s*$/m)?.[1]?.trim()
      const author = meta?.author ?? mdAuthor ?? config.wechat?.defaultAuthor ?? config.defaultAuthor ?? ''
      const digest = meta?.description ?? ''
      const channelOverrides = article?.channelOverrides ?? article?.channelTitleOverrides ?? {}
      const resolveAssets = options?.resolveAssets === true || target?.resolveAssets === true
      const assets = await inspectWechatAssets({
        markdown: body,
        blogRepoDir: config.blogRepoDir,
        imageStoreDir: config.imageStoreDir,
        fetchImpl: deps.fetchImpl,
        sharpImpl: options?.sharpImpl,
        allowNetwork: resolveAssets,
        timeoutMs: options?.assetTimeoutMs,
        maxDownloadBytes: options?.maxDownloadBytes ?? config.wechat?.maxImageDownloadBytes,
      })
      const cover = resolveCoverStatus({ title, digest, subtitle: channelOverrides?.wechat?.subtitle, author, options })
      const themeId = options?.themeId ?? config.wechat?.themeId ?? config.themeId ?? 'default'
      const tokens = options?.tokens ?? config.wechat?.tokens
      const result = preflightWechat({
        title,
        markdown: body,
        author: author || undefined,
        digest,
        channelOverrides,
        tokens,
        themeId,
        cover,
        assets: {
          images: assets.images,
          unresolved: assets.unresolved,
          oversized: assets.oversized,
        },
        brandName: config.wechat?.brandName ?? config.brandName,
        config,
      })
      return { checks: result.checks, gateStatus: result.gateStatus }
    },
    async prepare({ article, version, options = {} } = {}) {
      const result = await prepareWechatExport({
        article,
        version,
        config: { ...config, dataDir: config.dataDir },
        options,
        fetchImpl: deps.fetchImpl,
        clock: deps.clock,
        sharpImpl: options.sharpImpl,
        ResvgImpl: options.ResvgImpl,
      })
      return {
        artifacts: result.artifacts,
        summary: {
          channelId: 'wechat',
          exportDir: result.relDir,
          files: result.files,
          imageCount: result.imageCount,
          preflight: {
            blockers: result.preflight.checks.filter((c) => c.severity === 'block').map((c) => c.id),
            warnings: result.preflight.checks.filter((c) => c.severity === 'warn').map((c) => c.id),
            gateStatus: result.preflight.gateStatus,
          },
          covers: result.covers,
          copyPage: result.copyPage,
        },
      }
    },
    async publish() {
      throw createError('capability_unavailable', '微信公众号仅支持本地导出基线，不支持系统发布/草稿推送')
    },
    async healthCheck() {
      return { ok: true, checks: [], note: '仅导出（草稿推送后置）', capabilities: { ...WECHAT_CAPABILITIES } }
    },
  }
}
