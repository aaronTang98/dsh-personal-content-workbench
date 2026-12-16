import { createError } from '../shared/errors.js'
import { assertArticleTransition, DIRECT_ARTICLE_INITIAL_STATUSES, mapIdeaStatusToArticleStatus } from '../shared/statuses.js'
import { emitEvent, resolveEventActor } from '../shared/events.js'
import { articleToDto, publicationToDto, versionToDto } from './dto.js'
import { createLinksService } from './links.js'

function pick(obj, camel, snake) {
  if (Object.hasOwn(obj ?? {}, camel)) return obj[camel]
  return obj?.[snake]
}

function strOrNull(value) {
  if (value === undefined || value === null) return null
  return typeof value === 'string' ? value : String(value)
}

function parseJson(value, fallback) {
  try {
    if (typeof value !== 'string') return fallback
    return JSON.parse(value)
  } catch {
    return fallback
  }
}

function defaultSlug(title, id) {
  const base = String(title ?? '').toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60)
  return base || `article-${String(id).slice(-8)}`
}

function extractUrl(text) {
  if (typeof text !== 'string') return null
  const match = /https?:\/\/[^\s)\]"'<>]+/.exec(text)
  return match ? match[0] : null
}

function codepointLength(value) {
  return Array.from(value).length
}

function validateChannelOverrides(input) {
  if (input === undefined || input === null) return {}
  if (typeof input !== 'object' || Array.isArray(input)) throw createError('bad_request', 'channelOverrides 必须是对象', { field: 'channelOverrides' })
  const out = {}
  for (const [channelId, value] of Object.entries(input)) {
    if (!value || typeof value !== 'object' || Array.isArray(value)) throw createError('bad_request', `channelOverrides.${channelId} 必须是对象`, { field: `channelOverrides.${channelId}` })
    out[channelId] = { ...value }
  }
  if (Object.hasOwn(out, 'wechat') && out.wechat.title !== undefined) {
    const title = out.wechat.title
    if (typeof title !== 'string' || title.trim().length === 0) {
      throw createError('bad_request', '公众号短标题不能为空', { field: 'channelOverrides.wechat.title' })
    }
    if (codepointLength(title.trim()) > 32) {
      throw createError('bad_request', '公众号短标题不能超过 32 个字符', { field: 'channelOverrides.wechat.title' })
    }
    out.wechat.title = title.trim()
  }
  if (Object.hasOwn(out, 'wechat') && out.wechat.subtitle !== undefined) {
    if (typeof out.wechat.subtitle !== 'string') throw createError('bad_request', '公众号副标题必须是字符串', { field: 'channelOverrides.wechat.subtitle' })
  }
  return out
}

