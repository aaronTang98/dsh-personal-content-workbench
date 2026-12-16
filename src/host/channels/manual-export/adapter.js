// T11 manual export channel adapter: jianshu/generic local export package (no external API, no docx, no credentials).
import fs from 'node:fs'
import path from 'node:path'
import crypto from 'node:crypto'
import MarkdownIt from 'markdown-it'
import { createError } from '../../shared/errors.js'
import { buildGateStatus, contentChecks, createBaseAdapter, makeCheck } from '../shared.js'
import { parseGateMeta } from '../../domain/hash.js'
import { inspectWechatAssets, resolveWechatAssets, nameExportImages, rewriteMarkdownImages, writeAssetCache, defaultCacheDir } from '../../wechat/assets.js'
import { MANUAL_PRESETS, resolvePreset, listPresets } from './presets.js'

function cpLength(value) { return Array.from(String(value ?? '')).length }
function escapeHtml(value) {
  return String(value ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
}
function sanitizeSlug(value) {
  const raw = String(value ?? '').trim()
  const cleaned = raw.replace(/[^A-Za-z0-9._-]+/g, '-').replace(/^-+|-+$/g, '')
  if (!cleaned || cleaned === '.' || cleaned === '..') return 'article'
  return cleaned.slice(0, 120)
}
function stripFrontmatter(body) {
  const s = String(body ?? '')
  return s.replace(/^---\s*\r?\n[\s\S]*?\r?\n---\s*\r?\n?/, '')
}
function parseCanonical(version) {
  if (!version) return null
  try {
    if (typeof version.canonicalJson === 'string') return JSON.parse(version.canonicalJson)
    if (version.canonicalJson && typeof version.canonicalJson === 'object') return version.canonicalJson
  } catch { /* ignore */ }
  return null
}
function toPosix(value) { return String(value ?? '').split(path.sep).join('/') }
function relativeToDataDir(dataDir, target) {
  return toPosix(path.relative(path.resolve(dataDir), path.resolve(target))) || '.'
}
function summarizeAsset(entry) {
  const out = {}
  for (const key of ['url', 'originalUrl', 'reason', 'status', 'bytes', 'compressedBytes', 'width', 'height', 'mime', 'ext', 'sha256', 'hash8', 'cacheFileName']) {
    if (entry && entry[key] !== undefined && !Buffer.isBuffer(entry[key])) out[key] = entry[key]
  }
  return out
}

export function createManualExportAdapter(deps = {}) {
  const config = deps.config ?? {}
  const base = createBaseAdapter({
    id: 'manual-export',
    name: '手工导出',
    tier: 'export',
    capabilities: { tier: 'export', canDraft: false, canPublish: false, canUpdate: false, draftPushImplemented: false, verifiedAt: null },
    configSchema: {
      type: 'object',
      properties: { preset: { type: 'string', enum: ['jianshu', 'generic'] } },
      additionalProperties: false,
    },
  })
  const cfg = () => deps.config ?? config
  const nowIso = () => new Date(typeof deps.clock?.now === 'function' ? deps.clock.now() : Date.now()).toISOString()
  const today = () => nowIso().slice(0, 10)
  const dataDir = () => String(deps.dirs?.dataDir ?? cfg().dataDir ?? process.cwd())
  const exportRoot = () => String(deps.dirs?.exportDir ?? cfg().exportDir ?? path.join(dataDir(), 'exports'))
  const channelFor = (article, version, channelId, options) => {
    const canonical = parseCanonical(version)
    const body = typeof canonical?.body === 'string' ? canonical.body : ''
    const meta = { ...parseGateMeta(body), ...(canonical?.meta ?? {}) }
    const rawId = String(channelId ?? options?.channelId ?? options?.preset ?? meta.channelId ?? 'generic')
    const preset = resolvePreset(options?.preset) ?? resolvePreset(rawId) ?? MANUAL_PRESETS.generic
    const channelIdOut = rawId === 'jianshu' || rawId === 'generic' ? rawId : preset.channelId
    return { canonical, body, meta, preset, channelId: channelIdOut }
  }
  const assetContext = (article, version, options = {}) => {
    const { body } = channelFor(article, version, null, options)
    return {
      markdown: body,
      blogRepoDir: options.blogRepoDir ?? cfg().blogRepoDir,
      imageStoreDir: options.imageStoreDir ?? cfg().imageStoreDir,
      allowNetwork: options.resolveAssets === true,
      fetchImpl: deps.fetchImpl,
      timeoutMs: options.assetTimeoutMs ?? cfg().assetTimeoutMs,
      maxDownloadBytes: options.maxDownloadBytes ?? cfg().maxImageDownloadBytes,
    }
  }
  async function inspectAssets(article, version, options) {
    return inspectWechatAssets(assetContext(article, version, options))
  }
  function assetChecks(status) {
    const checks = []
    if (status.unresolved.length > 0) {
      checks.push(makeCheck('manual.assets.unresolved', 'block', ['export', 'manual', 'draft_push'], `手工导出图片无法解析/本地缺失（${status.unresolved.length}）`, { unresolved: status.unresolved.map(summarizeAsset) }))
    }
    if (status.oversized.length > 0) {
      checks.push(makeCheck('manual.image.size', 'block', ['export', 'manual', 'draft_push'], `手工导出图片压缩后仍超过 1MB（${status.oversized.length}）`, { images: status.oversized.map(summarizeAsset) }))
    }
    return checks
  }
  return {
    ...base,
    presets: listPresets(),
    async preflight({ article, version, options = {} } = {}) {
      if (!version) {
        const checks = [makeCheck('meta.version.missing', 'block', ['site', 'export', 'manual', 'draft_push'], '缺少当前版本')]
        return { checks, gateStatus: buildGateStatus(checks) }
      }
      const { checks, body } = contentChecks(article, version)
      const stripped = stripFrontmatter(body)
      if (stripped.trim().length === 0) checks.push(makeCheck('manual.body.empty', 'block', ['export', 'manual', 'draft_push'], '正文为空（剥离 frontmatter 后）'))
      try {
        const status = await inspectAssets(article, version, options)
        checks.push(...assetChecks(status))
      } catch (error) {
        checks.push(makeCheck('manual.assets.unresolved', 'block', ['export', 'manual', 'draft_push'], `图片检查失败：${error?.message ?? error}`))
      }
      return { checks, gateStatus: buildGateStatus(checks) }
    },
    async prepare({ article, version, options = {}, job, log, channelId } = {}) {
      if (!version) throw createError('preflight_failed', '缺少当前版本')
      const ctx = channelFor(article, version, channelId, options)
      const { canonical, body, meta, preset, channelId: cid } = ctx
      const title = String(canonical?.title ?? article?.title ?? '').trim()
      if (!title) throw createError('preflight_failed', '标题为空', { checks: [makeCheck('meta.title.empty', 'block', ['manual'], '标题为空')] })
      const strippedBody = stripFrontmatter(body)
      if (strippedBody.trim().length === 0) throw createError('preflight_failed', '正文为空', { checks: [makeCheck('manual.body.empty', 'block', ['manual'], '正文为空')] })
      const resolved = await resolveWechatAssets({ ...assetContext(article, version, { ...options, resolveAssets: true }), allowNetwork: true })
      const checks = assetChecks({ unresolved: resolved.unresolved, oversized: resolved.oversized })
      if (checks.length > 0) {
        throw createError('preflight_failed', '手工导出图片预检存在阻断项', { checks, gateStatus: buildGateStatus(checks), channelId: cid, gate: 'manual' })
      }
      const named = nameExportImages(resolved.entries)
      const mapping = new Map(named.map((entry) => [entry.originalUrl, entry.localPath]))
      let rewritten = rewriteMarkdownImages(strippedBody, mapping)
      // remove leading h1 if it duplicates title? keep body as authored; title in meta/html head.
      const date = /^\d{4}-\d{2}-\d{2}$/.test(String(meta.date ?? '')) ? String(meta.date) : today()
      const slug = sanitizeSlug(meta.slug ?? article?.slug ?? 'article')
      const dirName = `${date}-${slug}`
      const channelRoot = path.join(exportRoot(), cid)
      const staging = path.join(channelRoot, `.staging-${process.pid}-${Date.now()}-${crypto.randomBytes(3).toString('hex')}`)
      const target = path.join(channelRoot, dirName)
      const generatedAt = nowIso()
      const md = new MarkdownIt({ html: false, linkify: false, breaks: false })
      let htmlBody = md.render(rewritten)
      // For manual export images point to local images/ relative paths in both md and html.
      const externalLinks = Array.isArray(article?.externalLinks) ? article.externalLinks : []
      const metaJson = {
        title,
        summary: meta.description ?? '',
        slug,
        date,
        topic: meta.topic ?? null,
        sourceUrl: article?.yuqueUrl ?? article?.canonicalUrl ?? null,
        externalLinks,
        versionHash: version.contentHash ?? null,
        channelId: cid,
        preset: preset.id,
        generatedAt,
        articleId: article?.id ?? null,
        versionId: version.id,
        wordCount: cpLength(strippedBody.replace(/\s+/g, '')),
        images: named.map((entry) => ({
          order: entry.order,
          index: entry.index,
          originalUrl: entry.originalUrl,
          localName: entry.localName,
          localPath: entry.localPath,
          width: entry.width ?? null,
          height: entry.height ?? null,
          bytes: entry.bytes,
          compressedBytes: entry.compressedBytes,
          mime: entry.mime,
          ext: entry.ext,
          sha256: entry.sha256,
          cacheFileName: entry.cacheFileName,
        })),
        preflight: {
          blockers: [],
          warnings: [],
          gateStatus: { export: true, manual: true, draft_push: true },
        },
      }
      const html = `<!DOCTYPE html>\n<html lang="zh-CN">\n<head>\n<meta charset="utf-8">\n<meta name="viewport" content="width=device-width, initial-scale=1">\n<title>${escapeHtml(title)}</title>\n</head>\n<body>\n<article>\n<h1>${escapeHtml(title)}</h1>\n${htmlBody}</article>\n</body>\n</html>\n`
      const checklist = [
        `# 手工发布清单：${title}`,
        '',
        `- 渠道：${preset.name}（${cid}）`,
        `- slug：${slug}`,
        `- 日期：${date}`,
        `- 主题：${meta.topic ?? '—'}`,
        ...(meta.description ? [`- 摘要：${meta.description}`] : []),
        `- 正文字符数：${metaJson.wordCount}`,
        '',
        '## 图片顺序清单',
        ...(named.length > 0 ? named.map((entry) => `${entry.order}. ${entry.localPath}（原图：${entry.originalUrl}，${entry.compressedBytes} B）`) : ['（无图片）']),
        '',
        '## 平台提示',
        ...preset.hints.map((hint) => `- ${hint}`),
        '',
        '## 人工发布步骤',
        '1. 打开 article.html 预览或打开 article.md 复制正文/图片。',
        '2. 在平台后台新建文章，填写标题与摘要，粘贴正文并按顺序上传 images/ 中的图片。',
        '3. 发布后把最终文章 URL 回填到工作台「发布执行」的「回填发布链接」，状态将记为 manual_done。',
        '4. 本导出包不包含任何凭证/密钥；工作台不自动登录平台或执行外部发布。',
        '',
      ].join('\n')
      fs.mkdirSync(path.join(staging, 'images'), { recursive: true, mode: 0o700 })
      fs.mkdirSync(channelRoot, { recursive: true, mode: 0o700 })
      try {
        fs.writeFileSync(path.join(staging, 'article.md'), `${rewritten}\n`, 'utf8')
        fs.writeFileSync(path.join(staging, 'article.html'), html, 'utf8')
        fs.writeFileSync(path.join(staging, 'meta.json'), JSON.stringify(metaJson, null, 2) + '\n', 'utf8')
        fs.writeFileSync(path.join(staging, 'copy-checklist.md'), checklist, 'utf8')
        for (const image of named) fs.writeFileSync(path.join(staging, 'images', image.localName), image.buffer)
        let backup = null
        if (fs.existsSync(target)) backup = `${target}.old-${process.pid}-${Date.now()}`
        if (backup) fs.renameSync(target, backup)
        try {
          fs.renameSync(staging, target)
        } catch (error) {
          if (backup && fs.existsSync(backup) && !fs.existsSync(target)) fs.renameSync(backup, target)
          throw error
        }
        if (backup) { try { fs.rmSync(backup, { recursive: true, force: true }) } catch { /* ignore */ } }
      } catch (error) {
        try { fs.rmSync(staging, { recursive: true, force: true }) } catch { /* ignore */ }
        throw error
      }
      writeAssetCache(named, { cacheDir: defaultCacheDir(dataDir()) })
      const relDir = relativeToDataDir(dataDir(), target)
      const files = ['article.md', 'article.html', 'meta.json', 'copy-checklist.md', ...named.map((entry) => `images/${entry.localName}`)]
      return {
        artifacts: [
          {
            kind: 'manual_export',
            title: `手工导出包：${preset.name} ${dirName}`,
            path: `${relDir}/article.md`,
            contentHash: version.contentHash ?? null,
            meta: { channelId: cid, preset: preset.id, exportDir: relDir, imageCount: named.length },
          },
          {
            kind: 'manual_checklist',
            title: `手工发布清单：${dirName}`,
            path: `${relDir}/copy-checklist.md`,
            contentHash: version.contentHash ?? null,
            meta: { channelId: cid, preset: preset.id, exportDir: relDir },
          },
        ],
        summary: {
          channelId: cid,
          preset: preset.id,
          exportDir: relDir,
          date,
          slug,
          files,
          imageCount: named.length,
          images: metaJson.images,
          meta: { title, summary: metaJson.summary, slug, date, topic: metaJson.topic, versionHash: metaJson.versionHash },
          logPath: job?.logPath ?? null,
        },
      }
    },
    async publish() {
      throw createError('capability_unavailable', '手工导出渠道不支持系统发布，请使用导出包并人工回填')
    },
    async healthCheck() {
      const root = exportRoot()
      const checks = []
      let fatal = false
      try {
        if (!fs.existsSync(root)) {
          const parent = path.dirname(root)
          const parentOk = fs.existsSync(parent) && fs.statSync(parent).isDirectory()
          checks.push(makeCheck('manual.export_dir.missing', 'warn', [], parentOk ? `导出目录尚不存在（首次导出时创建）：${root}` : `导出目录父路径不可用：${parent}`))
        } else if (!fs.statSync(root).isDirectory()) {
          fatal = true
          checks.push(makeCheck('manual.export_dir.unavailable', 'block', [], `导出路径不是目录：${root}`))
        } else {
          fs.accessSync(root, fs.constants.R_OK | fs.constants.W_OK)
          checks.push(makeCheck('manual.export_dir.ready', 'info', [], '导出目录可读写'))
        }
      } catch {
        fatal = true
        checks.push(makeCheck('manual.export_dir.unavailable', 'block', [], `导出目录不可读写：${root}`))
      }
      return { ok: !fatal, checks, healthy: !fatal }
    },
  }
}
