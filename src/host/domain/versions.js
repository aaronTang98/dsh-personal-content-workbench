import { createError, normalizeError, STATUS_BY_CODE } from '../shared/errors.js'
import { emitEvent, resolveEventActor } from '../shared/events.js'
import { buildCanonical, computeContentHash, countWords, extractImageUrls, normalizeMeta, parseGateMeta, serializeCanonical } from './hash.js'
import { articleToDto, publicationToDto, taskToDto, versionToDto } from './dto.js'
import { createLinksService } from './links.js'

const REFRESH_PASSTHROUGH_CODES = new Set(['external_auth', 'external_http', 'external_timeout', 'not_found', 'unsupported_document', 'bad_request'])

function toRefreshError(error) {
  if (error && typeof error.code === 'string' && REFRESH_PASSTHROUGH_CODES.has(error.code)) {
    if (error.status && error.message && error.code) return error
    return createError(error.code, error.message ?? error.code)
  }
  if (error && typeof error.code === 'string' && STATUS_BY_CODE[error.code]) {
    return normalizeError(error)
  }
  return createError('external_http', `语雀拉取失败：${String(error?.message ?? error ?? 'unknown error')}`)
}

function normalizeDateValue(value) {
  if (value === null || value === undefined) return null
  if (value instanceof Date) return value.toISOString()
  return String(value)
}

function checklistTextFor(channelId) {
  if (channelId === 'site-vitepress') return '重新构建并按确认门部署'
  if (channelId === 'wechat') return '重新生成导出/复制，人工更新'
  return '重新导出并回填'
}

function channelLabelFor(channelId) {
  if (channelId === 'site-vitepress') return '站点（VitePress）'
  if (channelId === 'wechat') return '微信公众号'
  if (channelId === 'jianshu') return '简书'
  return channelId
}

