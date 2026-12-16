import fs from 'node:fs'
import path from 'node:path'
import { createError } from '../shared/errors.js'
import { emitEvent, resolveEventActor } from '../shared/events.js'
import { IDEA_STATUSES } from '../shared/statuses.js'
import { isPathInside, resolveSafePath } from './exports.js'

function cleanCell(cell) {
  return String(cell ?? '').trim()
}

function stripOuterPipes(line) {
  let s = line.trim()
  if (!s.startsWith('|')) return null
  s = s.slice(1)
  if (s.endsWith('|')) s = s.slice(0, -1)
  return s.split('|').map((part) => part.trim())
}

function isSeparatorRow(cells) {
  return cells.every((cell) => /^:?-{2,}:?$/.test(cell.replace(/\s+/g, '')))
}

function headerIndex(headers) {
  const index = {}
  headers.forEach((raw, idx) => {
    const name = raw.replace(/\s+/g, '')
    if (name === '#' || name === '序号') index.row = idx
    else if (name === '选题' || name.toLowerCase() === 'title') index.title = idx
    else if (name === '栏目' || name.toLowerCase() === 'column') index.column = idx
    else if (name === '核心角度' || name.toLowerCase() === 'angle') index.angle = idx
    else if (name === '素材/切入点' || name === '素材' || name.toLowerCase() === 'source_refs') index.sourceRefs = idx
    else if (name === '视觉设计' || name.toLowerCase() === 'visual_note') index.visualNote = idx
    else if (name === '状态' || name.toLowerCase() === 'status') index.status = idx
  })
  return index
}

export function parseTopicPoolMarkdown(text) {
  if (typeof text !== 'string' || text.trim().length === 0) throw createError('bad_request', '导入文件为空')
  const lines = text.replace(/\r\n/g, '\n').replace(/\r/g, '\n').split('\n')
  const rows = []
  let idx = null
  let ordinal = 0
  for (const line of lines) {
    const cells = stripOuterPipes(line)
    if (!cells) { idx = null; continue }
    if (isSeparatorRow(cells)) continue
    const candidate = headerIndex(cells)
    if (candidate.title !== undefined && candidate.status !== undefined) {
      idx = candidate
      ordinal = 0
      continue
    }
    if (!idx || idx.title === undefined || idx.status === undefined) continue
    if (cells.every((cell) => cell === '')) continue
    ordinal += 1
    const rawRowNo = idx.row !== undefined ? cleanCell(cells[idx.row]) : ''
    const row = rawRowNo !== '' ? rawRowNo : String(ordinal)
    rows.push({
      row,
      title: cleanCell(cells[idx.title]),
      column: idx.column !== undefined ? cleanCell(cells[idx.column]) : '',
      angle: idx.angle !== undefined ? cleanCell(cells[idx.angle]) : '',
      sourceRefs: idx.sourceRefs !== undefined ? cleanCell(cells[idx.sourceRefs]) : '',
      visualNote: idx.visualNote !== undefined ? cleanCell(cells[idx.visualNote]) : '',
      status: idx.status !== undefined ? cleanCell(cells[idx.status]) : '',
    })
  }
  if (rows.length === 0) throw createError('bad_request', '未找到可解析的选题表格行')
  return rows
}

function resolveBlogInput(services, inputPath, defaultRel, { directory = false } = {}) {
  const repoDir = services.config?.blogRepoDir
  if (typeof repoDir !== 'string' || repoDir.trim().length === 0) {
    throw createError('bad_request', 'blogRepoDir 未配置，无法导入本地文件', { field: 'blogRepoDir' })
  }
  const root = path.resolve(repoDir)
  if (!fs.existsSync(root)) throw createError('not_found', `blogRepoDir 不存在：${root}`)
  let relative
  if (typeof inputPath === 'string' && inputPath.trim().length > 0) {
    const raw = inputPath.trim()
    if (path.isAbsolute(raw)) {
      if (!isPathInside(root, raw)) throw createError('bad_request', '导入路径越出 blogRepoDir', { field: 'path' })
      relative = path.relative(root, raw)
    } else {
      relative = raw
    }
  } else {
    relative = defaultRel
  }
  const safe = resolveSafePath(root, relative, { fsOps: services.fsOps, field: 'path' })
  if (!fs.existsSync(safe)) throw createError('not_found', `导入路径不存在：${relative}`)
  return safe
}

