function parseJson(value, fallback) {
  if (value === null || value === undefined) return fallback
  if (typeof value === 'object') return value
  try { return JSON.parse(value) } catch { return fallback }
}

export function versionToDto(row) {
  if (!row) return null
  const imageManifest = parseJson(row.image_manifest_json, [])
  const gateMeta = parseJson(row.gate_meta_json, {})
  return {
    id: row.id,
    articleId: row.article_id,
    article_id: row.article_id,
    versionNo: row.version_no,
    version_no: row.version_no,
    contentHash: row.content_hash,
    content_hash: row.content_hash,
    source: row.source,
    yuqueUpdatedAt: row.yuque_updated_at,
    yuque_updated_at: row.yuque_updated_at,
    wordCount: row.word_count,
    word_count: row.word_count,
    imageManifest,
    imageManifestJson: row.image_manifest_json,
    image_manifest_json: row.image_manifest_json,
    canonicalJson: row.canonical_json,
    canonical_json: row.canonical_json,
    gateMeta,
    gateMetaJson: row.gate_meta_json,
    gate_meta_json: row.gate_meta_json,
    fetchedAt: row.fetched_at,
    fetched_at: row.fetched_at,
    summary: row.summary,
    createdReason: row.created_reason,
    created_reason: row.created_reason,
  }
}

export function articleToDto(row, { currentVersion = null, publications = [], externalLinks = [], sourceUpdated } = {}) {
  if (!row) return null
  const channelOverrides = parseJson(row.channel_overrides, {})
  const links = externalLinks ?? parseJson(row.external_links_json, [])
  const currentVersionDto = currentVersion && currentVersion.contentHash !== undefined ? currentVersion : versionToDto(currentVersion)
  const derivedSourceUpdated = sourceUpdated ?? Boolean(row.source_hash && currentVersionDto && row.source_hash !== currentVersionDto.contentHash)
  return {
    id: row.id,
    ideaId: row.idea_id,
    idea_id: row.idea_id,
    title: row.title,
    slug: row.slug,
    yuqueDocId: row.yuque_doc_id,
    yuque_doc_id: row.yuque_doc_id,
    yuqueSpace: row.yuque_space,
    yuque_space: row.yuque_space,
    yuqueUrl: row.yuque_url,
    yuque_url: row.yuque_url,
    localPath: row.local_path,
    local_path: row.local_path,
    canonicalUrl: row.canonical_url,
    canonical_url: row.canonical_url,
    status: row.status,
    currentVersionId: row.current_version_id,
    current_version_id: row.current_version_id,
    currentVersion: currentVersionDto,
    sourceHash: row.source_hash,
    source_hash: row.source_hash,
    lastSyncedAt: row.last_synced_at,
    last_synced_at: row.last_synced_at,
    yuqueUpdatedAt: row.yuque_updated_at,
    yuque_updated_at: row.yuque_updated_at,
    channelOverrides,
    externalLinks: links,
    revision: row.revision,
    sourceUpdated: derivedSourceUpdated,
    publications,
    createdAt: row.created_at,
    created_at: row.created_at,
    updatedAt: row.updated_at,
    updated_at: row.updated_at,
    deletedAt: row.deleted_at,
    deleted_at: row.deleted_at,
  }
}

export function ideaToDto(row, { externalLinks = [] } = {}) {
  if (!row) return null
  const links = externalLinks ?? parseJson(row.external_links_json, [])
  return {
    id: row.id,
    title: row.title,
    column: row.column,
    angle: row.angle,
    sourceRefs: row.source_refs,
    source_refs: row.source_refs,
    visualNote: row.visual_note,
    visual_note: row.visual_note,
    status: row.status,
    sourceRow: row.source_row,
    source_row: row.source_row,
    externalLinks: links,
    external_links: links,
    createdAt: row.created_at,
    created_at: row.created_at,
    updatedAt: row.updated_at,
    updated_at: row.updated_at,
    deletedAt: row.deleted_at,
    deleted_at: row.deleted_at,
  }
}

export function linkToDto(row) {
  if (!row) return null
  return {
    id: row.id,
    entityType: row.entity_type,
    entity_type: row.entity_type,
    entityId: row.entity_id,
    entity_id: row.entity_id,
    kind: row.kind,
    label: row.label,
    url: row.url,
    createdAt: row.created_at,
    created_at: row.created_at,
  }
}

