// T9 WeChat local baseline export: staging pipeline with preflight gate, atomic target replacement,
// required 5 outputs (article.html/markdown/meta/images/README.txt), and copy-page data.
import fs from 'node:fs'
import path from 'node:path'
import { createError } from '../shared/errors.js'
import { parseGateMeta } from '../domain/hash.js'
import { resolveWechatAssets, nameExportImages, writeAssetCache, rewriteMarkdownImages, defaultCacheDir, extractImageUrls } from './assets.js'
import { renderWechatArticle } from './renderer.js'
import { preflightWechat } from './preflight.js'
import { countHtmlContent } from './gate.js'
import { generateWechatCovers } from './cover.js'

function cpLength(value) {
  return Array.from(String(value ?? '')).length
}

function safeShortTitle(article) {
  const raw = article?.channelOverrides?.wechat?.title ?? article?.channelTitleOverrides?.wechat?.title
  if (typeof raw !== 'string') return null
  const trimmed = raw.trim()
  if (trimmed.length === 0 || cpLength(trimmed) > 32) return null
  return trimmed
}

function escapeHtml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
}

function escapeHtmlText(value) {
  return String(value ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
}

function sanitizeSlug(value) {
  const raw = String(value ?? '').trim()
  const cleaned = raw.replace(/[^A-Za-z0-9._-]+/g, '-').replace(/^-+|-+$/g, '')
  if (cleaned.length === 0 || cleaned === '.' || cleaned === '..') return 'article'
  return cleaned.slice(0, 120)
}

function parseCanonical(version) {
  if (!version) return null
  try {
    if (typeof version.canonicalJson === 'string') return JSON.parse(version.canonicalJson)
    if (version.canonicalJson && typeof version.canonicalJson === 'object') return version.canonicalJson
  } catch { /* ignore */ }
  return null
}

function stripTagsToText(html) {
  return String(html ?? '')
    .replace(/<script\b[\s\S]*?<\/script>/gi, '')
    .replace(/<style\b[\s\S]*?<\/style>/gi, '')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(p|h[1-6]|li|blockquote|pre|tr|section)>/gi, '\n')
    .replace(/<[^>]+>/g, '')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&amp;/gi, '&')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
}

function relativeToDataDir(dataDir, target) {
  const rel = path.relative(path.resolve(dataDir), path.resolve(target))
  if (!rel || rel.startsWith('..') || path.isAbsolute(rel)) {
    // Fallback to a safe path under artifacts/exports if dirs are custom outside dataDir.
    return path.relative(path.resolve(dataDir), path.resolve(target)).split(path.sep).join('/')
  }
  return rel.split(path.sep).join('/')
}

export function buildCopyPageMarkdown(rewrittenMarkdown) {
  return String(rewrittenMarkdown ?? '')
}