export function createVersionsService({ db, events = null, clock, ids, resolveActor, links } = {}) {
  const now = () => (clock?.now ? clock.now() : Date.now())
  const nextId = (prefix = 'version') => (ids?.next ? ids.next(prefix) : `${prefix}_${Math.random().toString(36).slice(2, 10)}`)
  const actorFor = (actor) => resolveEventActor(actor, resolveActor)
  const linkService = links ?? createLinksService({ db, events, clock, ids, resolveActor })

  function loadArticleRow(id) {
    const row = db.get('SELECT * FROM articles WHERE id = ? AND deleted_at IS NULL', id)
    if (!row) throw createError('not_found', `文章不存在：${String(id)}`, { articleId: id })
    return row
  }

  function loadVersionRow(id) {
    const row = db.get('SELECT * FROM article_versions WHERE id = ?', id)
    if (!row) throw createError('not_found', `版本不存在：${String(id)}`, { versionId: id })
    return row
  }

  function nextVersionNo(articleId) {
    const row = db.get('SELECT COALESCE(MAX(version_no), 0) + 1 AS next FROM article_versions WHERE article_id = ?', articleId)
    return Number(row.next)
  }

  function insertVersionRow(articleRow, { title, body, meta, source, yuqueUpdatedAt, summary, createdReason, wordCount, imageManifest, videoManifest }) {
    if (typeof body !== 'string' || body.trim().length === 0) {
      throw createError('unsupported_document', '语雀文档正文为空或不受支持（Lake/画板/表格不支持）')
    }
    const resolvedTitle = title !== undefined && title !== null && String(title).length > 0 ? String(title) : articleRow.title
    const normalizedMeta = meta !== undefined && meta !== null ? normalizeMeta(meta) : parseGateMeta(body)
    const canonical = buildCanonical({ title: resolvedTitle, body, meta: normalizedMeta })
    const canonicalJson = serializeCanonical(canonical)
    const contentHash = computeContentHash({ title: resolvedTitle, body, meta: normalizedMeta })
    const normalizedBody = canonical.body
    const id = nextId('version')
    const versionNo = nextVersionNo(articleRow.id)
    const fetchedAt = now()
    const imageManifestFinal = imageManifest !== undefined ? imageManifest : extractImageUrls(body)
    const wordCountFinal = Number.isFinite(wordCount) ? wordCount : countWords(normalizedBody)
    db.run(
      `INSERT INTO article_versions (id, article_id, version_no, content_hash, source, yuque_updated_at, word_count, image_manifest_json, canonical_json, gate_meta_json, fetched_at, summary, created_reason)
       VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)`,
      id, articleRow.id, versionNo, contentHash, source, yuqueUpdatedAt ?? null, wordCountFinal, JSON.stringify(imageManifestFinal), canonicalJson, JSON.stringify(normalizedMeta), fetchedAt, summary ?? null, createdReason,
    )
    return {
      row: db.get('SELECT * FROM article_versions WHERE id = ?', id),
      canonicalJson,
      contentHash,
      versionNo,
      meta: normalizedMeta,
      wordCount: wordCountFinal,
      imageManifest: imageManifestFinal,
      fetchedAt,
    }
  }

  function createVersion(input = {}, opts = {}) {
    if (!input || typeof input !== 'object') throw createError('bad_request', '版本参数必须是对象')
    const articleId = input.articleId ?? input.article_id
    if (!articleId) throw createError('bad_request', 'articleId 必填', { field: 'articleId' })
    const articleRow = loadArticleRow(articleId)
    if (typeof input.body !== 'string' || input.body.trim().length === 0) {
      throw createError('unsupported_document', '版本正文为空或不受支持')
    }
    const source = input.source ?? 'local'
    if (!['yuque', 'local'].includes(source)) throw createError('bad_request', `版本 source 非法：${String(source)}`, { field: 'source' })
    const title = input.title ?? articleRow.title
    const meta = Object.hasOwn(input, 'meta') ? input.meta : parseGateMeta(input.body)
    const createdReason = input.createdReason ?? input.created_reason ?? 'manual'
    return db.transaction(() => {
      const created = insertVersionRow(articleRow, {
        title,
        body: input.body,
        meta,
        source,
        yuqueUpdatedAt: normalizeDateValue(input.yuqueUpdatedAt ?? input.yuque_updated_at),
        summary: input.summary ?? null,
        createdReason,
        wordCount: Number.isFinite(input.wordCount ?? input.word_count) ? Number(input.wordCount ?? input.word_count) : undefined,
      })
      const at = now()
      db.run('UPDATE articles SET current_version_id = ?, source_hash = ?, updated_at = ?, revision = revision + 1 WHERE id = ?', created.row.id, created.contentHash, at, articleId)
      emitEvent(events, { action: 'version.created', entityType: 'version', entityId: created.row.id, actor: actorFor(opts.actor), payload: { articleId, versionId: created.row.id, versionNo: created.versionNo, contentHash: created.contentHash, source } })
      return versionToDto(created.row)
    })
  }

  function get(id) {
    return versionToDto(loadVersionRow(id))
  }

  function list(articleId) {
    return db.query('SELECT * FROM article_versions WHERE article_id = ? ORDER BY version_no ASC, rowid ASC', articleId).map(versionToDto)
  }

  function getCurrent(articleId) {
    const article = db.get('SELECT current_version_id FROM articles WHERE id = ?', articleId)
    if (!article?.current_version_id) return null
    const row = db.get('SELECT * FROM article_versions WHERE id = ?', article.current_version_id)
    return row ? versionToDto(row) : null
  }

  function articleDtoFor(articleId) {
    const row = loadArticleRow(articleId)
    const currentRow = row.current_version_id ? db.get('SELECT * FROM article_versions WHERE id = ?', row.current_version_id) : null
    return articleToDto(row, {
      currentVersion: currentRow ? versionToDto(currentRow) : null,
      publications: db.query('SELECT * FROM publications WHERE article_id = ? ORDER BY created_at ASC, rowid ASC', articleId).map(publicationToDto),
      externalLinks: linkService.list('article', articleId),
    })
  }

  function ensureReviseTaskInTx({ articleId, newVersionId, oldCurrentVersionId, channelIds, title, actor }) {
    const idempotencyKey = `revise:${articleId}:${newVersionId}`
    const existing = db.get('SELECT * FROM tasks WHERE idempotency_key = ?', idempotencyKey)
    if (existing) return { task: existing, created: false }
    const id = nextId('task')
    const at = now()
    const uniqueChannels = [...new Set(channelIds)]
    const taskTitle = title ?? `修订：${loadArticleRow(articleId).title}`
    const checklist = uniqueChannels.map((channelId) => ({
      id: `revise:${channelId}`,
      channelId,
      label: channelLabelFor(channelId),
      text: checklistTextFor(channelId),
      done: false,
    }))
    try {
      db.run(
        `INSERT INTO tasks (id, type, article_id, idea_id, channel_ids_json, related_version_id, from_version_id, idempotency_key, title, status, owner, checklist_json, blocked_reason, external_links_json, due_at, revision, created_at, updated_at)
         VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
        id, 'revise', articleId, null, JSON.stringify(uniqueChannels), newVersionId, oldCurrentVersionId ?? null, idempotencyKey, taskTitle, 'todo', null, JSON.stringify(checklist), null, '[]', null, 1, at, at,
      )
    } catch (error) {
      const again = db.get('SELECT * FROM tasks WHERE idempotency_key = ?', idempotencyKey)
      if (again) return { task: again, created: false }
      throw error
    }
    const row = db.get('SELECT * FROM tasks WHERE id = ?', id)
    return { task: row, created: true }
  }

  function ensureReviseTaskForVersion(input = {}) {
    const articleId = input.articleId ?? input.article_id
    const newVersionId = input.newVersionId ?? input.new_version_id
    if (!articleId || !newVersionId) throw createError('bad_request', 'articleId 与 newVersionId 必填')
    return db.transaction(() => {
      const { task, created } = ensureReviseTaskInTx({
        articleId,
        newVersionId,
        oldCurrentVersionId: input.oldCurrentVersionId ?? input.old_current_version_id ?? null,
        channelIds: input.channelIds ?? input.channel_ids ?? [],
        title: input.title,
      })
      return { ...taskToDto(task, { externalLinks: linkService.list('task', task.id) }), created }
    })
  }

  async function refresh(articleIdOrOptions, maybeOptions) {
    const options = typeof articleIdOrOptions === 'string'
      ? { ...(maybeOptions ?? {}), articleId: articleIdOrOptions }
      : (articleIdOrOptions ?? {})
    const articleId = options.articleId ?? options.article_id
    if (!articleId) throw createError('bad_request', 'articleId 必填', { field: 'articleId' })
    const articleBefore = loadArticleRow(articleId)
    const actor = actorFor(options.actor)
    let doc
    try {
      if (options.document !== undefined) {
        doc = typeof options.document === 'function' ? await options.document({ article: articleDtoFor(articleId) }) : options.document
      } else if (typeof options.fetchDocument === 'function') {
        doc = await options.fetchDocument({ article: articleDtoFor(articleId) })
      } else {
        throw createError('bad_request', 'refresh 需要提供 document 或 fetchDocument 回调')
      }
      if (!doc || typeof doc !== 'object') throw createError('unsupported_document', '文档内容不受支持')
      if (typeof doc.body !== 'string' || doc.body.trim().length === 0) {
        throw createError('unsupported_document', '语雀文档正文为空或不受支持（Lake/画板/表格不支持）')
      }
    } catch (error) {
      const mapped = toRefreshError(error)
      emitEvent(events, {
        action: 'article.yuque_refresh_failed',
        entityType: 'article',
        entityId: articleId,
        actor,
        payload: { articleId, code: mapped.code, message: mapped.message },
      })
      throw mapped
    }

    const title = doc.title !== undefined && doc.title !== null && String(doc.title).length > 0 ? String(doc.title) : articleBefore.title
    const meta = Object.hasOwn(doc, 'meta') && doc.meta !== undefined ? normalizeMeta(doc.meta) : parseGateMeta(doc.body)
    const canonical = buildCanonical({ title, body: doc.body, meta })
    const contentHash = computeContentHash({ title, body: doc.body, meta })
    const yuqueUpdatedAt = normalizeDateValue(doc.updated_at ?? doc.yuqueUpdatedAt ?? doc.yuque_updated_at ?? null)

    return db.transaction(() => {
      const articleRow = loadArticleRow(articleId)
      const oldCurrentId = articleRow.current_version_id ?? null
      const currentRow = oldCurrentId ? db.get('SELECT * FROM article_versions WHERE id = ?', oldCurrentId) : null
      const at = now()
      const nextRevision = Number(articleRow.revision) + 1

      if (currentRow && currentRow.content_hash === contentHash) {
        db.run(
          'UPDATE articles SET source_hash = ?, last_synced_at = ?, yuque_updated_at = ?, updated_at = ?, revision = ? WHERE id = ?',
          contentHash, at, yuqueUpdatedAt, at, nextRevision, articleId,
        )
        emitEvent(events, {
          action: 'article.yuque_refreshed',
          entityType: 'article',
          entityId: articleId,
          actor,
          payload: { articleId, changed: false, rollback: false, contentHash, versionId: currentRow.id },
        })
        return {
          version: null,
          changed: false,
          rollback: false,
          staleCount: 0,
          stalePublicationIds: [],
          reviseTaskId: null,
          articleStatus: articleRow.status,
          article: articleDtoFor(articleId),
        }
      }

      const matched = db.get(
        'SELECT * FROM article_versions WHERE article_id = ? AND content_hash = ? AND id != ? ORDER BY version_no DESC LIMIT 1',
        articleId, contentHash, oldCurrentId ?? '',
      )
      if (matched) {
        db.run(
          'UPDATE articles SET source_hash = ?, last_synced_at = ?, yuque_updated_at = ?, updated_at = ?, revision = ? WHERE id = ?',
          contentHash, at, yuqueUpdatedAt, at, nextRevision, articleId,
        )
        emitEvent(events, {
          action: 'version.rollback_detected',
          entityType: 'version',
          entityId: matched.id,
          actor,
          payload: { articleId, matched_version_id: matched.id, contentHash },
        })
        return {
          version: null,
          changed: false,
          rollback: true,
          staleCount: 0,
          stalePublicationIds: [],
          reviseTaskId: null,
          articleStatus: articleRow.status,
          matched_version_id: matched.id,
          article: articleDtoFor(articleId),
        }
      }

      const created = insertVersionRow(articleRow, {
        title,
        body: doc.body,
        meta,
        source: doc.source ?? 'yuque',
        yuqueUpdatedAt,
        summary: doc.summary ?? null,
        createdReason: 'refresh',
        wordCount: Number.isFinite(doc.word_count) ? Number(doc.word_count) : undefined,
        imageManifest: Array.isArray(doc.image_manifest) ? doc.image_manifest : undefined,
      })
      const newVersionId = created.row.id

      const staleRows = db.query(
        "SELECT * FROM publications WHERE article_id = ? AND version_id != ? AND status IN ('published','draft_pushed','manual_done') ORDER BY created_at ASC, rowid ASC",
        articleId, newVersionId,
      )
      const stalePublicationIds = []
      const channelIds = []
      for (const pub of staleRows) {
        db.run(
          "UPDATE publications SET status = 'stale', stale_at = ?, stale_to_version_id = ?, updated_at = ? WHERE id = ?",
          at, newVersionId, at, pub.id,
        )
        stalePublicationIds.push(pub.id)
        if (!channelIds.includes(pub.channel_id)) channelIds.push(pub.channel_id)
        emitEvent(events, {
          action: 'publication.stale',
          entityType: 'publication',
          entityId: pub.id,
          actor,
          payload: { publicationId: pub.id, articleId, channelId: pub.channel_id, fromStatus: pub.status, staleToVersionId: newVersionId },
        })
      }

      let reviseTaskId = null
      if (stalePublicationIds.length > 0) {
        const result = ensureReviseTaskInTx({
          articleId,
          newVersionId,
          oldCurrentVersionId: oldCurrentId,
          channelIds,
          title: `修订：${articleRow.title}（v${created.versionNo}）`,
          actor,
        })
        reviseTaskId = result.task.id
        if (result.created) {
          emitEvent(events, {
            action: 'revise.created',
            entityType: 'task',
            entityId: result.task.id,
            actor,
            payload: { taskId: result.task.id, articleId, relatedVersionId: newVersionId, fromVersionId: oldCurrentId, channelIds },
          })
        }
      }

      let nextStatus = articleRow.status
      if (stalePublicationIds.length > 0 && (articleRow.status === 'published' || articleRow.status === 'ready')) nextStatus = 'needs_revision'
      db.run(
        'UPDATE articles SET current_version_id = ?, source_hash = ?, last_synced_at = ?, yuque_updated_at = ?, status = ?, updated_at = ?, revision = ? WHERE id = ?',
        newVersionId, contentHash, at, yuqueUpdatedAt, nextStatus, at, nextRevision, articleId,
      )
      emitEvent(events, {
        action: 'version.created',
        entityType: 'version',
        entityId: newVersionId,
        actor,
        payload: { articleId, versionId: newVersionId, versionNo: created.versionNo, contentHash, source: created.row.source },
      })
      emitEvent(events, {
        action: 'article.yuque_refreshed',
        entityType: 'article',
        entityId: articleId,
        actor,
        payload: { articleId, changed: true, rollback: false, contentHash, versionId: newVersionId, staleCount: stalePublicationIds.length },
      })
      return {
        version: versionToDto(created.row),
        changed: true,
        rollback: false,
        staleCount: stalePublicationIds.length,
        stalePublicationIds,
        reviseTaskId,
        articleStatus: nextStatus,
        article: articleDtoFor(articleId),
      }
    })
  }

  return { createVersion, get, list, getCurrent, refresh, ensureReviseTaskForVersion }
}