export function createArticlesService({ db, events = null, clock, ids, resolveActor, links, reviewProvider } = {}) {
  const now = () => (clock?.now ? clock.now() : Date.now())
  const nextId = (prefix = 'article') => (ids?.next ? ids.next(prefix) : `${prefix}_${Math.random().toString(36).slice(2, 10)}`)
  const actorFor = (actor) => resolveEventActor(actor, resolveActor)
  const linkService = links ?? createLinksService({ db, events, clock, ids, resolveActor })

  function loadRow(id) {
    const row = db.get('SELECT * FROM articles WHERE id = ? AND deleted_at IS NULL', id)
    if (!row) throw createError('not_found', `文章不存在：${String(id)}`, { id })
    return row
  }

  function currentVersionRow(row) {
    if (!row.current_version_id) return null
    return db.get('SELECT * FROM article_versions WHERE id = ?', row.current_version_id) ?? null
  }

  function publicationsFor(articleId) {
    return db.query('SELECT * FROM publications WHERE article_id = ? ORDER BY created_at ASC, rowid ASC', articleId).map(publicationToDto)
  }

  function dtoFor(row) {
    const current = currentVersionRow(row)
    return articleToDto(row, {
      currentVersion: current ? versionToDto(current) : null,
      publications: publicationsFor(row.id),
      externalLinks: linkService.list('article', row.id),
    })
  }

  function create(input = {}, opts = {}) {
    if (!input || typeof input !== 'object') throw createError('bad_request', '文章参数必须是对象')
    const title = typeof input.title === 'string' ? input.title.trim() : ''
    if (!title) throw createError('bad_request', '文章标题不能为空', { field: 'title' })
    let ideaRow = null
    let initialStatus
    let canonicalUrl = strOrNull(pick(input, 'canonicalUrl', 'canonical_url'))
    let linksInput = pick(input, 'externalLinks', 'external_links')
    if (pick(input, 'ideaId', 'idea_id')) {
      const ideaId = pick(input, 'ideaId', 'idea_id')
      ideaRow = db.get('SELECT * FROM ideas WHERE id = ? AND deleted_at IS NULL', ideaId)
      if (!ideaRow) throw createError('not_found', `选题不存在：${String(ideaId)}`, { ideaId })
      initialStatus = mapIdeaStatusToArticleStatus(ideaRow.status)
      if (!canonicalUrl) canonicalUrl = extractUrl(ideaRow.source_refs)
      if (!canonicalUrl) {
        const ideaLinks = parseJson(ideaRow.external_links_json, [])
        canonicalUrl = extractUrl(ideaLinks.map((item) => item.url).join(' '))
      }
      if (linksInput === undefined) linksInput = parseJson(ideaRow.external_links_json, [])
    } else {
      initialStatus = input.status ?? 'outline'
      if (!DIRECT_ARTICLE_INITIAL_STATUSES.includes(initialStatus)) {
        throw createError('bad_request', `直接创建文章初始状态仅允许 idea|outline，收到：${String(initialStatus)}`, { field: 'status' })
      }
    }
    const channelOverrides = validateChannelOverrides(pick(input, 'channelOverrides', 'channel_overrides') ?? pick(input, 'channelTitleOverrides', 'channel_title_overrides'))
    const normalizedLinks = linkService.normalize(linksInput ?? [])
    const rawSlug = pick(input, 'slug', 'slug')
    const id = nextId('article')
    const at = now()
    const slug = typeof rawSlug === 'string' && rawSlug.trim().length > 0 ? rawSlug.trim() : defaultSlug(title, id)
    const yuqueDocId = pick(input, 'yuqueDocId', 'yuque_doc_id')
    const yuqueSpace = pick(input, 'yuqueSpace', 'yuque_space')
    const yuqueUrl = pick(input, 'yuqueUrl', 'yuque_url')
    const localPath = pick(input, 'localPath', 'local_path')
    return db.transaction(() => {
      db.run(
        `INSERT INTO articles (id, idea_id, title, slug, yuque_doc_id, yuque_space, yuque_url, local_path, canonical_url, status, current_version_id, source_hash, last_synced_at, yuque_updated_at, channel_overrides, external_links_json, revision, created_at, updated_at)
         VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
        id, ideaRow?.id ?? null, title, slug, strOrNull(yuqueDocId), strOrNull(yuqueSpace), strOrNull(yuqueUrl), strOrNull(localPath), canonicalUrl, initialStatus, null, null, null, null, JSON.stringify(channelOverrides), JSON.stringify(normalizedLinks), 1, at, at,
      )
      linkService.replaceForEntity('article', id, normalizedLinks, { actor: opts.actor, silent: true })
      emitEvent(events, { action: 'article.created', entityType: 'article', entityId: id, actor: actorFor(opts.actor), payload: { articleId: id, ideaId: ideaRow?.id ?? null, title, status: initialStatus } })
      return dtoFor(loadRow(id))
    })
  }

  function get(id) {
    return dtoFor(loadRow(id))
  }

  function list(filters = {}) {
    const where = ['deleted_at IS NULL']
    const params = []
    if (filters.status !== undefined) {
      where.push('status = ?')
      params.push(filters.status)
    }
    if (filters.ideaId !== undefined) {
      where.push('idea_id = ?')
      params.push(filters.ideaId)
    }
    const limit = Number.isInteger(filters.limit) ? Math.max(0, filters.limit) : -1
    const offset = Number.isInteger(filters.offset) ? Math.max(0, filters.offset) : 0
    return db.query(`SELECT * FROM articles WHERE ${where.join(' AND ')} ORDER BY created_at DESC, rowid DESC LIMIT ? OFFSET ?`, ...params, limit, offset).map(dtoFor)
  }

  function update(id, patch = {}, opts = {}) {
    if (!patch || typeof patch !== 'object') throw createError('bad_request', '文章补丁必须是对象')
    const row = loadRow(id)
    if (Object.hasOwn(patch, 'status') && patch.status !== undefined) {
      throw createError('bad_request', '文章状态请使用状态迁移接口更新', { field: 'status' })
    }
    const ifRevision = patch.ifRevision ?? patch.if_revision
    if (ifRevision !== undefined && ifRevision !== null && Number(ifRevision) !== Number(row.revision)) {
      throw createError('conflict', '文章已被他人修改，请刷新后重试', { current: dtoFor(row), currentRevision: row.revision, ifRevision })
    }
    const fields = []
    const params = []
    const set = (column, value) => { fields.push(`${column} = ?`); params.push(value) }
    if (patch.title !== undefined) {
      const title = typeof patch.title === 'string' ? patch.title.trim() : ''
      if (!title) throw createError('bad_request', '文章标题不能为空', { field: 'title' })
      set('title', title)
    }
    if (patch.slug !== undefined) {
      const slug = typeof patch.slug === 'string' ? patch.slug.trim() : ''
      if (!slug) throw createError('bad_request', 'slug 不能为空', { field: 'slug' })
      set('slug', slug)
    }
    if (Object.hasOwn(patch, 'yuqueDocId') || Object.hasOwn(patch, 'yuque_doc_id')) set('yuque_doc_id', strOrNull(pick(patch, 'yuqueDocId', 'yuque_doc_id')))
    if (Object.hasOwn(patch, 'yuqueSpace') || Object.hasOwn(patch, 'yuque_space')) set('yuque_space', strOrNull(pick(patch, 'yuqueSpace', 'yuque_space')))
    if (Object.hasOwn(patch, 'yuqueUrl') || Object.hasOwn(patch, 'yuque_url')) set('yuque_url', strOrNull(pick(patch, 'yuqueUrl', 'yuque_url')))
    if (Object.hasOwn(patch, 'localPath') || Object.hasOwn(patch, 'local_path')) set('local_path', strOrNull(pick(patch, 'localPath', 'local_path')))
    if (Object.hasOwn(patch, 'canonicalUrl') || Object.hasOwn(patch, 'canonical_url')) set('canonical_url', strOrNull(pick(patch, 'canonicalUrl', 'canonical_url')))
    let overrides
    if (Object.hasOwn(patch, 'channelOverrides') || Object.hasOwn(patch, 'channelTitleOverrides') || Object.hasOwn(patch, 'channel_overrides')) {
      overrides = validateChannelOverrides(patch.channelOverrides ?? patch.channelTitleOverrides ?? patch.channel_overrides)
      set('channel_overrides', JSON.stringify(overrides))
    }
    let links
    if (Object.hasOwn(patch, 'externalLinks') || Object.hasOwn(patch, 'external_links')) {
      links = linkService.normalize(pick(patch, 'externalLinks', 'external_links') ?? [])
      set('external_links_json', JSON.stringify(links))
    }
    const at = now()
    const nextRevision = Number(row.revision) + 1
    set('revision', nextRevision)
    set('updated_at', at)
    return db.transaction(() => {
      db.run(`UPDATE articles SET ${fields.join(', ')} WHERE id = ?`, ...params, id)
      if (links !== undefined) linkService.replaceForEntity('article', id, links, { actor: opts.actor, silent: true })
      const nextRow = loadRow(id)
      emitEvent(events, { action: 'article.updated', entityType: 'article', entityId: id, actor: actorFor(opts.actor), payload: { articleId: id, fields: Object.keys(patch).filter((key) => !['ifRevision', 'if_revision'].includes(key)), revision: nextRevision } })
      return dtoFor(nextRow)
    })
  }

  function normalizeFindings(result) {
    if (result === undefined || result === null) return []
    if (Array.isArray(result)) return result
    if (Array.isArray(result.findings)) return result.findings
    if (Array.isArray(result.blockers)) return result.blockers
    return []
  }

  function evaluateReview({ article, currentVersion }) {
    let result
    if (reviewProvider) {
      if (typeof reviewProvider === 'function') result = reviewProvider({ article, currentVersion })
      else if (typeof reviewProvider.getLatestReview === 'function') result = reviewProvider.getLatestReview({ article, currentVersion })
      else if (typeof reviewProvider.review === 'function') result = reviewProvider.review({ article, currentVersion })
      else result = reviewProvider
    } else {
      // Default-gate completeness (contract §2.3): a preflight.completed event is only usable as
      // ready evidence when it contains a site-vitepress result; partial preflights (channel subsets
      // or empty) are skipped and cannot clear an existing site blocker or establish ready.
      const eventRows = db.query(
        "SELECT * FROM events WHERE entity_type = 'article' AND entity_id = ? AND action IN ('review.completed','preflight.completed') ORDER BY created_at DESC, rowid DESC",
        article.id,
      )
      let eventRow = null
      for (const candidate of eventRows) {
        if (candidate.action === 'preflight.completed') {
          const candidatePayload = parseJson(candidate.payload_json, {}) ?? {}
          const candidateResults = Array.isArray(candidatePayload.results) ? candidatePayload.results : []
          const hasSiteResult = candidateResults.some((item) => item && item.channelId === 'site-vitepress')
          if (!hasSiteResult) continue
        }
        eventRow = candidate
        break
      }
      if (!eventRow) {
        result = { findings: [{ id: 'review.missing', severity: 'block', blocks: ['site', 'export', 'manual'], message: '尚无审校或预检记录' }] }
      } else {
        const payload = parseJson(eventRow.payload_json, {}) ?? {}
        // P2 (contract §2.3): the latest review/preflight event must belong to the CURRENT version.
        // T5 routes must write both versionId and contentHash on review.completed/preflight.completed.
        // Missing version identity is treated as no review; any stale/contradictory identity blocks.
        const currentId = currentVersion?.id ?? currentVersion?.versionId ?? null
        const currentHash = currentVersion?.contentHash ?? currentVersion?.content_hash ?? null
        const payloadVersionId = payload.versionId ?? payload.version_id
        const payloadContentHash = payload.contentHash ?? payload.content_hash
        const hasVersionId = typeof payloadVersionId === 'string' && payloadVersionId.length > 0
        const hasContentHash = typeof payloadContentHash === 'string' && payloadContentHash.length > 0
        const idMatches = hasVersionId && currentId !== null && payloadVersionId === currentId
        const hashMatches = hasContentHash && currentHash !== null && payloadContentHash === currentHash
        const idMismatch = hasVersionId && !idMatches
        const hashMismatch = hasContentHash && !hashMatches
        if (!hasVersionId && !hasContentHash) {
          result = { findings: [{ id: 'review.missing', severity: 'block', blocks: ['site', 'export', 'manual'], message: '最近审校/预检缺少版本标识，视为无审校' }] }
        } else if (idMismatch || hashMismatch || (!idMatches && !hashMatches)) {
          result = { findings: [{ id: 'review.stale_version', severity: 'block', blocks: ['site', 'export', 'manual'], message: '最近审校/预检属于旧版本，当前版本尚未审校' }] }
        } else if (eventRow.action === 'review.completed') {
          if (payload.conclusion === 'pass') result = { findings: [] }
          else result = { findings: [{ id: 'review.changes_requested', severity: 'block', blocks: ['site', 'export', 'manual'], message: '最近一次审校未通过' }] }
        } else {
          const results = Array.isArray(payload.results) ? payload.results : []
          const siteResult = results.find((item) => item && item.channelId === 'site-vitepress') ?? null
          const checks = Array.isArray(siteResult?.checks)
            ? siteResult.checks
            : (Array.isArray(payload.checks) ? payload.checks : [])
          const findings = checks.filter((check) => check?.severity === 'block' && (!Array.isArray(check.blocks) || check.blocks.includes('site'))).map((check) => ({
            id: check.id ?? 'preflight.block',
            severity: 'block',
            blocks: check.blocks ?? ['site'],
            message: check.message ?? '预检阻断',
          }))
          if (siteResult && siteResult.gateStatus && siteResult.gateStatus.site === false && findings.length === 0) {
            findings.push({ id: 'site.gate.blocked', severity: 'block', blocks: ['site'], message: '默认站点 gate 预检未通过' })
          }
          if (Array.isArray(payload.blockers) && payload.blockers.length > 0) {
            findings.push(...payload.blockers.map((id) => ({ id: String(id), severity: 'block', blocks: ['site'], message: `预检阻断：${id}` })))
          }
          result = { findings, preflight: payload }
        }
      }
    }
    const findings = normalizeFindings(result)
    const extraBlockers = Array.isArray(result?.blockers) && !Array.isArray(result.findings)
      ? result.blockers.filter((item) => typeof item === 'string').map((id) => ({ id, severity: 'block', blocks: ['site'], message: id }))
      : []
    const allFindings = [...findings, ...extraBlockers]
    const blockers = allFindings.filter((finding) => finding?.severity === 'block')
    const explicitEmptyFailure = result && result.ok === false && allFindings.length === 0
    const blockedFindings = explicitEmptyFailure
      ? [{ id: 'review.blocked', severity: 'block', blocks: ['site', 'export', 'manual'], message: '审校未通过' }]
      : blockers
    return { ok: blockedFindings.length === 0, findings: allFindings, blockers: blockedFindings }
  }

  function updateStatus(id, { to, reason } = {}, opts = {}) {
    const row = loadRow(id)
    assertArticleTransition(row.status, to)
    const current = currentVersionRow(row)
    if (to === 'ready') {
      if (!current) {
        throw createError('review_blocked', '进入 ready 前必须有当前版本', {
          findings: [{ id: 'version.missing', severity: 'block', blocks: ['site', 'export', 'manual'], message: '缺少当前版本，无法进入 ready' }],
        })
      }
      const review = evaluateReview({ article: dtoFor(row), currentVersion: versionToDto(current) })
      if (!review.ok) {
        throw createError('review_blocked', '最近一次审校存在阻断项，无法进入 ready', { findings: review.findings, blockers: review.blockers })
      }
    }
    const at = now()
    const nextRevision = Number(row.revision) + 1
    return db.transaction(() => {
      db.run('UPDATE articles SET status = ?, revision = ?, updated_at = ? WHERE id = ?', to, nextRevision, at, id)
      emitEvent(events, { action: 'article.status_changed', entityType: 'article', entityId: id, actor: actorFor(opts.actor), payload: { from: row.status, to, reason: reason ?? null, revision: nextRevision } })
      return dtoFor(loadRow(id))
    })
  }

  return { create, get, list, update, updateStatus }
}
