import { createSiteVitepressAdapter } from './site-vitepress/adapter.js'
import { createWechatAdapter } from './wechat/adapter.js'
import { createManualExportAdapter } from './manual-export/adapter.js'

export function createDefaultAdapters(deps = {}) {
  return {
    'site-vitepress': createSiteVitepressAdapter(deps),
    wechat: createWechatAdapter(deps),
    'manual-export': createManualExportAdapter(deps),
  }
}