export function taskToDto(row, { externalLinks = [] } = {}) {
  if (!row) return null
  const links = externalLinks ?? parseJson(row.external_links_json, [])
  return {
    id: row.id,
    type: row.type,
    articleId: row.article_id,
    article_id: row.article_id,
    ideaId: row.idea_id,
    idea_id: row.idea_id,
    channelIds: parseJson(row.channel_ids_json, []),
    channel_ids_json: row.channel_ids_json,
    relatedVersionId: row.related_version_id,
    related_version_id: row.related_version_id,
    fromVersionId: row.from_version_id,
    from_version_id: row.from_version_id,
    idempotencyKey: row.idempotency_key,
    idempotency_key: row.idempotency_key,
    title: row.title,
    status: row.status,
    owner: row.owner,
    checklist: parseJson(row.checklist_json, []),
    checklist_json: row.checklist_json,
    blockedReason: row.blocked_reason,
    blocked_reason: row.blocked_reason,
    externalLinks: links,
    dueAt: row.due_at,
    due_at: row.due_at,
    revision: row.revision,
    createdAt: row.created_at,
    created_at: row.created_at,
    updatedAt: row.updated_at,
    updated_at: row.updated_at,
    closedAt: row.closed_at,
    closed_at: row.closed_at,
  }
}

export function publicationToDto(row) {
  if (!row) return null
  return {
    id: row.id,
    articleId: row.article_id,
    article_id: row.article_id,
    versionId: row.version_id,
    version_id: row.version_id,
    channelId: row.channel_id,
    channel_id: row.channel_id,
    status: row.status,
    idempotencyKey: row.idempotency_key,
    idempotency_key: row.idempotency_key,
    attemptNo: row.attempt_no,
    attempt_no: row.attempt_no,
    gateAConfirmBy: row.gate_a_confirm_by,
    gateAConfirmedAt: row.gate_a_confirmed_at,
    gateBConfirmBy: row.gate_b_confirm_by,
    gateBConfirmedAt: row.gate_b_confirmed_at,
    gateAResult: parseJson(row.gate_a_result_json, null),
    gateBRequestedAt: row.gate_b_requested_at,
    targetUrl: row.target_url,
    externalId: row.external_id,
    deploySha: row.deploy_sha,
    verifyHttpStatus: row.verify_http_status,
    verifyAt: row.verify_at,
    confirmBy: row.confirm_by,
    confirmedAt: row.confirmed_at,
    manualPublishedBy: row.manual_published_by,
    publishedAt: row.published_at,
    error: row.error,
    outcomeUnknown: Boolean(row.outcome_unknown),
    staleAt: row.stale_at,
    staleToVersionId: row.stale_to_version_id,
    meta: parseJson(row.meta_json, {}),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  }
}

export function commentToDto(row) {
  if (!row) return null
  return {
    id: row.id,
    entityType: row.entity_type,
    entityId: row.entity_id,
    authorType: row.author_type,
    authorId: row.author_id,
    body: row.body,
    createdAt: row.created_at,
  }
}

export function eventToDto(row) {
  if (!row) return null
  return {
    id: row.id,
    entityType: row.entity_type,
    entityId: row.entity_id,
    action: row.action,
    actor: parseJson(row.actor_json, null),
    payload: parseJson(row.payload_json, null),
    createdAt: row.created_at,
  }
}

export function artifactToDto(row) {
  if (!row) return null
  return {
    id: row.id,
    articleId: row.article_id,
    versionId: row.version_id,
    channelId: row.channel_id,
    kind: row.kind,
    title: row.title,
    path: row.path,
    url: row.url,
    contentHash: row.content_hash,
    meta: parseJson(row.meta_json, {}),
    createdAt: row.created_at,
  }
}

export function jobToDto(row) {
  if (!row) return null
  return {
    id: row.id,
    type: row.type,
    payload: parseJson(row.payload_json, {}),
    status: row.status,
    progress: row.progress,
    logPath: row.log_path,
    log_path: row.log_path,
    result: parseJson(row.result_json, null),
    resultJson: row.result_json,
    result_json: row.result_json,
    error: row.error,
    publicationId: row.publication_id,
    publication_id: row.publication_id,
    articleId: row.article_id,
    article_id: row.article_id,
    idempotencyKey: row.idempotency_key,
    idempotency_key: row.idempotency_key,
    createdAt: row.created_at,
    created_at: row.created_at,
    startedAt: row.started_at,
    started_at: row.started_at,
    finishedAt: row.finished_at,
    finished_at: row.finished_at,
  }
}