function extractUrls(text) {
  if (typeof text !== 'string') return []
  const matches = text.match(/https?:\/\/[^\s，。；;）)""'<>]+/g) ?? []
  return [...new Set(matches.map((url) => url.replace(/[.,]+$/, '')))]
}

function extractDocId(text) {
  if (typeof text !== 'string') return null
  const explicit = /doc_id\s*[:：]?\s*(\d{4,})/i.exec(text) ?? /语雀\s*doc\s*(\d{4,})/i.exec(text) ?? /\/docs\/(\d{4,})/.exec(text)
  return explicit ? explicit[1] : null
}

export function importTopicPool(services, { path: inputPath, actor: providedActor } = {}) {
  const file = resolveBlogInput(services, inputPath, path.join('docs', 'topic-pool.md'))
  const text = fs.readFileSync(file, 'utf8')
  const rows = parseTopicPoolMarkdown(text)
  const actor = resolveEventActor(providedActor, services.resolveActor)
  const skipped = []
  const createdArticleIds = []
  let imported = 0
  for (const row of rows) {
    if (!row.title) {
      skipped.push({ row: row.row, reason: 'missing_title' })
      continue
    }
    if (!IDEA_STATUSES.includes(row.status)) {
      skipped.push({ row: row.row, title: row.title, reason: 'invalid_status' })
      continue
    }
    if (services.ideas.findByTitle(row.title)) {
      skipped.push({ row: row.row, title: row.title, reason: 'already_exists' })
      continue
    }
    const idea = services.ideas.create({
      title: row.title,
      column: row.column || null,
      angle: row.angle || null,
      sourceRefs: row.sourceRefs || null,
      visualNote: row.visualNote || null,
      status: row.status,
      sourceRow: row.row,
    }, { actor })
    imported += 1
    emitEvent(services.events, { action: 'idea.imported', entityType: 'idea', entityId: idea.id, actor, payload: { ideaId: idea.id, title: idea.title, row: row.row, status: row.status } })
    if (row.status === 'published') {
      const urls = extractUrls(row.sourceRefs)
      const yuqueUrl = urls.find((url) => /yuque\.com/i.test(url)) ?? null
      const canonicalUrl = urls.find((url) => !/yuque\.com/i.test(url)) ?? urls[0] ?? null
      const docId = extractDocId(row.sourceRefs)
      const sourceLink = canonicalUrl ?? yuqueUrl
      const existingArticle = (docId ? services.db.get('SELECT id FROM articles WHERE yuque_doc_id = ? AND deleted_at IS NULL', docId) : null)
        ?? services.db.get('SELECT id FROM articles WHERE title = ? AND deleted_at IS NULL', row.title)
      if (existingArticle) {
        // Published row may run after legacy import (A1/A6 order): associate existing article + external link instead of duplicating.
        const current = services.articles.get(existingArticle.id)
        if (sourceLink && !(current.externalLinks ?? []).some((link) => link.url === sourceLink)) {
          try {
            services.links.add({ entityType: 'article', entityId: current.id, kind: 'external', label: '来源参考', url: sourceLink, actor })
          } catch { /* invalid/duplicate link must not fail import */ }
        }
        if ((docId && !current.yuqueDocId) || (canonicalUrl && !current.canonicalUrl) || (yuqueUrl && !current.yuqueUrl)) {
          try {
            services.articles.update(current.id, {
              ...(docId && !current.yuqueDocId ? { yuqueDocId: docId } : {}),
              ...(yuqueUrl && !current.yuqueUrl ? { yuqueUrl } : {}),
              ...(canonicalUrl && !current.canonicalUrl ? { canonicalUrl } : {}),
            }, { actor })
          } catch { /* keep existing edits */ }
        }
      } else {
        const article = services.articles.create({
          ideaId: idea.id,
          title: row.title,
          yuqueDocId: docId,
          yuqueUrl,
          canonicalUrl,
          externalLinks: sourceLink ? [{ kind: 'external', label: '来源参考', url: sourceLink }] : [],
        }, { actor })
        createdArticleIds.push(article.id)
        emitEvent(services.events, { action: 'article.imported', entityType: 'article', entityId: article.id, actor, payload: { articleId: article.id, ideaId: idea.id, title: article.title, yuqueDocId: article.yuqueDocId, row: row.row } })
      }
    }
  }
  return { imported, skipped, createdArticleIds }
}

function parseFrontmatter(text) {
  const normalized = text.replace(/\r\n/g, '\n').replace(/\r/g, '\n')
  if (!normalized.startsWith('---\n')) return null
  const end = normalized.indexOf('\n---', 4)
  if (end === -1) return null
  const block = normalized.slice(4, end)
  const fm = {}
  let listKey = null
  for (const line of block.split('\n')) {
    if (!line.trim() || line.trim().startsWith('#')) continue
    if (/^\s+-\s+/.test(line)) {
      if (listKey) fm[listKey].push(cleanCell(line.replace(/^\s+-\s+/, '')))
      continue
    }
    const m = /^([A-Za-z0-9_-]+)\s*:\s*(.*)$/.exec(line.trim())
    if (!m) continue
    const key = m[1]
    const rawValue = m[2].trim()
    if (rawValue === '') {
      fm[key] = []
      listKey = key
      continue
    }
    listKey = null
    if (/^".*"$/.test(rawValue)) fm[key] = rawValue.slice(1, -1).replace(/\\"/g, '"')
    else if (/^'.*'$/.test(rawValue)) fm[key] = rawValue.slice(1, -1).replace(/''/g, "'")
    else if (/^(true|false)$/i.test(rawValue)) fm[key] = rawValue.toLowerCase() === 'true'
    else fm[key] = rawValue
  }
  return fm
}

function slugFromLegacy(fm, filename) {
  if (typeof fm.slug === 'string' && fm.slug.trim()) return fm.slug.trim()
  const base = path.basename(filename, '.md')
  const m = /^(\d{4}-\d{2}-\d{2})-(.+)$/.exec(base)
  return m ? m[2] : base
}

function legacyCanonicalUrl(services, fm, slug) {
  const direct = fm.canonical_url ?? fm.canonicalUrl ?? fm.url
  if (typeof direct === 'string' && /^https?:\/\//.test(direct)) return direct
  const base = String(services.config?.siteBaseUrl ?? '').replace(/\/+$/, '')
  if (base && typeof fm.date === 'string' && slug) return `${base}/ai/${fm.date}-${slug}.html`
  return null
}

function loadTopicPublishedRows(services) {
  const repoDir = services.config?.blogRepoDir
  if (typeof repoDir !== 'string' || repoDir.trim().length === 0) return []
  const file = path.resolve(repoDir, 'docs', 'topic-pool.md')
  if (!fs.existsSync(file)) return []
  try {
    return parseTopicPoolMarkdown(fs.readFileSync(file, 'utf8')).filter((row) => row.status === 'published')
  } catch {
    return []
  }
}

export function importLegacyArticles(services, { path: inputPath, actor: providedActor } = {}) {
  const target = resolveBlogInput(services, inputPath, 'ai')
  const stat = fs.statSync(target)
  let files
  if (stat.isDirectory()) {
    files = fs.readdirSync(target).filter((name) => name.endsWith('.md')).sort().map((name) => path.join(target, name))
  } else {
    files = [target]
  }
  const actor = resolveEventActor(providedActor, services.resolveActor)
  const topicPublished = loadTopicPublishedRows(services)
  const skipped = []
  const articleIds = []
  let imported = 0
  for (const file of files) {
    if (path.basename(file) === 'index.md') continue
    const text = fs.readFileSync(file, 'utf8')
    const fm = parseFrontmatter(text)
    if (!fm || typeof fm.title !== 'string' || fm.title.trim().length === 0) {
      skipped.push({ title: null, reason: 'invalid_frontmatter', file: path.basename(file) })
      continue
    }
    const title = fm.title.trim()
    let yuqueDocId = fm.yuque_id !== undefined && fm.yuque_id !== null && String(fm.yuque_id).trim() !== '' ? String(fm.yuque_id).trim() : null
    let yuqueUrl = typeof fm.yuque_url === 'string' && fm.yuque_url.trim() !== '' ? fm.yuque_url.trim() : null
    const publish = fm.publish
    if (publish === false) {
      skipped.push({ title, yuqueDocId: yuqueDocId ?? undefined, reason: 'unpublished' })
      continue
    }
    const slug = slugFromLegacy(fm, file)
    let canonicalUrl = legacyCanonicalUrl(services, fm, slug)
    if ((!yuqueDocId || !yuqueUrl) && topicPublished.length > 0) {
      const fileBase = path.basename(file, '.md')
      const match = topicPublished.find((row) => {
        const refs = row.sourceRefs || ''
        if (canonicalUrl && refs.includes(canonicalUrl)) return true
        if (refs.includes(fileBase)) return true
        if (refs.includes(`/ai/${fm.date ?? ''}-${slug}.html`)) return true
        return false
      })
      if (match) {
        if (!yuqueDocId) yuqueDocId = extractDocId(match.sourceRefs)
        if (!yuqueUrl) yuqueUrl = extractUrls(match.sourceRefs).find((url) => /yuque\.com/i.test(url)) ?? null
      }
    }
    const existing = yuqueDocId
      ? services.db.get('SELECT id FROM articles WHERE yuque_doc_id = ? AND deleted_at IS NULL', yuqueDocId)
      : null
    const existingByTitle = existing ? null : services.articles.list({ limit: 1000 }).find((article) => article.title === title)
    if (existing || existingByTitle) {
      skipped.push({ title, ...(yuqueDocId ? { yuqueDocId } : {}), reason: 'already_exists' })
      continue
    }
    const id = services.ids.next('article')
    const at = services.clock.now()
    services.db.transaction(() => {
      services.db.run(
        `INSERT INTO articles (id, idea_id, title, slug, yuque_doc_id, yuque_space, yuque_url, local_path, canonical_url, status, current_version_id, source_hash, last_synced_at, yuque_updated_at, channel_overrides, external_links_json, revision, created_at, updated_at)
         VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
        id, null, title, slug, yuqueDocId, null, yuqueUrl, null, canonicalUrl, 'published', null, null, null, fm.yuque_updated_at ?? null, '{}', '[]', 1, at, at,
      )
      emitEvent(services.events, { action: 'article.imported', entityType: 'article', entityId: id, actor, payload: { articleId: id, title, slug, yuqueDocId, canonicalUrl, file: path.basename(file) } })
    })
    imported += 1
    articleIds.push(id)
  }
  return { imported, skipped, articleIds }
}
