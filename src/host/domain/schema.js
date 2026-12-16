// Phase 1 schema/table constants shared by the database and snapshot layers.
export const APP_VERSION = '0.1.0'
export const SNAPSHOT_FORMAT = 'pcw-snapshot/v1'
export const SNAPSHOT_SCHEMA_VERSION = 1

export const PHASE1_TABLES = [
  'ideas',
  'articles',
  'article_versions',
  'channels',
  'publications',
  'confirm_tokens',
  'tasks',
  'comments',
  'events',
  'artifacts',
  'entity_links',
  'settings',
  'jobs',
  'meta',
]

// Order matches contract §2.5; jobs is intentionally excluded from snapshots.
export const SNAPSHOT_TABLES = [
  'ideas',
  'articles',
  'article_versions',
  'channels',
  'publications',
  'confirm_tokens',
  'tasks',
  'comments',
  'events',
  'artifacts',
  'entity_links',
  'settings',
  'meta',
]

export const SNAPSHOT_EXCLUDED_TABLES = ['jobs']

export const DEFAULT_CHANNELS = [
  {
    id: 'site-vitepress',
    adapter_id: 'site-vitepress',
    name: '站点（VitePress）',
    enabled: 1,
    config: {},
    capabilities: {
      adapterId: 'site-vitepress',
      tier: 'auto',
      canDraft: false,
      canPublish: true,
      canUpdate: true,
      irreversibleActions: ['deploy'],
      draftPushImplemented: false,
      secretKeys: [],
      verifiedAt: null,
    },
  },
  {
    id: 'wechat',
    adapter_id: 'wechat',
    name: '微信公众号',
    enabled: 1,
    config: {},
    capabilities: {
      adapterId: 'wechat',
      tier: 'export',
      preset: 'wechat',
      canDraft: false,
      canPublish: false,
      canUpdate: false,
      draftPushImplemented: false,
      secretKeys: [],
      verifiedAt: null,
      note: '仅导出（草稿推送后置）',
    },
  },
  {
    id: 'jianshu',
    adapter_id: 'manual-export',
    name: '简书',
    enabled: 1,
    config: { preset: 'jianshu' },
    capabilities: {
      adapterId: 'manual-export',
      tier: 'export',
      preset: 'jianshu',
      canDraft: false,
      canPublish: false,
      canUpdate: false,
      draftPushImplemented: false,
      secretKeys: [],
      verifiedAt: null,
    },
  },
  {
    id: 'generic',
    adapter_id: 'manual-export',
    name: '通用手工导出',
    enabled: 1,
    config: { preset: 'generic' },
    capabilities: {
      adapterId: 'manual-export',
      tier: 'export',
      preset: 'generic',
      canDraft: false,
      canPublish: false,
      canUpdate: false,
      draftPushImplemented: false,
      secretKeys: [],
      verifiedAt: null,
    },
  },
]
