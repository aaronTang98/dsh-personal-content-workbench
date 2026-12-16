-- Phase 1 initial schema (personal content workbench)
CREATE TABLE meta (
  schema_version INTEGER NOT NULL DEFAULT 0,
  revision INTEGER NOT NULL DEFAULT 0,
  last_snapshot_revision INTEGER NOT NULL DEFAULT 0,
  install_id TEXT NOT NULL DEFAULT '',
  updated_at INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE ideas (
  id TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  "column" TEXT,
  angle TEXT,
  source_refs TEXT,
  visual_note TEXT,
  status TEXT NOT NULL,
  source_row TEXT,
  external_links_json TEXT DEFAULT '[]',
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  deleted_at INTEGER
);
CREATE INDEX idx_ideas_title ON ideas(title);

CREATE TABLE articles (
  id TEXT PRIMARY KEY,
  idea_id TEXT,
  title TEXT NOT NULL,
  slug TEXT,
  yuque_doc_id TEXT,
  yuque_space TEXT,
  yuque_url TEXT,
  local_path TEXT,
  canonical_url TEXT,
  status TEXT NOT NULL,
  current_version_id TEXT,
  source_hash TEXT,
  last_synced_at INTEGER,
  yuque_updated_at TEXT,
  channel_overrides TEXT DEFAULT '{}',
  external_links_json TEXT DEFAULT '[]',
  revision INTEGER DEFAULT 1,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  deleted_at INTEGER
);
CREATE INDEX idx_articles_yuque_doc_id ON articles(yuque_doc_id);
CREATE INDEX idx_articles_slug ON articles(slug);

CREATE TABLE article_versions (
  id TEXT PRIMARY KEY,
  article_id TEXT NOT NULL,
  version_no INTEGER NOT NULL,
  content_hash TEXT NOT NULL,
  source TEXT NOT NULL,
  yuque_updated_at TEXT,
  word_count INTEGER,
  image_manifest_json TEXT,
  canonical_json TEXT NOT NULL,
  gate_meta_json TEXT,
  fetched_at INTEGER NOT NULL,
  summary TEXT,
  created_reason TEXT NOT NULL,
  UNIQUE(article_id, version_no)
);
CREATE INDEX idx_article_versions_article_hash ON article_versions(article_id, content_hash);

CREATE TABLE channels (
  id TEXT PRIMARY KEY,
  adapter_id TEXT NOT NULL,
  name TEXT NOT NULL,
  enabled INTEGER NOT NULL DEFAULT 1,
  config_json TEXT DEFAULT '{}',
  capabilities_json TEXT DEFAULT '{}',
  capabilities_verified_at INTEGER,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);

CREATE TABLE publications (
  id TEXT PRIMARY KEY,
  article_id TEXT NOT NULL,
  version_id TEXT NOT NULL,
  channel_id TEXT NOT NULL,
  status TEXT NOT NULL,
  idempotency_key TEXT,
  attempt_no INTEGER DEFAULT 1,
  gate_a_confirm_by TEXT,
  gate_a_confirmed_at INTEGER,
  gate_b_confirm_by TEXT,
  gate_b_confirmed_at INTEGER,
  gate_a_result_json TEXT,
  gate_b_requested_at INTEGER,
  target_url TEXT,
  external_id TEXT,
  deploy_sha TEXT,
  verify_http_status INTEGER,
  verify_at INTEGER,
  confirm_by TEXT,
  confirmed_at INTEGER,
  manual_published_by TEXT,
  published_at INTEGER,
  error TEXT,
  outcome_unknown INTEGER DEFAULT 0,
  stale_at INTEGER,
  stale_to_version_id TEXT,
  meta_json TEXT DEFAULT '{}',
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE UNIQUE INDEX uq_publications_active_idempotency ON publications(idempotency_key)
  WHERE status IN ('pending','queued','published','draft_pushed','manual_done','stale');
CREATE INDEX idx_publications_article_channel_status ON publications(article_id, channel_id, status);

CREATE TABLE confirm_tokens (
  id TEXT PRIMARY KEY,
  publication_id TEXT NOT NULL,
  gate TEXT NOT NULL,
  token_hash TEXT NOT NULL UNIQUE,
  action_digest TEXT NOT NULL,
  expires_at INTEGER NOT NULL,
  used_at INTEGER,
  invalidated_at INTEGER,
  created_at INTEGER NOT NULL,
  actor TEXT
);

CREATE TABLE tasks (
  id TEXT PRIMARY KEY,
  type TEXT NOT NULL,
  article_id TEXT,
  idea_id TEXT,
  channel_ids_json TEXT DEFAULT '[]',
  related_version_id TEXT,
  from_version_id TEXT,
  idempotency_key TEXT UNIQUE,
  title TEXT,
  status TEXT NOT NULL,
  owner TEXT,
  checklist_json TEXT DEFAULT '[]',
  blocked_reason TEXT,
  external_links_json TEXT DEFAULT '[]',
  due_at INTEGER,
  revision INTEGER DEFAULT 1,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  closed_at INTEGER
);

CREATE TABLE comments (
  id TEXT PRIMARY KEY,
  entity_type TEXT NOT NULL,
  entity_id TEXT NOT NULL,
  author_type TEXT NOT NULL,
  author_id TEXT NOT NULL,
  body TEXT NOT NULL,
  created_at INTEGER NOT NULL
);

CREATE TABLE events (
  id TEXT PRIMARY KEY,
  entity_type TEXT NOT NULL,
  entity_id TEXT NOT NULL,
  action TEXT NOT NULL,
  actor_json TEXT NOT NULL,
  payload_json TEXT NOT NULL,
  created_at INTEGER NOT NULL
);
CREATE INDEX idx_events_entity_created ON events(entity_type, entity_id, created_at);

CREATE TABLE artifacts (
  id TEXT PRIMARY KEY,
  article_id TEXT,
  version_id TEXT,
  channel_id TEXT,
  kind TEXT NOT NULL,
  title TEXT,
  path TEXT NOT NULL,
  url TEXT,
  content_hash TEXT,
  meta_json TEXT DEFAULT '{}',
  created_at INTEGER NOT NULL
);

CREATE TABLE entity_links (
  id TEXT PRIMARY KEY,
  entity_type TEXT NOT NULL,
  entity_id TEXT NOT NULL,
  kind TEXT NOT NULL,
  label TEXT NOT NULL,
  url TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  UNIQUE(entity_type, entity_id, url)
);

CREATE TABLE settings (
  key TEXT PRIMARY KEY,
  value_json TEXT NOT NULL,
  updated_at INTEGER NOT NULL
);

CREATE TABLE jobs (
  id TEXT PRIMARY KEY,
  type TEXT NOT NULL,
  payload_json TEXT NOT NULL,
  status TEXT NOT NULL,
  progress REAL DEFAULT 0,
  log_path TEXT,
  result_json TEXT,
  error TEXT,
  publication_id TEXT,
  article_id TEXT,
  idempotency_key TEXT,
  created_at INTEGER NOT NULL,
  started_at INTEGER,
  finished_at INTEGER
);