export function buildCopyPageData({ render, namedImages, title, shortTitle = null, effectiveTitle, rewrittenMarkdown, dataUrlMap }) {
  const images = (namedImages ?? []).map((entry) => {
    const dataUrl = dataUrlMap?.get(entry.originalUrl) ?? `data:${entry.mime};base64,${entry.buffer.toString('base64')}`
    return {
      index: entry.index,
      order: entry.order,
      originalUrl: entry.originalUrl,
      localName: entry.localName,
      mime: entry.mime,
      ext: entry.ext,
      width: entry.width ?? null,
      height: entry.height ?? null,
      bytes: entry.compressedBytes,
      dataUrl,
    }
  })
  const urlToDataUrl = new Map(images.map((image) => [image.originalUrl, image.dataUrl]))
  const localToDataUrl = new Map((namedImages ?? []).map((entry) => [entry.localPath, urlToDataUrl.get(entry.originalUrl)]))
  let html = render?.html ?? ''
  html = html.replace(/<img\b([^>]*?)\bsrc=(["'])([^"']+)\2([^>]*)>/gi, (full, pre, quote, src, post) => {
    const dataUrl = localToDataUrl.get(src) ?? urlToDataUrl.get(src)
    if (!dataUrl) return full
    return `<img${pre}src="${dataUrl}"${post}>`
  })
  const markdown = buildCopyPageMarkdown(rewrittenMarkdown)
  const plainText = stripTagsToText(render?.html ?? '')
  return {
    title: String(title ?? ''),
    shortTitle: shortTitle ?? null,
    effectiveTitle: String(effectiveTitle ?? title ?? ''),
    html,
    markdown,
    plainText,
    images,
    phoneWidth: 375,
    themeId: render?.themeId ?? 'default',
    tokens: render?.tokens ?? null,
    warnings: (render?.warnings ?? []).map((w) => w.id ?? String(w)),
  }
}

function composeArticleHtml({ render, title, effectiveTitle, htmlFragment }) {
  const headingStyle = render?.tokens ? `font-size:24px;line-height:1.4;color:${render.tokens.colors.heading};font-weight:bold;margin:0 0 16px;` : 'font-weight:bold;margin:0 0 16px;'
  let body = htmlFragment
  if (!body.includes(escapeHtml(effectiveTitle)) && !body.includes(escapeHtmlText(effectiveTitle))) {
    body = `<section style="margin:0 0 16px;"><h1 style="${headingStyle}">${escapeHtml(effectiveTitle)}</h1></section>\n${body}`
  }
  return {
    title: effectiveTitle,
    html: `<!DOCTYPE html>\n<html lang="zh-CN">\n<head>\n<meta charset="utf-8">\n<meta name="viewport" content="width=device-width, initial-scale=1">\n<title>${escapeHtml(effectiveTitle)}</title>\n</head>\n<body style="margin:0;padding:16px;background:#FFFFFF;">\n${body}\n</body>\n</html>\n`,
  }
}

function buildReadme({ title, shortTitle, effectiveTitle, date, slug, namedImages, useShortTitle }) {
  const lines = []
  lines.push('微信公众号本地基线导出包')
  lines.push('============================')
  lines.push(`标题（原题）：${title}`)
  if (shortTitle) lines.push(`已保存短标题：${shortTitle}`)
  lines.push(`实际使用标题：${effectiveTitle}${useShortTitle ? '（显式使用短标题）' : '（默认使用原题）'}`)
  lines.push(`日期：${date}`)
  lines.push(`slug：${slug}`)
  lines.push('')
  lines.push(`图片顺序清单（共 ${namedImages.length} 张）：`)
  if (namedImages.length === 0) lines.push('- （无图片）')
  for (const image of namedImages) {
    lines.push(`${image.order}. ${image.localName} | 原图：${image.originalUrl} | ${image.width ?? '?'}x${image.height ?? '?'} | ${image.compressedBytes} bytes`)
  }
  lines.push('')
  lines.push('人工发布步骤：')
  lines.push('1. 打开 article.html 或复制页，确认标题使用原题（仅显式选择短标题时才使用已保存短标题）。')
  lines.push('2. 在公众号后台新建图文，按顺序上传 images/ 中图片，并按上面图片顺序清单粘贴到正文对应位置。')
  lines.push('3. 粘贴正文并检查图片显示；若预检有告警（标题长度/作者/摘要等），按需调整，但不影响本地基线上传。')
  lines.push('4. 发布后回到内容工作台，使用人工回填登记公众号链接（mark-published），状态记为 manual_done。')
  lines.push('')
  lines.push('说明：本包仅用于本地导出/人工粘贴；不含公众号 API 凭证、不包含草稿推送能力。')
  return lines.join('\n') + '\n'
}

export async function prepareWechatExport(input = {}) {
  const article = input.article
  const version = input.version
  if (!article || !version) throw createError('preview_required', '公众号导出需要文章当前版本')
  const config = input.config ?? {}
  const options = input.options ?? {}
  const clock = input.clock
  const fetchImpl = input.fetchImpl ?? config.fetchImpl
  const nowMs = clock?.now ? clock.now() : (options.now !== undefined ? Number(options.now) : Date.now())
  const canonical = parseCanonical(version) ?? {}
  const title = String(canonical.title ?? article.title ?? '')
  const markdown = typeof canonical.body === 'string' ? canonical.body : ''
  const meta = { ...parseGateMeta(markdown), ...(canonical.meta ?? {}) }
  const markdownBody = /^---\r?\n[\s\S]*?\r?\n---(?:\r?\n|$)/.test(markdown) ? markdown.replace(/^---\r?\n[\s\S]*?\r?\n---(?:\r?\n|$)/, '') : markdown
  const mdAuthorMatch = /^---\r?\n([\s\S]*?)\r?\n---/.exec(markdown)?.[1]?.match(/^author:\s*["']?([^\n"']+)["']?\s*$/m)
  const articleAuthor = meta?.author ?? mdAuthorMatch?.[1]?.trim() ?? ''
  const dateRaw = meta?.date ?? options.date ?? new Date(nowMs).toISOString().slice(0, 10)
  const date = /^\d{4}-\d{2}-\d{2}$/.test(String(dateRaw)) ? String(dateRaw) : new Date(nowMs).toISOString().slice(0, 10)
  const slug = sanitizeSlug(article.slug ?? options.slug ?? version.id ?? 'article')
  const dataDir = path.resolve(String(config.dataDir ?? options.dataDir ?? process.cwd()))
  const exportRoot = path.resolve(String(options.exportDir ?? config.exportDir ?? path.join(dataDir, 'exports')))
  const wechatRoot = path.join(exportRoot, 'wechat')
  const targetDir = path.join(wechatRoot, `${date}-${slug}`)
  const cacheDir = options.cacheDir ?? path.join(dataDir, 'cache', 'wechat-images')
  const blogRepoDir = options.blogRepoDir ?? config.blogRepoDir
  const imageStoreDir = options.imageStoreDir ?? config.imageStoreDir ?? (blogRepoDir ? path.join(path.dirname(path.resolve(blogRepoDir)), 'image_store') : undefined)

  fs.mkdirSync(wechatRoot, { recursive: true, mode: 0o700 })
  const stagingDir = fs.mkdtempSync(path.join(wechatRoot, '.staging-'))
  const cleanupStaging = () => { try { fs.rmSync(stagingDir, { recursive: true, force: true }) } catch { /* ignore */ } }
  try {
    const assetResult = await resolveWechatAssets({
      markdown: markdownBody,
      blogRepoDir,
      imageStoreDir,
      fetchImpl,
      sharpImpl: input.sharpImpl,
      allowNetwork: true,
      timeoutMs: options.assetTimeoutMs ?? input.assetTimeoutMs,
      maxDownloadBytes: options.maxDownloadBytes ?? input.maxDownloadBytes ?? config.wechat?.maxImageDownloadBytes,
    })
    const namedImages = nameExportImages(assetResult.entries)
    const rewriteMap = new Map(namedImages.map((entry) => [entry.originalUrl, entry.localPath]))
    const rewrittenMarkdown = rewriteMarkdownImages(markdownBody, rewriteMap)
    const tokensInput = options.tokens ?? config.wechat?.tokens ?? config.tokens
    const themeId = options.themeId ?? config.wechat?.themeId ?? config.themeId ?? 'default'
    const render = renderWechatArticle(rewrittenMarkdown, tokensInput !== undefined ? { tokens: tokensInput, themeId } : { themeId })
    const shortTitle = safeShortTitle(article)
    const useShortTitle = options.useShortTitle === true && shortTitle !== null
    const effectiveTitle = useShortTitle ? shortTitle : title
    const generatedAt = options.generatedAt ?? clock?.nowIso?.() ?? new Date(nowMs).toISOString()
    let covers = null
    let coverError = null
    try {
      covers = generateWechatCovers({
        title: effectiveTitle,
        digest: meta?.description ?? article.description ?? '',
        subtitle: article.channelOverrides?.wechat?.subtitle,
        author: articleAuthor || config.wechat?.defaultAuthor || config.defaultAuthor || '',
        brandName: config.wechat?.brandName ?? config.brandName,
        brandLineTemplate: config.wechat?.brandLineTemplate,
        tokens: render.tokens,
        config,
        clock,
        now: nowMs,
        generatedAt,
        fontPath: options.fontPath ?? config.wechat?.fontPath,
        fontPaths: options.fontPaths ?? config.wechat?.fontPaths,
        ResvgImpl: input.ResvgImpl,
      })
    } catch (error) {
      coverError = error
    }
    const fragment = render.html
    const composed = composeArticleHtml({ render, title, effectiveTitle, htmlFragment: fragment })
    const articleHtml = composed.html
    const sourceCounts = countHtmlContent(articleHtml)
    const assetsInput = {
      images: namedImages.map((entry) => ({
        url: entry.originalUrl,
        ok: true,
        resolved: true,
        compressedSizeBytes: entry.compressedBytes,
        originalBytes: entry.bytes,
        formatSupported: true,
      })),
      unresolved: assetResult.unresolved,
      oversized: assetResult.oversized,
    }
    const preflight = preflightWechat({
      title,
      markdown: rewrittenMarkdown,
      html: articleHtml,
      sourceCounts,
      author: articleAuthor || config.wechat?.defaultAuthor || config.defaultAuthor || '',
      digest: meta?.description ?? '',
      channelOverrides: article.channelOverrides ?? article.channelTitleOverrides ?? {},
      tokens: render.tokens,
      themeId: render.themeId,
      cover: covers ? { ok: true, width: covers.cover235.width, height: covers.cover235.height } : { ok: false, reason: 'cover_error', message: String(coverError?.message ?? 'cover generation failed') },
      assets: assetsInput,
      brandName: config.wechat?.brandName ?? config.brandName,
      config,
    })
    if (!preflight.gateStatus.export) {
      throw createError('preflight_failed', '公众号导出预检存在基线阻断项', {
        checks: preflight.checks,
        gateStatus: preflight.gateStatus,
        channelId: 'wechat',
        gate: 'export',
      })
    }
    fs.mkdirSync(path.join(stagingDir, 'images'), { recursive: true })
    const imagesDir = path.join(stagingDir, 'images')
    for (const image of namedImages) {
      fs.writeFileSync(path.join(imagesDir, image.localName), image.buffer)
    }
    const articleMd = rewrittenMarkdown
    const metaJson = {
      title,
      shortTitle: shortTitle ?? null,
      effectiveTitle,
      author: articleAuthor || config.wechat?.defaultAuthor || config.defaultAuthor || '',
      digest: meta?.description ?? '',
      sourceUrl: article.yuqueUrl ?? article.canonicalUrl ?? null,
      externalLinks: Array.isArray(article.externalLinks) ? article.externalLinks : [],
      contentHash: version.contentHash ?? null,
      themeId: render.themeId,
      tokensVersion: preflight.themeId === render.themeId ? 1 : 1,
      generatedAt,
      images: namedImages.map((image) => ({
        order: image.order,
        index: image.index,
        originalUrl: image.originalUrl,
        localName: image.localName,
        fileName: image.localName,
        width: image.width ?? null,
        height: image.height ?? null,
        bytes: image.bytes,
        compressedBytes: image.compressedBytes,
        mime: image.mime,
        ext: image.ext,
        sha256: image.sha256,
        cacheFileName: image.cacheFileName,
      })),
      preflight: {
        blockers: preflight.checks.filter((c) => c.severity === 'block').map((c) => c.id),
        warnings: preflight.checks.filter((c) => c.severity === 'warn').map((c) => c.id),
        gateStatus: preflight.gateStatus,
        checks: preflight.checks,
      },
      channelId: 'wechat',
      articleId: article.id,
      versionId: version.id,
      slug,
      date,
      useShortTitle,
      covers: {
        cover235: { width: covers.cover235.width, height: covers.cover235.height, sha256: covers.cover235.sha256, bytes: covers.cover235.bytes },
        cover11: { width: covers.cover11.width, height: covers.cover11.height, sha256: covers.cover11.sha256, bytes: covers.cover11.bytes },
      },
    }
    const copyPage = buildCopyPageData({
      render,
      namedImages,
      title,
      shortTitle: shortTitle ?? null,
      effectiveTitle,
      rewrittenMarkdown,
    })
    fs.writeFileSync(path.join(stagingDir, 'article.html'), articleHtml, 'utf8')
    fs.writeFileSync(path.join(stagingDir, 'article.md'), articleMd, 'utf8')
    fs.writeFileSync(path.join(stagingDir, 'meta.json'), JSON.stringify(metaJson, null, 2) + '\n', 'utf8')
    fs.writeFileSync(path.join(stagingDir, 'README.txt'), buildReadme({ title, shortTitle, effectiveTitle, date, slug, namedImages, useShortTitle }), 'utf8')
    // Atomic replace target directory: keep old target as backup until new staging renamed in.
    const backupDir = path.join(wechatRoot, `.old-${process.pid}-${Date.now()}`)
    let hadOld = false
    try {
      if (fs.existsSync(targetDir)) {
        fs.renameSync(targetDir, backupDir)
        hadOld = true
      }
      fs.renameSync(stagingDir, targetDir)
    } catch (error) {
      if (hadOld) {
        try { if (!fs.existsSync(targetDir)) fs.renameSync(backupDir, targetDir) } catch { /* ignore */ }
      }
      throw error
    }
    if (hadOld) { try { fs.rmSync(backupDir, { recursive: true, force: true }) } catch { /* ignore */ } }
    try { writeAssetCache(namedImages, { cacheDir }) } catch { /* cache is best-effort */ }
    const relDir = relativeToDataDir(dataDir, targetDir).split(path.sep).join('/')
    return {
      exportDir: targetDir,
      relDir,
      files: {
        html: 'article.html',
        markdown: 'article.md',
        meta: 'meta.json',
        readme: 'README.txt',
        imagesDir: 'images',
      },
      meta: metaJson,
      preflight,
      copyPage,
      covers: {
        cover235: { width: covers.cover235.width, height: covers.cover235.height, sha256: covers.cover235.sha256, bytes: covers.cover235.bytes },
        cover11: { width: covers.cover11.width, height: covers.cover11.height, sha256: covers.cover11.sha256, bytes: covers.cover11.bytes },
      },
      imageCount: namedImages.length,
      artifacts: [
        {
          kind: 'wechat_html',
          title: `公众号 HTML：${title}`,
          path: `${relDir}/article.html`,
          contentHash: version.contentHash ?? null,
          meta: { channelId: 'wechat', exportDir: relDir, themeId: render.themeId, tokensVersion: 1 },
        },
        {
          kind: 'wechat_export',
          title: `公众号导出包：${date}-${slug}`,
          path: `${relDir}/meta.json`,
          contentHash: version.contentHash ?? null,
          meta: { channelId: 'wechat', exportDir: relDir, imageCount: namedImages.length, preflight: metaJson.preflight.gateStatus },
        },
      ],
    }
  } catch (error) {
    cleanupStaging()
    throw error
  }
}

export const exportWechatArticle = prepareWechatExport
export const buildCopyPageDataForWechat = buildCopyPageData
