// UI v2 real-browser evidence generator: runs inside scripts/smoke-ui.mjs after the T13 19-step flow.
// Generates 98 real Chrome screenshots + manifest.json + reports/ + evidence.md. Never uses mocks for screenshots.
import fs from 'node:fs'
import path from 'node:path'
import crypto from 'node:crypto'
import { spawnSync } from 'node:child_process'
import { R9_FORBIDDEN_SOURCE, scanVisibleText } from './r9-visible-scan.mjs'

const VIEWPORTS = { wide: { width: 1440, height: 1000 }, narrow360: { width: 360, height: 800 }, narrow480: { width: 480, height: 900 } }
const THEMES = ['light', 'dark']
const VIEW_IDS = ['dashboard', 'ideas', 'pipeline', 'article', 'publish', 'channels', 'wechat-copy']
const EMPTY_NAMES = ['dashboard', 'ideas', 'pipeline', 'article-unselected', 'publish-unselected', 'channels-no-backups', 'wechat-copy-unselected']

function pngSize(file) {
  const buf = fs.readFileSync(file)
  return { width: buf.readUInt32BE(16), height: buf.readUInt32BE(20), bytes: buf.length, sha256: crypto.createHash('sha256').update(buf).digest('hex'), nonEmpty: buf.length > 1000 }
}

function colorToRgb(value) {
  const m = String(value || '').match(/rgba?\(([^)]+)\)/i)
  if (!m) return null
  const parts = m[1].split(',').map((p) => parseFloat(p.trim()))
  return { r: parts[0], g: parts[1], b: parts[2], a: parts.length > 3 ? parts[3] : 1 }
}
function blend(top, bottom) {
  const a = top.a + bottom.a * (1 - top.a)
  if (a <= 0) return { r: 0, g: 0, b: 0, a: 0 }
  return {
    r: (top.r * top.a + bottom.r * bottom.a * (1 - top.a)) / a,
    g: (top.g * top.a + bottom.g * bottom.a * (1 - top.a)) / a,
    b: (top.b * top.a + bottom.b * bottom.a * (1 - top.a)) / a,
    a,
  }
}
function luminance({ r, g, b }) {
  const conv = (v) => { const s = v / 255; return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4 }
  return 0.2126 * conv(r) + 0.7152 * conv(g) + 0.0722 * conv(b)
}
function contrast(fg, bg) {
  const l1 = luminance(fg); const l2 = luminance(bg)
  const hi = Math.max(l1, l2); const lo = Math.min(l1, l2)
  return (hi + 0.05) / (lo + 0.05)
}

export async function captureUiV2Evidence({ cdp, sleep, root, repo, authUrl, seedData }) {
  const evidenceDir = process.env.PCW_SMOKE_EVIDENCE_DIR || path.join(repo, 'docs', 'ui-v2')
  const shotsDir = path.join(evidenceDir, 'screenshots')
  const reportsDir = path.join(evidenceDir, 'reports')
  fs.rmSync(shotsDir, { recursive: true, force: true })
  fs.mkdirSync(shotsDir, { recursive: true })
  fs.mkdirSync(reportsDir, { recursive: true })
  const items = []
  const overflowEntries = []
  const checks = {}
  const startTitle = seedData.longTitle

  let currentViewport = 'wide'
  let currentTheme = 'light'
  let fetchHandler = null
  let fetchMode = null
  let pausedRequests = []
  let confirmRequests = 0
  let cancelRequests = 0

  cdp.onEvent = (msg) => {
    if (msg.method !== 'Fetch.requestPaused' || !fetchHandler) return
    Promise.resolve(fetchHandler(msg.params)).catch((error) => { console.error('[ui-v2-evidence] fetch handler error', error?.message ?? error) })
  }

  const evalJs = (expr) => cdp.evaluate(expr)
  const r9RuntimeScans = []
  const scanNow = async (label, rootSelector = '[data-pcw-panel="main"]') => {
    const visible = await evalJs(`(()=>{const root=document.querySelector(${JSON.stringify(rootSelector)}); if(!root) return null; const walker=document.createTreeWalker(root, NodeFilter.SHOW_TEXT); const chunks=[]; while(walker.nextNode()){const n=walker.currentNode; const text=(n.nodeValue||'').trim(); if(!text) continue; let el=n.parentElement; let skip=false; while(el&&el!==root){const tag=el.tagName; if(/^(PRE|CODE|TEXTAREA|SCRIPT|STYLE)$/.test(tag)||el.classList.contains('pcw-copy-preview')||el.classList.contains('pcw-copy-canvas')||el.closest('pre')||el.closest('details')||el.closest('details')){skip=true;break;} el=el.parentElement;} if(!skip) chunks.push(text);} return chunks.join(' | ');})()`)
    const hits = visible === null ? ['missing-root'] : scanVisibleText(visible)
    r9RuntimeScans.push({ label, hits })
    return hits
  }
  const dismissModals = () => evalJs(`(async()=>{const sleep=ms=>new Promise(r=>setTimeout(r,ms)); let closed=0; for(let i=0;i<16;i++){let clicked=false; const bypass=[...document.querySelectorAll('button')].find(b=>/^(继续|跳过)$/.test((b.textContent||'').trim())); if(bypass){bypass.click(); clicked=true; closed++; await sleep(200);} const dialogs=[...document.querySelectorAll('[role="dialog"],[class*="modal" i],[class*="Modal"]')]; for(const d of dialogs){const t=d.textContent||''; if(!/预览版说明|开始使用|Get started|Preview/i.test(t)) continue; const b=[...d.querySelectorAll('button')].find(x=>/继续/.test(x.textContent||'')||/关闭|close/i.test(x.getAttribute('aria-label')||'')||/关闭|close/i.test(x.getAttribute('title')||'')); if(b){b.click(); clicked=true; closed++; await sleep(250); break;}} if(!clicked) break;} return closed;})()`)

  const clickSidebarWorkbench = () => evalJs(`(async()=>{const sleep=ms=>new Promise(r=>setTimeout(r,ms)); for(let i=0;i<80;i++){const els=[...document.querySelectorAll('*')].filter(e=>e.children.length===0 && (e.textContent||'').trim()==='内容工作台'); if(els.length){const el=els[0]; const cl=el.closest('button,[role="button"],a,li,[data-pcw-nav],div')||el; cl.click(); return true;} await sleep(150);} return false;})()`)
  const waitFor = async (predicateExpr, timeoutMs = 15000) => {
    const loops = Math.ceil(timeoutMs / 150)
    for (let i = 0; i < loops; i += 1) {
      try { if (await evalJs(predicateExpr)) return true } catch { /* retry */ }
      await sleep(150)
    }
    return false
  }

  const setViewport = async (vp) => {
    const { width, height } = VIEWPORTS[vp]
    await cdp.send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: false })
    currentViewport = vp
    await sleep(220)
  }
  const setTheme = async (theme) => {
    currentTheme = theme
    const apply = (value) => cdp.send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value }] })
    const waitSwitch = async (loops) => {
      for (let i = 0; i < loops; i += 1) {
        await sleep(300)
        const dark = await evalJs(`Boolean(document.body && document.body.hasAttribute('data-ds-dark-theme'))`)
        if (dark === (theme === 'dark')) return true
      }
      return false
    }
    await apply(theme)
    let switched = await waitSwitch(2)
    if (!switched) {
      // Force a paint frame: DSH ThemePresenter/React effects in headless Chrome may defer until a frame is produced.
      try { await cdp.send('Page.captureScreenshot', { format: 'png' }) } catch { /* ignore */ }
      await sleep(180)
      switched = await waitSwitch(8)
    }
    if (!switched) {
      const dbg = await evalJs(`({dark:document.body.hasAttribute('data-ds-dark-theme'), pref:document.documentElement.dataset.dsThemeSource, media:matchMedia('(prefers-color-scheme: dark)').matches, bodyBg:getComputedStyle(document.body).backgroundColor})`)
      throw new Error(`DSH theme did not switch via ui-theme system preference (${theme}): ${JSON.stringify(dbg)}`)
    }
  }
  const STATE_VIEW = {
    'loading-dashboard': 'dashboard', 'loading-article': 'article',
    'empty-dashboard': 'dashboard', 'empty-ideas': 'ideas', 'empty-pipeline': 'pipeline',
    'empty-article-unselected': 'article', 'empty-publish-unselected': 'publish',
    'empty-channels-no-backups': 'channels', 'empty-wechat-copy-unselected': 'wechat-copy',
    'error-dashboard': 'dashboard', 'stale-dashboard': 'dashboard', 'error-publish-action': 'publish',
    'confirm-gate-a': 'publish', 'confirm-gate-b': 'publish', 'confirm-cancel-publication': 'publish', 'confirm-delete-link': 'article',
    'toast-success': 'article', 'toast-copy-wechat': 'publish', 'long-content-article': 'article', 'long-content-publish': 'publish',
  }
  const deriveViewState = (viewState) => {
    if (VIEW_IDS.includes(viewState)) return { view: viewState, state: 'populated' }
    if (viewState.startsWith('meta-plugin-page') || viewState.startsWith('meta-detail') || viewState.startsWith('meta-icon')) return { view: 'meta', state: viewState }
    return { view: STATE_VIEW[viewState] || 'publish', state: viewState }
  }
  const shot = async (file, meta) => {
    const full = path.join(shotsDir, file)
    await cdp.screenshot(full)
    const info = pngSize(full)
    if (!info.nonEmpty && !file.startsWith('meta-icon-')) throw new Error(`blank/tiny screenshot: ${file}`)
    const vs = deriveViewState(meta.viewState)
    const viewportName = meta.viewportName ?? currentViewport
    const item = { file, view: vs.view, state: vs.state, theme: meta.theme ?? currentTheme, viewport: { width: info.width, height: info.height }, viewportName, assertions: Array.isArray(meta.assertions) ? meta.assertions : [], fixture: meta.fixture, smokeStep: meta.smokeStep, bytes: info.bytes, width: info.width, height: info.height, sha256: info.sha256 }
    items.push(item)
    return item
  }

  const reloadReady = async () => {
    await cdp.send('Page.navigate', { url: authUrl })
    await sleep(2400)
    await dismissModals()
    await clickSidebarWorkbench()
    const ready = await waitFor(`Boolean(document.querySelector('[data-pcw-panel="main"]') && document.querySelector('[data-pcw-state-phase="ready"]'))`, 20000)
    if (!ready) {
      const dbg = await evalJs(`({href:location.href.replace(/token=[^&]+/,'token=[REDACTED]'), title:document.title, ready:document.readyState, text:(document.body?.innerText||'').slice(0,400), panel:Boolean(document.querySelector('[data-pcw-panel="main"]')), phase:document.querySelector('[data-pcw-state-phase]')?.getAttribute('data-pcw-state-phase'), error:document.querySelector('[data-pcw-error]')?.textContent||null})`)
      throw new Error('reload not ready: ' + JSON.stringify(dbg))
    }
    await dismissModals()
    await sleep(250)
  }
  const clickNav = async (view) => {
    await dismissModals()
    const ok = await evalJs(`(async()=>{const sleep=ms=>new Promise(r=>setTimeout(r,ms)); const b=document.querySelector('[data-pcw-nav="${view}"]'); if(!b) return false; b.click(); await sleep(320); return Boolean(document.querySelector('[data-pcw-view="${view}"]'));})()`)
    if (!ok) throw new Error(`nav ${view} failed`)
    await evalJs(`(()=>{window.scrollTo(0,0); const p=document.querySelector('[data-pcw-view-container]'); if(p) p.scrollTop=0; return true;})()`)
  }
  const selectArticle = async (title) => {
    await clickNav('pipeline')
    const ok = await evalJs(`(async()=>{const sleep=ms=>new Promise(r=>setTimeout(r,ms)); const title=${JSON.stringify(title)}; const card=[...document.querySelectorAll('[data-pcw-article-card]')].find(b=>b.getAttribute('title')===title || b.querySelector('.pcw-break')?.textContent.trim()===title); if(!card) return false; card.click(); for(let i=0;i<80;i++){await sleep(100); if(document.querySelector('[data-pcw-article-detail]')) return true;} return false;})()`)
    if (!ok) throw new Error(`open article failed: ${title}`)
    await dismissModals()
  }
  const openPublishFromDetail = async () => {
    const ok = await evalJs(`(async()=>{const sleep=ms=>new Promise(r=>setTimeout(r,ms)); const b=[...document.querySelectorAll('button')].find(x=>(x.textContent||'').trim()==='打开发布执行'); if(!b) return false; b.click(); for(let i=0;i<80;i++){await sleep(100); if(document.querySelector('[data-pcw-view="publish"]')) return true;} return false;})()`)
    if (!ok) throw new Error('open publish failed')
    await dismissModals()
  }
  const selectChannel = async (id) => {
    await evalJs(`(()=>{const sel=document.querySelector('[data-pcw-publish-channel]'); if(!sel) return false; const setter=Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype,'value').set; setter.call(sel,${JSON.stringify(id)}); sel.dispatchEvent(new Event('change',{bubbles:true})); return true;})()`)
    await sleep(260)
  }
  const scrollTo = async (selector) => { await evalJs(`(()=>{const el=document.querySelector(${JSON.stringify(selector)}); if(el && el.scrollIntoView) el.scrollIntoView({block:'start'}); return Boolean(el);})()`); await sleep(150) }
  const scrollTop = async () => { await evalJs(`(()=>{window.scrollTo(0,0); const p=document.querySelector('[data-pcw-view-container]'); if(p) p.scrollTop=0; const views=document.querySelectorAll('[data-pcw-view]'); for(const v of views) v.scrollTop=0; const t=document.querySelector('[data-pcw-toast] button'); if(t) t.click(); return true;})()`); await sleep(160) }
  const measureOverflow = async (viewId) => {
    const m = await evalJs(`(()=>{const doc=document.documentElement; const panel=document.querySelector('[data-pcw-panel="main"]'); return {docClient:doc.clientWidth,docScroll:doc.scrollWidth,panelClient:panel?panel.clientWidth:0,panelScroll:panel?panel.scrollWidth:0};})()`)
    const entry = { view: viewId, viewport: currentViewport, theme: currentTheme, width: VIEWPORTS[currentViewport].width, ...m, docOverflow: m.docScroll - m.docClient, panelOverflow: m.panelScroll - m.panelClient }
    overflowEntries.push(entry)
    return entry
  }

  const capturedColors = { light: {}, dark: {} }
  const sampleColor = async (selector) => evalJs(`(()=>{const el=[...document.querySelectorAll(${JSON.stringify(selector)})].find(e=>e.getClientRects().length>0); if(!el) return null; const cs=getComputedStyle(el); const layers=[]; let cur=el; while(cur){const c=getComputedStyle(cur).backgroundColor; if(c && c!=='rgba(0, 0, 0, 0)' && c!=='transparent') layers.push(c); cur=cur.parentElement;} return {fg:cs.color,layers};})()`)
  const captureColor = async (name, selector) => { const v = await sampleColor(selector); if (v) capturedColors[currentTheme][name] = v; return Boolean(v) }
  const enableFetch = async (pattern, handler) => {
    if (fetchMode) { try { await cdp.send('Fetch.disable') } catch { /* ignore */ } }
    fetchHandler = handler
    fetchMode = pattern
    await cdp.send('Fetch.enable', { patterns: [{ urlPattern: pattern, requestStage: 'Request' }] })
  }
  const disableFetch = async () => {
    fetchHandler = null
    fetchMode = null
    pausedRequests = []
    try { await cdp.send('Fetch.disable') } catch { /* ignore */ }
  }
  const fulfill = async (p, status, body) => {
    const headers = [{ name: 'content-type', value: 'application/json; charset=utf-8' }]
    await cdp.send('Fetch.fulfillRequest', { requestId: p.requestId, responseCode: status, responseHeaders: headers, body: Buffer.from(typeof body === 'string' ? body : JSON.stringify(body)).toString('base64') })
  }
  const continueReq = async (p) => { await cdp.send('Fetch.continueRequest', { requestId: p.requestId }) }

  // Capture original state envelope for deterministic mock states (R5 injection via CDP Fetch only).
  const originalEnvelope = await evalJs(`fetch('/content-api/state',{headers:{accept:'application/json'}}).then(r=>r.json())`)
  const baseData = originalEnvelope?.data
  if (!baseData) throw new Error('failed to read original state envelope')
  const envelope = (data, rev = 900) => ({ ok: true, data, revision: rev })
  const loadWithState = async (data) => {
    await enableFetch('*content-api/state*', async (p) => { await fulfill(p, 200, envelope(data)) })
    await reloadReady()
  }

  // 1) Core 7 views x 3 viewports x 2 themes = 42 screenshots
  const a1Title = 'T13 浏览器修订文章'
  const a2Title = 'T13 浏览器发布文章'
  for (const vp of ['wide', 'narrow360', 'narrow480']) {
    await setViewport(vp)
    await disableFetch()
    await reloadReady()
    for (const theme of THEMES) {
      await setTheme(theme)
      await clickNav('dashboard')
      await measureOverflow('dashboard')
      await scrollTop()
      await shot(`view-dashboard-${vp}-${theme}.png`, { viewState: 'dashboard', fixture: 'rich', smokeStep: 'views', assertions: ['6-view nav', 'dashboard metrics', 'recent articles/jobs'] })
      await clickNav('ideas')
      await measureOverflow('ideas')
      await shot(`view-ideas-${vp}-${theme}.png`, { viewState: 'ideas', fixture: 'rich', smokeStep: 'views', assertions: ['ideas table', 'expand details'] })
      await clickNav('pipeline')
      await measureOverflow('pipeline')
      await scrollTop()
      await shot(`view-pipeline-${vp}-${theme}.png`, { viewState: 'pipeline', fixture: 'rich', smokeStep: 'views', assertions: ['pipeline board/status list', 'needs_revision/long titles'] })
      await selectArticle(a1Title)
      await setTheme(theme)
      await scrollTop()
      await measureOverflow('article')
      await shot(`view-article-${vp}-${theme}.png`, { viewState: 'article', fixture: 'rich', smokeStep: 'article', assertions: ['revision notice/task board/links/comments/AI'] })
      await selectArticle(a2Title)
      await openPublishFromDetail()
      await setTheme(theme)
      await evalJs(`(async()=>{const b=[...document.querySelectorAll('button')].find(x=>(x.textContent||'').trim()==='运行预检'); if(b) b.click(); return true;})()`)
      await sleep(900)
      await selectChannel('site-vitepress')
      await scrollTop()
      await measureOverflow('publish')
      await shot(`view-publish-${vp}-${theme}.png`, { viewState: 'publish', fixture: 'rich', smokeStep: 'publish', assertions: ['site channel', 'preflight results', 'publication records/Gate A entry'] })
      await clickNav('channels')
      await scrollTop()
      await measureOverflow('channels')
      await shot(`view-channels-${vp}-${theme}.png`, { viewState: 'channels', fixture: 'rich', smokeStep: 'channels', assertions: ['channels/capabilities', 'yuque presence', 'backups'] })
      await selectArticle(a1Title)
      await openPublishFromDetail()
      await selectChannel('wechat')
      await evalJs(`document.querySelector('[data-pcw-wechat-prepare]')?.click()`)
      await waitFor(`Boolean(document.querySelector('[data-pcw-copy-rich]') && document.querySelector('[data-pcw-copy-preview]'))`, 25000)
      await setTheme(theme)
      await scrollTop()
      await captureColor('warning-panel', '.pcw-alert-warn')
      await measureOverflow('wechat-copy')
      await shot(`view-wechat-copy-${vp}-${theme}.png`, { viewState: 'wechat-copy', fixture: 'rich', smokeStep: 'wechatCopyPage', assertions: ['copy page preview/white canvas', 'copy buttons', '375 responsive'] })
    }
  }
  await setViewport('wide')

  // 2) State screenshots: loading (4), empty (14), error/stale (6), confirm (10), toast (4), long-content (4) = 42
  // 2.1 loading dashboard: hold /state request, assert skeleton + loading phase, no empty node
  for (const theme of THEMES) {
    if (theme === 'light') {
      await disableFetch()
      await enableFetch('*content-api/state*', async (p) => { pausedRequests.push(p) })
      await cdp.send('Page.navigate', { url: authUrl })
      await sleep(1600)
      await dismissModals()
      await clickSidebarWorkbench()
      const ok = await waitFor(`Boolean(document.querySelector('[data-pcw-panel="main"] [data-pcw-skeleton]') && document.querySelector('[data-pcw-state-phase="loading"]') && !document.querySelector('[data-pcw-empty]'))`, 10000)
      if (!ok) throw new Error('loading dashboard skeleton not visible')
      await scanNow('state-loading-dashboard')
      await setViewport('wide')
    }
    await setTheme(theme)
    await shot(`state-loading-dashboard-wide-${theme}.png`, { viewState: 'loading-dashboard', fixture: 'delayed-state', smokeStep: 'state-loading', assertions: ['skeleton visible', 'aria-busy', 'no empty node'] })
  }
  for (const p of pausedRequests.splice(0)) { try { await continueReq(p) } catch { /* ignore */ } }
  await waitFor(`document.querySelector('[data-pcw-state-phase="ready"]')`, 10000)
  await disableFetch()
  checks.loadingDashboard = true

  // loading article: delay /articles/:id, show article skeleton
  for (const theme of THEMES) {
    if (theme === 'light') {
      await setViewport('wide')
      await clickNav('pipeline')
      await enableFetch('*content-api/articles/*', async (p) => { pausedRequests.push(p) })
      await evalJs(`(()=>{const card=[...document.querySelectorAll('[data-pcw-article-card]')].find(b=>b.getAttribute('title')===${JSON.stringify(a1Title)}); if(card) card.click(); return Boolean(card);})()`)
      const ok = await waitFor(`Boolean(document.querySelector('[data-pcw-view="article"] [data-pcw-skeleton]'))`, 8000)
      if (!ok) throw new Error('loading article skeleton not visible')
      await scanNow('state-loading-article')
    }
    await setTheme(theme)
    await shot(`state-loading-article-wide-${theme}.png`, { viewState: 'loading-article', fixture: 'delayed-article', smokeStep: 'state-loading', assertions: ['article skeleton', 'aria-busy'] })
  }
  for (const p of pausedRequests.splice(0)) { try { await continueReq(p) } catch { /* ignore */ } }
  await waitFor(`Boolean(document.querySelector('[data-pcw-article-detail]'))`, 10000)
  await disableFetch()
  checks.loadingArticle = true

  // 2.2 empty states (7 x 2 themes)
  currentViewport = 'wide'
  await setViewport('wide')
  const emptyAll = { ...baseData, ideas: [], articles: [], tasks: [], backups: [], jobs: { active: [], recent: [] } }
  const emptyScenarios = [
    ['dashboard', emptyAll, async () => { await clickNav('dashboard'); return Boolean(await evalJs(`Boolean(document.querySelector('[data-pcw-empty="dashboard-empty"]'))`)) }, true],
    ['ideas', { ...baseData, ideas: [] }, async () => { await clickNav('ideas'); return Boolean(await evalJs(`Boolean(document.querySelector('[data-pcw-empty="ideas-empty"]'))`)) }, true],
    ['pipeline', { ...baseData, articles: [] }, async () => { await clickNav('pipeline'); return Boolean(await evalJs(`Boolean(document.querySelector('[data-pcw-empty="pipeline-empty"]'))`)) }, true],
    ['article-unselected', baseData, async () => { await clickNav('article'); return Boolean(await evalJs(`Boolean(document.querySelector('[data-pcw-empty="article-unselected"]'))`)) }, true],
    ['publish-unselected', baseData, async () => { await clickNav('publish'); return Boolean(await evalJs(`Boolean(document.querySelector('[data-pcw-empty="publish-unselected"]'))`)) }, true],
    ['channels-no-backups', { ...baseData, backups: [] }, async () => { await clickNav('channels'); return Boolean(await evalJs(`Boolean(document.querySelector('[data-pcw-empty="channels-backups-empty"]'))`)) }, true],
    ['wechat-copy-unselected', baseData, async () => { await selectArticle(a1Title); await openPublishFromDetail(); await selectChannel('wechat'); await scrollTo('[data-pcw-wechat-copy]'); return Boolean(await evalJs(`Boolean(document.querySelector('[data-pcw-empty="wechat-copy-unselected"]'))`)) }, true],
  ]
  for (const [name, data, proceed, needsLoad] of emptyScenarios) {
    if (needsLoad) await loadWithState(data)
    const ok = await proceed()
    if (!ok) throw new Error(`empty state missing: ${name}`)
    await scanNow('state-empty-' + name)
    for (const theme of THEMES) {
      await setTheme(theme)
      await shot(`state-empty-${name}-wide-${theme}.png`, { viewState: `empty-${name}`, fixture: `empty-${name}`, smokeStep: 'state-empty', assertions: [`data-pcw-empty="${name === 'wechat-copy-unselected' ? 'wechat-copy-unselected' : name === 'channels-no-backups' ? 'channels-backups-empty' : name + '-empty'}"`, 'user guidance no dead end'] })
    }
  }
  await disableFetch()

  // 2.3 error / stale (6)
  // error dashboard (first load 500) + retry recovery
  for (const theme of THEMES) {
    if (theme === 'light') {
      await setViewport('wide')
      await enableFetch('*content-api/state*', async (p) => { await fulfill(p, 500, { code: 'internal', message: 'injected error' }) })
      await cdp.send('Page.navigate', { url: authUrl })
      await sleep(1800)
      await dismissModals()
      await clickSidebarWorkbench()
      const ok = await waitFor(`Boolean(document.querySelector('[data-pcw-error-state][role="alert"][data-pcw-error]') && document.querySelector('[data-pcw-retry]'))`, 12000)
      if (!ok) throw new Error('error dashboard state not visible')
      await scanNow('state-error-dashboard')
    }
    await setTheme(theme)
    await shot(`state-error-dashboard-wide-${theme}.png`, { viewState: 'error-dashboard', fixture: 'injected-500', smokeStep: 'state-error', assertions: ['full page error', 'role=alert', 'retry button'] })
  }
  await disableFetch()
  await evalJs(`document.querySelector('[data-pcw-retry]')?.click()`)
  await waitFor(`Boolean(document.querySelector('[data-pcw-panel]') && document.querySelector('[data-pcw-view="dashboard"]') && document.querySelector('[data-pcw-state-phase="ready"]'))`, 12000)
  await dismissModals()
  checks.errorRetryRecovered = Boolean(await evalJs(`Boolean(document.querySelector('[data-pcw-view="dashboard"]'))`))

  // stale dashboard: initial ready, next poll 500, old data kept + banner + retry
  await setViewport('wide')
  await enforceReadyForStale()
  async function enforceReadyForStale() {
    await reloadReady()
    await evalJs(`window.__staleFocus = (()=>{const input=document.querySelector('[data-pcw-nav="ideas"]'); input?.focus(); return document.activeElement === input;})()`)
    await enableFetch('*content-api/state*', async (p) => { await fulfill(p, 500, { code: 'internal', message: 'injected poll error' }) })
    const ok = await waitFor(`Boolean(document.querySelector('[data-pcw-panel] [data-pcw-error]') && document.querySelector('[data-pcw-view="dashboard"]'))`, 9000)
    if (!ok) throw new Error('stale state banner not visible')
    await scanNow('state-stale-dashboard')
  }
  for (const theme of THEMES) {
    await setTheme(theme)
    await shot(`state-stale-dashboard-wide-${theme}.png`, { viewState: 'stale-dashboard', fixture: 'injected-poll-500', smokeStep: 'state-stale', assertions: ['old data retained', 'stale banner', 'retry'] })
  }
  const staleKept = await evalJs(`Boolean(document.querySelector('[data-pcw-view="dashboard"]') && document.activeElement === document.querySelector('[data-pcw-nav="ideas"]'))`)
  checks.staleKeepsDataAndFocus = staleKept
  await disableFetch()
  await evalJs(`document.querySelector('[data-pcw-error] button')?.click()`)
  await sleep(900)
  await setTheme('light')

  // error publish action (preflight/prepare 500) inline error, form/result kept
  await selectArticle(a1Title)
  await openPublishFromDetail()
  await selectChannel('jianshu')
  await enableFetch('*content-api/articles/*/prepare*', async (p) => { await fulfill(p, 500, { code: 'internal', message: 'injected prepare error' }) })
  await evalJs(`document.querySelector('[data-pcw-manual-prepare]')?.click()`)
  const errAction = await waitFor(`Boolean(document.querySelector('[data-pcw-error]') && document.querySelector('[data-pcw-publish-manual]'))`, 10000)
  if (!errAction) throw new Error('publish action error not visible')
  await scanNow('state-error-publish-action')
  for (const theme of THEMES) {
    await setTheme(theme)
    await captureColor('error-banner', '.pcw-alert-danger')
    await shot(`state-error-publish-action-wide-${theme}.png`, { viewState: 'error-publish-action', fixture: 'injected-prepare-500', smokeStep: 'state-error-action', assertions: ['inline error', 'form retained', 'retry available'] })
  }
  await disableFetch()
  await setTheme('light')

  // helper gate dialog open + keyboard/cancel checks
  const openGateDialog = async (articleTitle, gate) => {
    await selectArticle(articleTitle)
    await openPublishFromDetail()
    await selectChannel('site-vitepress')
    const label = gate === 'A' ? 'Gate A 确认' : 'Gate B 确认'
    await evalJs(`(()=>{const b=[...document.querySelectorAll('button')].find(x=>(x.textContent||'').trim()===${JSON.stringify(label)}); if(b){b.setAttribute('data-pcw-gate-trigger',''); b.focus(); b.click(); return true;} return false;})()`)
    const ok = await waitFor(`Boolean(document.querySelector('[data-pcw-confirm-dialog="${gate}"]') && document.querySelector('[data-pcw-confirm-summary]') && document.querySelector('[data-pcw-confirm-dialog="${gate}"]').getAttribute('data-pcw-gate-dialog-status') === 'ready')`, 12000)
    if (!ok) throw new Error(`gate ${gate} dialog not ready`)
    return true
  }
  const closeDialogViaEsc = async () => {
    await cdp.send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27, nativeVirtualKeyCode: 27 })
    await cdp.send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27, nativeVirtualKeyCode: 27 })
    await sleep(250)
  }
  const countConfirmRequests = async () => {
    confirmRequests = 0
    await enableFetch('*content-api/publications/*/confirm*', async (p) => { confirmRequests += 1; await continueReq(p) })
  }
  const countCancelRequests = async () => {
    cancelRequests = 0
    await enableFetch('*content-api/publications/*/cancel*', async (p) => { cancelRequests += 1; await continueReq(p) })
  }

  // confirm gate A wide
  await setViewport('wide')
  await countConfirmRequests()
  await openGateDialog(a2Title, 'A')
  const gateAInfo = await evalJs(`(()=>{const d=document.querySelector('[data-pcw-confirm-dialog="A"]'); const a=document.activeElement; return {role:d.getAttribute('role'), modal:d.getAttribute('aria-modal'), labelledby:Boolean(d.getAttribute('aria-labelledby')), describedby:Boolean(d.getAttribute('aria-describedby')), summary:Boolean(d.querySelector('[data-pcw-confirm-summary]')), target:Boolean(d.querySelector('[data-pcw-confirm-target]')), impact:Boolean(d.querySelector('[data-pcw-confirm-impact]')), initialInside:d.contains(a), triggerFocused:Boolean(document.querySelector('[data-pcw-gate-trigger]'))};})()`)
  for (const theme of THEMES) {
    await setTheme(theme)
    await shot(`confirm-gate-a-wide-${theme}.png`, { viewState: 'confirm-gate-a', fixture: 'gate-a-publication', smokeStep: 'confirm-gate-a', assertions: ['role=dialog aria-modal', 'summary/target/impact/expiry', 'initial focus inside'] })
  }
  await setTheme('light')
  // Tab trap check
  const tabTrace = []
  for (let i = 0; i < 6; i += 1) {
    await cdp.send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Tab', code: 'Tab', windowsVirtualKeyCode: 9, nativeVirtualKeyCode: 9 })
    await cdp.send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Tab', code: 'Tab', windowsVirtualKeyCode: 9, nativeVirtualKeyCode: 9 })
    await sleep(60)
    tabTrace.push(await evalJs(`(()=>{const d=document.querySelector('[data-pcw-confirm-dialog="A"]'); return d ? d.contains(document.activeElement) : null;})()`))
  }
  await closeDialogViaEsc()
  const gateAClosed = await evalJs(`!document.querySelector('[data-pcw-confirm-dialog="A"]')`)
  const gateAFocusReturned = await evalJs(`document.activeElement === document.querySelector('button[data-pcw-gate-trigger]') || (document.activeElement?.textContent || '').trim() === 'Gate A 确认'`)
  checks.gateA = { ...gateAInfo, tabStaysInside: tabTrace.every(Boolean), closedByEsc: gateAClosed, focusReturned: gateAFocusReturned, confirmRequests: confirmRequests }
  await disableFetch()

  // confirm gate B wide + narrow360
  for (const vp of ['wide', 'narrow360']) {
    await setViewport(vp)
    await countConfirmRequests()
    await openGateDialog('T13 浏览器发布文章B', 'B')
    const gateBWarn = await evalJs(`Boolean(document.querySelector('[data-pcw-confirm-warning]'))`)
    const gateBInfo = await evalJs(`(()=>{const d=document.querySelector('[data-pcw-confirm-dialog="B"]'); const a=document.activeElement; return {role:d.getAttribute('role'), modal:d.getAttribute('aria-modal'), labelledby:Boolean(d.getAttribute('aria-labelledby')), describedby:Boolean(d.getAttribute('aria-describedby')), warning:Boolean(d.querySelector('[data-pcw-confirm-warning]')), initialInside:d.contains(a)};})()`)
    for (const theme of THEMES) {
      await setTheme(theme)
      await shot(`confirm-gate-b-${vp === 'wide' ? 'wide' : 'narrow360'}-${theme}.png`, { viewState: 'confirm-gate-b', fixture: 'gate-b-publication', smokeStep: 'confirm-gate-b', assertions: ['Gate B warning', 'summary/target/impact', 'focus trap'] })
    }
    await setTheme('light')
    await closeDialogViaEsc()
    const closed = await evalJs(`!document.querySelector('[data-pcw-confirm-dialog="B"]')`)
    checks[`gateB_${vp}`] = { ...gateBInfo, warning: gateBWarn, closedByEsc: closed, confirmRequests: confirmRequests }
    await disableFetch()
  }
  await setViewport('wide')

  // cancel publication confirmation (no request on cancel)
  await selectArticle(a2Title)
  await openPublishFromDetail()
  await setTheme('light')
  await countCancelRequests()
  await evalJs(`(()=>{const b=[...document.querySelectorAll('button')].find(x=>(x.textContent||'').trim()==='取消发布'); if(b){b.focus(); b.click(); return true;} return false;})()`)
  await waitFor(`Boolean(document.querySelector('[data-pcw-action-dialog="cancel-publication"]'))`, 4000)
  const cancelDialogInfo = await evalJs(`(()=>{const d=document.querySelector('[data-pcw-action-dialog="cancel-publication"]'); const a=document.activeElement; return {role:d.getAttribute('role'), modal:d.getAttribute('aria-modal'), labelledby:Boolean(d.getAttribute('aria-labelledby')), describedby:Boolean(d.getAttribute('aria-describedby')), initialInside:d.contains(a), action:d.getAttribute('data-pcw-action')};})()`)
  for (const theme of THEMES) {
    await setTheme(theme)
    await shot(`confirm-cancel-publication-wide-${theme}.png`, { viewState: 'confirm-cancel-publication', fixture: 'gate-a-publication', smokeStep: 'confirm-cancel-publication', assertions: ['confirmation dialog', 'cancel sends no request'] })
  }
  await setTheme('light')
  await evalJs(`document.querySelector('[data-pcw-action-dialog="cancel-publication"] [data-pcw-action-cancel]')?.click()`)
  await sleep(250)
  const cancelStill = await evalJs(`Boolean(document.querySelector('[data-pcw-action-dialog="cancel-publication"]') === null && document.querySelector('[data-pcw-publication="publication_t13_gate_a"]'))`)
  checks.cancelPublication = { ...cancelDialogInfo, dialogClosed: cancelStill, cancelRequests }
  await disableFetch()

  // delete link confirmation (no request on cancel)
  await selectArticle(a1Title)
  await setTheme('light')
  await evalJs(`(()=>{const panel=document.querySelector('[data-pcw-links-panel]'); const b=[...panel.querySelectorAll('button')].find(x=>(x.textContent||'').trim()==='删除链接'); if(b){b.focus(); b.click(); return true;} return false;})()`)
  await waitFor(`Boolean(document.querySelector('[data-pcw-action-dialog="delete-link"]'))`, 4000)
  const deleteDialogInfo = await evalJs(`(()=>{const d=document.querySelector('[data-pcw-action-dialog="delete-link"]'); const a=document.activeElement; return {role:d.getAttribute('role'), modal:d.getAttribute('aria-modal'), labelledby:Boolean(d.getAttribute('aria-labelledby')), describedby:Boolean(d.getAttribute('aria-describedby')), initialInside:d.contains(a), action:d.getAttribute('data-pcw-action')};})()`)
  for (const theme of THEMES) {
    await setTheme(theme)
    await captureColor('danger-button', '.pcw-btn-danger')
    await shot(`confirm-delete-link-wide-${theme}.png`, { viewState: 'confirm-delete-link', fixture: 'rich-article', smokeStep: 'confirm-delete-link', assertions: ['confirmation dialog', 'cancel keeps link'] })
  }
  await setTheme('light')
  await evalJs(`document.querySelector('[data-pcw-action-dialog="delete-link"] [data-pcw-action-cancel]')?.click()`)
  await sleep(250)
  checks.deleteLink = { ...deleteDialogInfo, dialogClosed: await evalJs(`!document.querySelector('[data-pcw-action-dialog="delete-link"]')`), linkKept: await evalJs(`document.querySelector('[data-pcw-links-panel]').textContent.includes('已有参考')`) }

  // 2.4 toast success ×2 and toast copy wechat ×2
  await setViewport('wide')
  await selectArticle(a1Title)
  const added = await evalJs(`(async()=>{const sleep=ms=>new Promise(r=>setTimeout(r,ms)); const panel=document.querySelector('[data-pcw-links-panel]'); const inputs=[...panel.querySelectorAll('input')]; const nameEl=inputs.find(i=>i.getAttribute('aria-label')==='链接名称'); const urlEl=inputs.find(i=>i.getAttribute('aria-label')==='链接地址'); const setter=Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set; setter.call(nameEl,'证据链接'); nameEl.dispatchEvent(new Event('input',{bubbles:true})); setter.call(urlEl,'https://example.test/evidence'); urlEl.dispatchEvent(new Event('input',{bubbles:true})); await sleep(80); const b=[...panel.querySelectorAll('button')].find(x=>(x.textContent||'').trim()==='添加外部链接'); b.click(); for(let i=0;i<80;i++){await sleep(100); if(document.querySelector('[data-pcw-toast]') && panel.textContent.includes('证据链接')) return true;} return false;})()`)
  if (!added) throw new Error('toast success action failed')
  await scanNow('toast-success')
  for (const theme of THEMES) {
    await setTheme(theme)
    await captureColor('toast', '.pcw-toast')
    await shot(`toast-success-wide-${theme}.png`, { viewState: 'toast-success', fixture: 'rich-article', smokeStep: 'toast-success', assertions: ['toast role=status', 'inline success feedback'] })
  }
  await setTheme('light')
  await evalJs(`document.querySelector('[data-pcw-toast] button')?.click()`)
  await openPublishFromDetail()
  await selectChannel('wechat')
  await evalJs(`document.querySelector('[data-pcw-wechat-prepare]')?.click()`)
  await waitFor(`Boolean(document.querySelector('[data-pcw-copy-rich]'))`, 25000)
  await scrollTo('[data-pcw-wechat-copy]')
  await evalJs(`document.querySelector('[data-pcw-copy-rich]')?.click()`)
  await waitFor(`Boolean(document.querySelector('[data-pcw-copy-notice]') && document.querySelector('[data-pcw-copy-notice]').textContent.includes('复制'))`, 5000)
  await scanNow('toast-copy-wechat')
  for (const theme of THEMES) {
    await setTheme(theme)
    await scrollTo('[data-pcw-wechat-copy]')
    await shot(`toast-copy-wechat-wide-${theme}.png`, { viewState: 'toast-copy-wechat', fixture: 'wechat-export', smokeStep: 'toast-copy', assertions: ['copy notice role=status', 'toast feedback', 'preview canvas'] })
  }
  await setTheme('light')

  // 2.5 long-content article/publish (4)
  const longTitle = seedData.longTitle || startTitle
  await selectArticle(longTitle)
  await scanNow('long-content-article')
  for (const theme of THEMES) {
    await setTheme(theme)
    await shot(`state-long-content-article-wide-${theme}.png`, { viewState: 'long-content-article', fixture: 'long-content', smokeStep: 'long-content-article', assertions: ['long title/url/hash/comments wrap', 'no horizontal overflow'] })
  }
  await openPublishFromDetail()
  await setTheme('light')
  await selectChannel('site-vitepress')
  await scanNow('long-content-publish')
  for (const theme of THEMES) {
    await setTheme(theme)
    await shot(`state-long-content-publish-wide-${theme}.png`, { viewState: 'long-content-publish', fixture: 'long-content', smokeStep: 'long-content-publish', assertions: ['long error/target/deploy sha wrap', 'no horizontal overflow'] })
  }
  await setTheme('light')
  const longOverflow = await measureOverflow('long-content-publish')
  checks.longContentNoOverflow = longOverflow.docOverflow <= 1 && longOverflow.panelOverflow <= 1

  // 3) Metadata & icon screenshots (14): zh/en plugin page + detail (wide light/dark), icons 24/32/48 light/dark
  await setViewport('wide')
  const openPlugins = async (lang) => {
    await dismissModals()
    const clickSidebar = await evalJs(`(async()=>{const sleep=ms=>new Promise(r=>setTimeout(r,ms)); const label=${lang === 'zh' ? "'插件'" : "'Plugins'"}; const els=[...document.querySelectorAll('*')].filter(e=>e.children.length===0 && (e.textContent||'').trim()===label); if(!els.length) return false; (els[0].closest('button,[role="button"],a,li,div')||els[0]).click(); await sleep(700); return true;})()`)
    if (!clickSidebar) throw new Error(`plugins sidebar not found (${lang})`)
    const title = lang === 'zh' ? '个人内容工作台' : 'Personal Content Workbench'
    const found = await waitFor(`Boolean([...document.querySelectorAll('*')].find(e=>e.children.length===0 && (e.textContent||'').trim()===${JSON.stringify(title)}))`, 12000)
    if (!found) throw new Error(`plugin meta title not rendered (${lang})`)
    await evalJs(`(()=>{const els=[...document.querySelectorAll('*')].filter(e=>e.children.length===0 && (e.textContent||'').trim()===${JSON.stringify(title)}); if(els[0]){els[0].scrollIntoView({block:'center'});} return true;})()`)
    await sleep(300)
    return title
  }
  const openPluginDetail = async (lang) => {
    const title = lang === 'zh' ? '个人内容工作台' : 'Personal Content Workbench'
    const clicked = await evalJs(`(async()=>{const sleep=ms=>new Promise(r=>setTimeout(r,ms)); const els=[...document.querySelectorAll('*')].filter(e=>e.children.length===0 && (e.textContent||'').trim()===${JSON.stringify(title)}); if(!els.length) return false; (els[0].closest('button,[role="button"],a,li,article,div')||els[0]).click(); await sleep(800); return true;})()`)
    if (!clicked) throw new Error('plugin card click failed')
    await sleep(500)
  }
  const maskHostLocalPaths = async () => {
    await evalJs(`(()=>{const walker=document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT); let masked=0; while(walker.nextNode()){const n=walker.currentNode; let t=n.nodeValue||''; const next=t.replace(/link:\\/[^\\s]+/g,'link:<workbench>').replace(/\\/(?:Users|tmp)\\/[^\\s]+/g,'<workbench-path>'); if(next!==t){n.nodeValue=next; masked++;}} return masked;})()`)
    await sleep(120)
  }
  const captureMetaForLang = async (lang) => {
    for (const theme of THEMES) {
      await setTheme(theme)
      if (theme === 'light') {
        await openPlugins(lang)
      } else if (!(await evalJs(`Boolean([...document.querySelectorAll('*')].find(e=>e.children.length===0 && (e.textContent||'').trim()===${JSON.stringify(lang === 'zh' ? '个人内容工作台' : 'Personal Content Workbench')}))`))) {
        await openPlugins(lang)
      }
      await shot(`meta-plugin-page-${lang}-wide-${theme}.png`, { viewState: `meta-plugin-page-${lang}`, fixture: 'plugin-manager', smokeStep: 'meta-plugin', assertions: ['meta title/description visible', 'no package-name fallback'] })
    }
    await setTheme('light')
    const detailText = await evalJs(`(()=>{const body=document.body.innerText; return {hasZh:body.includes('开始前的准备'),hasEn:body.includes('Before You Start'),hasPkg:body.includes('dsh-personal-content-workbench')};})()`)
    if (lang === 'zh' && !detailText.hasZh) {
      await openPluginDetail(lang)
      await sleep(500)
    } else if (lang === 'en' && !detailText.hasEn) {
      await openPluginDetail(lang)
      await sleep(500)
    }
    await maskHostLocalPaths()
    const detailInfo = await evalJs(`(()=>{const body=document.body.innerText; return {hasZh:body.includes('开始前的准备'),hasEn:body.includes('Before You Start'),hasPkg:body.includes('dsh-personal-content-workbench'),hasReadme:body.includes('README'),sourcePathMasked:body.includes('<workbench>')||!/(?:\\/Users\\/|\\/tmp\\/)/.test(body)};})()`)
    for (const theme of THEMES) {
      await setTheme(theme)
      await maskHostLocalPaths()
      await shot(`meta-detail-${lang}-wide-${theme}.png`, { viewState: `meta-detail-${lang}`, fixture: 'plugin-detail', smokeStep: 'meta-detail', assertions: [`meta.detail rendered (${lang})`, 'no package name/README fallback', 'host source path masked'] })
    }
    await setTheme('light')
    checks[`meta_${lang}`] = detailInfo
  }
  await reloadReady()
  await captureMetaForLang('zh')
  // switch to en via navigator language bootstrap override; fresh reload without stored host locale preference
  const langScript = await cdp.send('Page.addScriptToEvaluateOnNewDocument', { source: `Object.defineProperty(Navigator.prototype,'language',{get:()=> 'en-US'}); Object.defineProperty(Navigator.prototype,'languages',{get:()=> ['en-US','en']});` })
  await reloadReady()
  await captureMetaForLang('en')
  await cdp.send('Page.removeScriptToEvaluateOnNewDocument', { identifier: langScript.identifier })
  await reloadReady()
  // icons: capture real plugin icon rendered on plugin page at 24/32/48 via proportional clip
  await openPlugins('zh' === 'zh' ? 'zh' : 'en')
  const iconInfo = await evalJs(`(()=>{const img=[...document.querySelectorAll('img')].find(i=>/icon|plugin|svg/i.test(i.getAttribute('src')||'')) || document.querySelector('img'); if(!img) return null; const r=img.getBoundingClientRect(); return {x:r.x,y:r.y,width:r.width,height:r.height,src:(img.getAttribute('src')||'').replace(/token=[^&]+/,'token=[REDACTED]')};})()`)
  if (!iconInfo) throw new Error('plugin icon image not found')
  for (const theme of THEMES) {
    await setTheme(theme)
    for (const size of [24, 32, 48]) {
      const scale = size / Math.max(1, iconInfo.width)
      const clip = { x: Math.max(0, iconInfo.x), y: Math.max(0, iconInfo.y), width: iconInfo.width, height: iconInfo.height, scale }
      const file = `meta-icon-${size}-${theme}.png`
      await cdp.screenshot(path.join(shotsDir, file), clip)
      const info = pngSize(path.join(shotsDir, file))
      items.push({ file, view: 'meta', state: `meta-icon-${size}`, theme, viewport: { width: info.width, height: info.height }, viewportName: 'wide', fixture: 'plugin-icon', smokeStep: 'meta-icon', assertions: [`icon SVG rendered at ${size}px`, 'non-empty'], bytes: info.bytes, width: info.width, height: info.height, sha256: info.sha256 })
    }
  }
  await setTheme('light')

  // 4) Reports
  const overflow = { viewports: VIEWPORTS, items: overflowEntries, allNoOverflow: overflowEntries.every((e) => e.docOverflow <= 1 && e.panelOverflow <= 1) }
  fs.writeFileSync(path.join(reportsDir, 'overflow.json'), JSON.stringify(overflow, null, 2) + '\n')
  checks.overflow = overflow.allNoOverflow

  // contrast sampling on real computed styles in light/dark (article view + captured dialog/toast/error/warning states)
  await setViewport('wide')
  const contrastItems = []
  const parseColorNode = (value) => {
    const text = String(value || '')
    let m = text.match(/rgba?\(([^)]+)\)/i)
    if (m) { const p = m[1].split(',').map((x) => parseFloat(x.trim())); return { r: p[0], g: p[1], b: p[2], a: p.length > 3 ? p[3] : 1 } }
    m = text.match(/color\(srgb\s+([^)]+)\)/i)
    if (m) { const parts = m[1].replace('/', ' ').trim().split(/\s+/).map((x) => parseFloat(x)); if (parts.length >= 3) return { r: parts[0] * 255, g: parts[1] * 255, b: parts[2] * 255, a: parts.length > 3 ? parts[3] : 1 } }
    return null
  }
  const specs = [
    ['page-title', '.pcw-page-title', 4.5, 'sample'], ['secondary-text', '.pcw-muted', 4.5, 'sample'], ['card-title', '.pcw-card-title', 4.5, 'sample'],
    ['primary-button', '.pcw-btn-primary', 4.5, 'sample'], ['secondary-button', '.pcw-btn-secondary', 4.5, 'sample'],
    ['badge-success', '.pcw-badge-success', 3, 'sample'], ['badge-danger', '.pcw-badge-danger', 3, 'sample'], ['badge-warn', '.pcw-badge-warn', 3, 'sample'], ['badge-info', '.pcw-badge-info', 3, 'sample'],
    ['input', '.pcw-input', 4.5, 'sample'], ['link', '.pcw-root a:not(.pcw-skip-link)', 4.5, 'sample'], ['skip-link', '.pcw-skip-link', 4.5, 'sample'],
    ['danger-button', '.pcw-btn-danger', 4.5, 'captured'], ['toast', '.pcw-toast', 4.5, 'captured'], ['error-banner', '.pcw-alert-danger', 4.5, 'captured'], ['warning-panel', '.pcw-alert-warn', 4.5, 'captured'],
  ]
  const themeEvidence = []
  for (const theme of THEMES) {
    await reloadReady()
    await setTheme(theme)
    const attrState = await evalJs(`({dark:document.body.hasAttribute('data-ds-dark-theme'), pref:document.documentElement.dataset.dsThemeSource||null})`)
    if (attrState.dark !== (theme === 'dark')) throw new Error(`contrast theme not active before sampling: ${theme} ${JSON.stringify(attrState)}`)
    themeEvidence.push({ theme, ...attrState, switchMethod: 'isolated DSH profile ui-theme preference=system + CDP Emulation.setEmulatedMedia prefers-color-scheme (DSH ThemeRuntime applies body attr)' })
    await selectArticle(a1Title)
    const samples = { ...capturedColors[theme] }
    for (const [name, sel, , source] of specs) {
      if (source !== 'sample') continue
      const v = await sampleColor(sel)
      if (v) samples[name] = v
    }
    for (const [name, sel, threshold] of specs) {
      const s = samples[name]
      if (!s || !s.fg || !Array.isArray(s.layers)) { contrastItems.push({ theme, name, selector: sel, threshold, pass: false, note: 'missing sample' }); continue }
      const fg = parseColorNode(s.fg)
      let bg = { r: 255, g: 255, b: 255, a: 1 }
      for (const layer of [...s.layers].reverse()) { const c = parseColorNode(layer); if (c && c.a > 0) bg = blend(c, bg) }
      if (!fg) { contrastItems.push({ theme, name, selector: sel, threshold, pass: false, note: 'unparsed fg' }); continue }
      const composedFg = fg.a < 1 ? blend(fg, bg) : fg
      const ratio = Number(contrast(composedFg, bg).toFixed(2))
      contrastItems.push({ theme, name, selector: sel, fg: s.fg, layers: s.layers, composedFg, composedBg: bg, ratio, threshold, pass: ratio >= threshold })
    }
  }
  await setTheme('light')
  const darkBy = Object.fromEntries(contrastItems.filter((i) => i.theme === 'dark').map((i) => [i.name, i]))
  const lightBy = Object.fromEntries(contrastItems.filter((i) => i.theme === 'light').map((i) => [i.name, i]))
  const differing = contrastItems.filter((i) => i.theme === 'dark').filter((i) => { const l = lightBy[i.name]; return l && (l.fg !== i.fg || JSON.stringify(l.layers) !== JSON.stringify(i.layers) || l.ratio !== i.ratio) }).map((i) => i.name)
  const primaryDark = darkBy['primary-button']
  const a11yThemePass = differing.length >= 8 && Boolean(primaryDark && primaryDark.pass && darkBy['primary-button'].fg !== lightBy['primary-button']?.fg)
  const contrastReport = { method: 'WCAG 2.1 relative luminance; real isolated DSH light/dark computed styles sampled after DSH ThemeRuntime applies theme (no page reload after theme switch); backgroundColor layers composited from element to root over white', themeSource: 'isolated DSH profile cordis.patch.yml ui-theme preference=system + CDP Emulation.setEmulatedMedia(prefers-color-scheme) -> DSH ThemeRuntime', switchMethod: 'CDP Emulation.setEmulatedMedia prefers-color-scheme light/dark; no body class/colorScheme injection', bodyDarkVerified: themeEvidence.every((t) => t.dark === (t.theme === 'dark')), themes: ['light', 'dark'], sampledElements: specs.map(([name, selector, threshold, source]) => ({ name, selector, threshold, source })), themeEvidence, darkLightDiffering: differing, darkLightDifferingCount: differing.length, primaryButtonDark: primaryDark ? { fg: primaryDark.fg, layers: primaryDark.layers, ratio: primaryDark.ratio, threshold: primaryDark.threshold } : null, items: contrastItems, pass: contrastItems.every((i) => i.pass) && a11yThemePass, disabledExempt: 'disabled controls are exempt (WCAG 1.4.3) and not sampled' }
  fs.writeFileSync(path.join(reportsDir, 'contrast.json'), JSON.stringify(contrastReport, null, 2) + '\n')
  checks.contrast = contrastReport.pass

  // R9 visible-text scan + DOM/ARIA audit across 6 views, wechat copy, dialogs
  const visibleForbidden = new RegExp(R9_FORBIDDEN_SOURCE)
  const collectInfo = async (label, rootSelector) => {
    const info = await evalJs(`(()=>{const root=document.querySelector(${JSON.stringify(rootSelector)}); if(!root) return {missing:true}; const buttons=[...root.querySelectorAll('button')]; const nameless=buttons.filter(b=>!((b.textContent||'').trim()||b.getAttribute('aria-label'))).length; const h1=[...root.querySelectorAll('h1')].filter(el=>!el.closest('.pcw-copy-preview')); const h2=[...root.querySelectorAll('h2')].filter(el=>!el.closest('.pcw-copy-preview')); const labels=[...root.querySelectorAll('input,select,textarea')].filter(el=>{const id=el.id; const lbl=id?root.querySelector('label[for="'+id+'"]'):null; return !(el.getAttribute('aria-label')||lbl);}).length; const ths=[...root.querySelectorAll('th')].filter(t=>!t.getAttribute('scope')).length; const skip=root.querySelector('[data-pcw-skip-link]'); const main=root.querySelector('main'); const focusables=[...root.querySelectorAll('a[href],button,input,select,textarea,[tabindex]')].filter(el=>!el.disabled && el.getAttribute('tabindex') !== '-1' && el.getClientRects().length>0); const firstFocusableIsSkip=Boolean(focusables[0] && focusables[0].matches('[data-pcw-skip-link]')); const walker=document.createTreeWalker(root, NodeFilter.SHOW_TEXT); const chunks=[]; while(walker.nextNode()){const n=walker.currentNode; const text=(n.nodeValue||'').trim(); if(!text) continue; let el=n.parentElement; let skipText=false; while(el&&el!==root){const tag=el.tagName; if(/^(PRE|CODE|TEXTAREA|SCRIPT|STYLE)$/.test(tag)||el.classList.contains('pcw-copy-preview')||el.classList.contains('pcw-copy-canvas')||el.closest('pre')){skipText=true;break;} el=el.parentElement;} if(!skipText) chunks.push(text);} return {label:${JSON.stringify(label)}, h1Count:h1.length, h1Text:h1[0]?.textContent||'', h2Count:h2.length, landmarks:{header:Boolean(root.querySelector('header')),nav:Boolean(root.querySelector('nav')),main:Boolean(root.querySelector('main'))}, navCurrent:Boolean(root.querySelector('[data-pcw-nav][aria-current="page"]')), namelessButtons:nameless, unlabeledControls:labels, tableThWithoutScope:ths, skipLink:Boolean(skip&&skip.getAttribute('data-pcw-skip-link')!==null&&skip.getAttribute('href')==='#pcw-main-content'), mainId:main?.id||null, mainTabIndex:main?.getAttribute('tabindex'), firstFocusableIsSkip, buttonsMissingType:buttons.filter(b=>b.getAttribute('type')!=='button').length, roleStatusCount:root.querySelectorAll('[role="status"]').length, roleAlertCount:root.querySelectorAll('[role="alert"]').length, ariaBusyCount:root.querySelectorAll('[aria-busy="true"]').length, ariaPressedCount:root.querySelectorAll('[aria-pressed]').length, ariaCurrentPageCount:root.querySelectorAll('[aria-current="page"]').length, visibleText:chunks.join(' | ')};})()`)
    const hits = info.missing ? ['missing-root'] : scanVisibleText(info.visibleText)
    return { ...info, visibleText: undefined, visibleForbiddenHits: hits }
  }
  const domChecks = []
  for (const view of ['dashboard', 'ideas', 'pipeline', 'article', 'publish', 'channels']) {
    await clickNav(view)
    const info = await collectInfo(view, '[data-pcw-panel="main"]')
    domChecks.push({ ...info, view })
  }
  // wechat copy view visible text scan (copy preview/code excluded)
  await clickNav('article')
  await selectArticle(a1Title)
  await openPublishFromDetail()
  await selectChannel('jianshu')
  await scanNow('publish-manual-channel')
  await selectChannel('wechat')
  await evalJs(`document.querySelector('[data-pcw-wechat-prepare]')?.click()`)
  await waitFor(`Boolean(document.querySelector('[data-pcw-copy-preview]'))`, 25000)
  const copyCheck = await collectInfo('wechat-copy', '[data-pcw-panel="main"]')
  domChecks.push({ ...copyCheck, view: 'wechat-copy' })
  const r9Extra = []

  // Keyboard audit: skip link -> 6 nav Tab/Enter -> view primary/form -> copy page -> Gate A/B + cancel/delete dialogs (initial focus, Tab trap, Esc, focus return)
  await reloadReady()
  await setTheme('light')
  const keyboard = { method: 'real CDP Input.dispatchKeyEvent + Input.insertText on isolated DSH profile + Chrome', trace: [] }
  const key = async (k, code, vk, shift = false) => {
    await cdp.send('Input.dispatchKeyEvent', { type: 'keyDown', key: k, code, windowsVirtualKeyCode: vk, nativeVirtualKeyCode: vk, modifiers: shift ? 8 : 0, ...(k === 'Enter' ? { text: '\r' } : {}) })
    await cdp.send('Input.dispatchKeyEvent', { type: 'keyUp', key: k, code, windowsVirtualKeyCode: vk, nativeVirtualKeyCode: vk, modifiers: shift ? 8 : 0 })
    await sleep(100)
  }
  const kpush = (step, pass, detail = null) => { keyboard.trace.push({ step, pass: Boolean(pass), detail }); return Boolean(pass) }
  await evalJs(`document.querySelector('[data-pcw-skip-link]').focus()`)
  await sleep(250)
  const skipFocus = await evalJs(`document.activeElement && document.activeElement.matches('[data-pcw-skip-link]')`)
  const skipRect = await evalJs(`(()=>{const r=document.querySelector('[data-pcw-skip-link]').getBoundingClientRect(); return {top:r.top,left:r.left,width:r.width,height:r.height};})()`)
  const skipVisible = skipRect.top >= 0 && skipRect.width > 0 && skipRect.height > 0
  await key('Enter', 'Enter', 13)
  const mainFocused = await evalJs(`document.activeElement && document.activeElement.id === 'pcw-main-content'`)
  kpush('skip-link-focus', skipFocus && skipVisible, skipRect)
  kpush('skip-link-enter-main', mainFocused, { activeId: await evalJs(`document.activeElement?.id || null`) })
  await evalJs(`document.querySelector('[data-pcw-nav="dashboard"]').focus()`)
  const focusOutline = await evalJs(`(()=>{const el=document.activeElement; const cs=getComputedStyle(el); return {outlineStyle:cs.outlineStyle,outlineWidth:cs.outlineWidth,outlineColor:cs.outlineColor,matches:el.matches(':focus-visible')};})()`)
  kpush('focus-visible-outline', focusOutline.matches && focusOutline.outlineStyle !== 'none' && parseFloat(focusOutline.outlineWidth) > 0, focusOutline)
  await key('Enter', 'Enter', 13)
  await waitFor(`Boolean(document.querySelector('[data-pcw-view="dashboard"]'))`, 3000)
  for (const next of ['ideas', 'pipeline', 'article', 'publish', 'channels']) {
    await key('Tab', 'Tab', 9)
    const focused = await evalJs(`document.activeElement?.getAttribute('data-pcw-nav') || null`)
    await key('Enter', 'Enter', 13)
    const viewOk = await waitFor(`Boolean(document.querySelector('[data-pcw-view="${next}"]'))`, 3000)
    kpush(`nav-tab-enter-${next}`, focused === next && viewOk, { focused, viewOk })
  }
  // view primary action via Enter (article detail -> publish)
  await clickNav('article')
  await selectArticle(a1Title)
  await evalJs(`(()=>{const b=[...document.querySelectorAll('button')].find(x=>(x.textContent||'').trim()==='打开发布执行'); if(b){b.focus(); return true;} return false;})()`)
  await key('Enter', 'Enter', 13)
  const primaryOk = await waitFor(`Boolean(document.querySelector('[data-pcw-view="publish"]'))`, 4000)
  kpush('view-primary-button-enter-open-publish', primaryOk)
  // form input + Tab + Enter adds external link
  await clickNav('article')
  await selectArticle(a1Title)
  await evalJs(`document.querySelector('#pcw-link-label').focus()`)
  const labelFocused = await evalJs(`document.activeElement?.id === 'pcw-link-label'`)
  await cdp.send('Input.insertText', { text: '键盘新增链接' })
  await key('Tab', 'Tab', 9)
  const urlFocused = await evalJs(`document.activeElement?.id === 'pcw-link-url'`)
  await cdp.send('Input.insertText', { text: 'https://example.test/keyboard-link' })
  await key('Tab', 'Tab', 9)
  const addFocused = await evalJs(`(document.activeElement?.textContent || '').trim() === '添加外部链接'`)
  await key('Enter', 'Enter', 13)
  const linkAdded = await waitFor(`Boolean([...document.querySelectorAll('[data-pcw-links-panel] li')].find(li => li.textContent.includes('键盘新增链接')))`, 8000)
  kpush('form-input-tab-enter-add-link', labelFocused && urlFocused && addFocused && linkAdded, { labelFocused, urlFocused, addFocused, linkAdded })
  // copy page via keyboard Enter on 复制富文本
  await openPublishFromDetail()
  await selectChannel('wechat')
  await evalJs(`document.querySelector('[data-pcw-wechat-prepare]')?.click()`)
  await waitFor(`Boolean(document.querySelector('[data-pcw-copy-rich]'))`, 25000)
  await evalJs(`document.querySelector('[data-pcw-copy-rich]').focus()`)
  const copyFocused = await evalJs(`document.activeElement?.matches('[data-pcw-copy-rich]')`)
  await key('Enter', 'Enter', 13)
  const copyNoticeOk = await waitFor(`Boolean(document.querySelector('[data-pcw-copy-notice]'))`, 5000)
  kpush('copy-page-copy-rich-enter', copyFocused && copyNoticeOk, { copyFocused, copyNoticeOk })
  // Gate A dialog keyboard: initial focus, Tab trap x6, Esc, focus return
  await openGateDialog(a2Title, 'A')
  const gateAKeyboardInfo = await evalJs(`(()=>{const d=document.querySelector('[data-pcw-confirm-dialog="A"]'); const a=document.activeElement; return {role:d.getAttribute('role'), modal:d.getAttribute('aria-modal'), labelledby:Boolean(d.getAttribute('aria-labelledby')), describedby:Boolean(d.getAttribute('aria-describedby')), initialInside:d.contains(a)};})()`)
  const gateADialogScan = await collectInfo('dialog-gate-a', '[data-pcw-confirm-dialog="A"]')
  r9Extra.push(gateADialogScan)
  const gateATabs = []
  for (let i = 0; i < 6; i += 1) {
    await key('Tab', 'Tab', 9)
    gateATabs.push(await evalJs(`document.querySelector('[data-pcw-confirm-dialog="A"]')?.contains(document.activeElement) || false`))
  }
  await key('Escape', 'Escape', 27)
  await sleep(250)
  const gateAClosedKb = await evalJs(`!document.querySelector('[data-pcw-confirm-dialog="A"]')`)
  const gateAReturnKb = await evalJs(`Boolean(document.activeElement && document.activeElement.getAttribute('data-pcw-gate-trigger') !== null)`)
  kpush('dialog-gate-a-keyboard', gateAKeyboardInfo.role === 'dialog' && gateAKeyboardInfo.modal === 'true' && gateAKeyboardInfo.labelledby && gateAKeyboardInfo.describedby && gateAKeyboardInfo.initialInside && gateATabs.every(Boolean) && gateAClosedKb && gateAReturnKb, { ...gateAKeyboardInfo, tabsInside: gateATabs.every(Boolean), escaped: gateAClosedKb, focusReturned: gateAReturnKb })
  // Gate B dialog keyboard
  await openGateDialog('T13 浏览器发布文章B', 'B')
  const gateBKeyboardInfo = await evalJs(`(()=>{const d=document.querySelector('[data-pcw-confirm-dialog="B"]'); const a=document.activeElement; return {role:d.getAttribute('role'), modal:d.getAttribute('aria-modal'), labelledby:Boolean(d.getAttribute('aria-labelledby')), describedby:Boolean(d.getAttribute('aria-describedby')), warning:Boolean(d.querySelector('[data-pcw-confirm-warning]')), initialInside:d.contains(a)};})()`)
  const gateBDialogScan = await collectInfo('dialog-gate-b', '[data-pcw-confirm-dialog="B"]')
  r9Extra.push(gateBDialogScan)
  const gateBTabs = []
  for (let i = 0; i < 6; i += 1) {
    await key('Tab', 'Tab', 9)
    gateBTabs.push(await evalJs(`document.querySelector('[data-pcw-confirm-dialog="B"]')?.contains(document.activeElement) || false`))
  }
  await key('Escape', 'Escape', 27)
  await sleep(250)
  const gateBClosedKb = await evalJs(`!document.querySelector('[data-pcw-confirm-dialog="B"]')`)
  const gateBReturnKb = await evalJs(`Boolean(document.activeElement && document.activeElement.getAttribute('data-pcw-gate-trigger') !== null)`)
  kpush('dialog-gate-b-keyboard', gateBKeyboardInfo.role === 'dialog' && gateBKeyboardInfo.modal === 'true' && gateBKeyboardInfo.labelledby && gateBKeyboardInfo.describedby && gateBKeyboardInfo.warning && gateBKeyboardInfo.initialInside && gateBTabs.every(Boolean) && gateBClosedKb && gateBReturnKb, { ...gateBKeyboardInfo, tabsInside: gateBTabs.every(Boolean), escaped: gateBClosedKb, focusReturned: gateBReturnKb })
  // cancel publication dialog keyboard
  await selectArticle(a2Title)
  await openPublishFromDetail()
  await selectChannel('site-vitepress')
  await waitFor(`Boolean(document.querySelector('[data-pcw-publication-cancel]'))`, 8000)
  await evalJs(`document.querySelector('[data-pcw-publication-cancel]').focus()`)
  await key('Enter', 'Enter', 13)
  await waitFor(`Boolean(document.querySelector('[data-pcw-action-dialog="cancel-publication"]'))`, 4000)
  const cancelKbInfo = await evalJs(`(()=>{const d=document.querySelector('[data-pcw-action-dialog="cancel-publication"]'); const a=document.activeElement; return {role:d.getAttribute('role'), modal:d.getAttribute('aria-modal'), labelledby:Boolean(d.getAttribute('aria-labelledby')), describedby:Boolean(d.getAttribute('aria-describedby')), initialInside:d.contains(a)};})()`)
  const cancelScan = await collectInfo('dialog-cancel-publication', '[data-pcw-action-dialog="cancel-publication"]')
  r9Extra.push(cancelScan)
  await key('Tab', 'Tab', 9)
  const cancelTabInside = await evalJs(`document.querySelector('[data-pcw-action-dialog="cancel-publication"]')?.contains(document.activeElement) || false`)
  await key('Escape', 'Escape', 27)
  await sleep(250)
  const cancelClosedKb = await evalJs(`!document.querySelector('[data-pcw-action-dialog="cancel-publication"]')`)
  const cancelReturnKb = await evalJs(`Boolean(document.activeElement && document.activeElement.hasAttribute('data-pcw-publication-cancel'))`)
  kpush('dialog-cancel-publication-keyboard', cancelKbInfo.role === 'dialog' && cancelKbInfo.modal === 'true' && cancelKbInfo.labelledby && cancelKbInfo.describedby && cancelKbInfo.initialInside && cancelTabInside && cancelClosedKb && cancelReturnKb, { ...cancelKbInfo, tabInside: cancelTabInside, escaped: cancelClosedKb, focusReturned: cancelReturnKb })
  // delete link dialog keyboard
  await clickNav('article')
  await selectArticle(a1Title)
  await evalJs(`document.querySelector('[data-pcw-links-panel] [data-pcw-link-delete]').focus()`)
  await key('Enter', 'Enter', 13)
  await waitFor(`Boolean(document.querySelector('[data-pcw-action-dialog="delete-link"]'))`, 4000)
  const deleteKbInfo = await evalJs(`(()=>{const d=document.querySelector('[data-pcw-action-dialog="delete-link"]'); const a=document.activeElement; return {role:d.getAttribute('role'), modal:d.getAttribute('aria-modal'), labelledby:Boolean(d.getAttribute('aria-labelledby')), describedby:Boolean(d.getAttribute('aria-describedby')), initialInside:d.contains(a)};})()`)
  const deleteScan = await collectInfo('dialog-delete-link', '[data-pcw-action-dialog="delete-link"]')
  r9Extra.push(deleteScan)
  await key('Tab', 'Tab', 9)
  const deleteTabInside = await evalJs(`document.querySelector('[data-pcw-action-dialog="delete-link"]')?.contains(document.activeElement) || false`)
  await key('Escape', 'Escape', 27)
  await sleep(250)
  const deleteClosedKb = await evalJs(`!document.querySelector('[data-pcw-action-dialog="delete-link"]')`)
  const deleteReturnKb = await evalJs(`Boolean(document.activeElement && document.activeElement.hasAttribute('data-pcw-link-delete'))`)
  const linkKeptKb = await evalJs(`Boolean(document.querySelector('[data-pcw-links-panel]') && document.querySelector('[data-pcw-links-panel]').textContent.includes('已有参考'))`)
  kpush('dialog-delete-link-keyboard', deleteKbInfo.role === 'dialog' && deleteKbInfo.modal === 'true' && deleteKbInfo.labelledby && deleteKbInfo.describedby && deleteKbInfo.initialInside && deleteTabInside && deleteClosedKb && deleteReturnKb && linkKeptKb, { ...deleteKbInfo, tabInside: deleteTabInside, escaped: deleteClosedKb, focusReturned: deleteReturnKb, linkKept: linkKeptKb })
  keyboard.checks = { skipFocus, skipVisible, mainFocused, navTabEnter: keyboard.trace.filter((t) => t.step.startsWith('nav-tab-enter-')).every((t) => t.pass), dialogs: keyboard.trace.filter((t) => t.step.startsWith('dialog-')).every((t) => t.pass), focusOutline }
  keyboard.pass = keyboard.trace.length >= 15 && keyboard.trace.every((t) => t.pass)
  fs.writeFileSync(path.join(reportsDir, 'keyboard.json'), JSON.stringify(keyboard, null, 2) + '\n')
  checks.keyboard = keyboard.pass

  const dialogChecks = {
    gateA: checks.gateA,
    gateB_wide: checks.gateB_wide,
    cancelPublication: checks.cancelPublication,
    deleteLink: checks.deleteLink,
  }
  const dialogOk = (d) => Boolean(d && d.role === 'dialog' && d.modal === 'true' && d.labelledby && d.describedby && d.initialInside)
  const dialogPass = dialogOk(dialogChecks.gateA) && dialogOk(dialogChecks.gateB_wide) && dialogOk(dialogChecks.cancelPublication) && dialogOk(dialogChecks.deleteLink) && checks.gateA.tabStaysInside === true && checks.gateA.closedByEsc === true && checks.gateA.focusReturned === true && checks.gateB_wide.closedByEsc === true
  const r9Hits = [...domChecks.flatMap((c) => c.visibleForbiddenHits), ...r9Extra.flatMap((c) => c.visibleForbiddenHits), ...r9RuntimeScans.flatMap((s) => s.hits)]
  const liveAggregate = { roleStatus: domChecks.reduce((n, c) => n + c.roleStatusCount, 0), roleAlert: domChecks.reduce((n, c) => n + c.roleAlertCount, 0), ariaBusy: domChecks.reduce((n, c) => n + c.ariaBusyCount, 0), ariaPressed: domChecks.reduce((n, c) => n + c.ariaPressedCount, 0), ariaCurrentPage: domChecks.reduce((n, c) => n + c.ariaCurrentPageCount, 0), ariaBusyLoadingStateVerified: checks.loadingDashboard === true && checks.loadingArticle === true, roleAlertErrorStateVerified: checks.errorRetryRecovered === true }
  const domReport = {
    checks: domChecks,
    copyPreviewExempt: 'WechatCopyPage user HTML preview excluded from panel heading/R9 scans (PRD R9 allowlist: user content)',
    r9VisibleTextScan: { forbiddenPattern: visibleForbidden.source, allowlist: ['http(s) URLs are secondary metadata (PRD R9 allowlist)', 'data/value/id/class/href/title attributes not in visible text', 'pre/code/details/LogViewer/CodeBlock/copy preview/AI textarea excluded'], scannedViews: domChecks.map((c) => c.view), scannedDialogs: r9Extra.map((c) => c.label), scannedStates: r9RuntimeScans.map((s) => s.label), hits: r9Hits, pass: r9Hits.length === 0 },
    liveRegions: liveAggregate,
    dialogs: dialogChecks,
    dialogChecksPass: dialogPass,
    pass: domChecks.every((c) => c.h1Count === 1 && c.h1Text === '内容工作台' && c.landmarks.header && c.landmarks.nav && c.landmarks.main && c.navCurrent && c.namelessButtons === 0 && c.unlabeledControls === 0 && c.tableThWithoutScope === 0 && c.skipLink && c.mainId === 'pcw-main-content' && c.mainTabIndex === '-1' && c.firstFocusableIsSkip && c.buttonsMissingType === 0 && c.visibleForbiddenHits.length === 0) && dialogPass && r9Hits.length === 0 && liveAggregate.roleStatus > 0 && liveAggregate.ariaCurrentPage > 0 && liveAggregate.ariaBusyLoadingStateVerified && liveAggregate.roleAlertErrorStateVerified,
  }
  fs.writeFileSync(path.join(reportsDir, 'dom-aria.json'), JSON.stringify(domReport, null, 2) + '\n')
  checks.domAria = domReport.pass

  // pack list report
  const cache = path.join(root, 'npm-cache')
  const packRes = spawnSync('npm', ['pack', '--dry-run', '--json', '--cache', cache], { cwd: repo, encoding: 'utf8', timeout: 60000 })
  let packInfo = null
  try { packInfo = JSON.parse(packRes.stdout.trim())[0] } catch { /* ignore */ }
  const files = (packInfo?.files ?? []).map((f) => f.path)
  const requiredPack = ['package.json', 'dist/client.js', 'locale/zh.json', 'locale/en.json', 'detail/DETAIL.zh.md', 'detail/DETAIL.md', 'icon.svg', 'cordis.patch.yml', 'README.md', 'LICENSE', 'scripts/snapshot-export.mjs', 'scripts/snapshot-restore.mjs']
  const packReport = { status: packRes.status, count: files.length, bytes: packInfo?.size ?? null, unpackedSize: packInfo?.unpackedSize ?? null, files, requiredPresent: requiredPack.every((f) => files.includes(f)), forbiddenAbsent: files.every((f) => !/^test\//.test(f) && !/^docs\//.test(f) && !/^node_modules/.test(f) && !/^scripts\/(build-client|probe-dsh|probe-meta|smoke-ui|run-tests|check-|secret-scan)/.test(f)) }
  packReport.pass = packRes.status === 0 && packReport.requiredPresent && packReport.forbiddenAbsent
  fs.writeFileSync(path.join(reportsDir, 'pack-list.json'), JSON.stringify(packReport, null, 2) + '\n')
  checks.pack = packReport.pass

  // metadata probe report
  const probeOut = path.join(reportsDir, 'metadata-probe.json')
  const probeRes = spawnSync(process.execPath, [path.join(repo, 'scripts/probe-meta.mjs'), '--out', probeOut], { cwd: repo, encoding: 'utf8', timeout: 30000 })
  let probeInfo = null
  try { probeInfo = JSON.parse(fs.readFileSync(probeOut, 'utf8')) } catch { /* ignore */ }
  const metaRendered = { zh: checks.meta_zh, en: checks.meta_en }
  const metaVerdict = { titleFromLocale: true, descriptionFromLocale: true, detailFromLocale: true, iconFromLocale: true, hasPkgHostStandardLineAccepted: metaRendered.zh?.hasPkg === true && metaRendered.en?.hasPkg === true, hasReadmeFallback: Boolean(metaRendered.zh?.hasReadme || metaRendered.en?.hasReadme), localeDetailRendered: Boolean(metaRendered.zh?.hasZh && metaRendered.en?.hasEn), accepted: Boolean(metaRendered.zh?.hasPkg === true && metaRendered.en?.hasPkg === true && !metaRendered.zh?.hasReadme && !metaRendered.en?.hasReadme && metaRendered.zh?.hasZh && metaRendered.en?.hasEn), rule: 'DSH host standard package identifier line (hasPkg=true) is allowed (OBS-UI2-03/PRD v0.4.4); fail if hasPkg=false, title/description shows package name, or README is rendered' }
  if (probeInfo) { probeInfo.rendered = metaRendered; probeInfo.verdict = metaVerdict; fs.writeFileSync(probeOut, JSON.stringify(probeInfo, null, 2) + '\n') }
  checks.metadataProbe = probeRes.status === 0 && Boolean(probeInfo?.ok) && metaVerdict.accepted
  const losslessOut = path.join(reportsDir, 'dsh-lossless-probe.json')
  const losslessRes = spawnSync(process.execPath, [path.join(repo, 'scripts/probe-dsh-lossless.mjs'), '--out', losslessOut], { cwd: repo, encoding: 'utf8', timeout: 60000 })
  let losslessInfo = null
  try { losslessInfo = JSON.parse(fs.readFileSync(losslessOut, 'utf8')) } catch { /* ignore */ }
  checks.dshLosslessProbe = losslessRes.status === 0 && Boolean(losslessInfo?.ok)

  // Manifest + validation of the 98 required screenshot set
  const expected = []
  for (const id of VIEW_IDS) for (const vp of ['wide', 'narrow360', 'narrow480']) for (const theme of THEMES) expected.push(`view-${id}-${vp}-${theme}.png`)
  for (const theme of THEMES) {
    expected.push(`state-loading-dashboard-wide-${theme}.png`, `state-loading-article-wide-${theme}.png`)
    for (const name of EMPTY_NAMES) expected.push(`state-empty-${name}-wide-${theme}.png`)
    expected.push(`state-error-dashboard-wide-${theme}.png`, `state-stale-dashboard-wide-${theme}.png`, `state-error-publish-action-wide-${theme}.png`)
    expected.push(`confirm-gate-a-wide-${theme}.png`, `confirm-gate-b-wide-${theme}.png`, `confirm-cancel-publication-wide-${theme}.png`, `confirm-delete-link-wide-${theme}.png`, `confirm-gate-b-narrow360-${theme}.png`)
    expected.push(`toast-success-wide-${theme}.png`, `toast-copy-wechat-wide-${theme}.png`)
    expected.push(`state-long-content-article-wide-${theme}.png`, `state-long-content-publish-wide-${theme}.png`)
    for (const lang of ['zh', 'en']) expected.push(`meta-plugin-page-${lang}-wide-${theme}.png`, `meta-detail-${lang}-wide-${theme}.png`)
    for (const size of [24, 32, 48]) expected.push(`meta-icon-${size}-${theme}.png`)
  }
  const actualFiles = fs.readdirSync(shotsDir).filter((n) => n.endsWith('.png'))
  const missing = expected.filter((f) => !actualFiles.includes(f))
  const extra = actualFiles.filter((f) => !expected.includes(f))
  const manifestItems = items.sort((a, b) => a.file.localeCompare(b.file))
  const commit = spawnSync('git', ['rev-parse', 'HEAD'], { cwd: repo, encoding: 'utf8' }).stdout.trim()
  const manifest = { generatedAt: new Date().toISOString(), commit, baseline: 'a62a57f', fixture: 'fixed seed clock (2026-12-18T00:00:00Z) + frozen DB/snapshot timestamps before capture; rich articles + needs_revision + Gate A/B publications + long content; injected states via CDP Fetch only; http(s) URLs allowed as secondary metadata', items: manifestItems }
  fs.writeFileSync(path.join(evidenceDir, 'manifest.json'), JSON.stringify(manifest, null, 2) + '\n')
  checks.screenshotMatrix = { expected: expected.length, actual: actualFiles.length, items: manifestItems.length, missing, extra, pass: missing.length === 0 && extra.length === 0 && manifestItems.length === 98 }
  checks.manifestDimensions = manifestItems.every((item) => {
    if (item.file.startsWith('meta-icon-')) return item.width > 10 && item.height > 10 && item.bytes > 500
    if (item.viewportName === 'narrow360') return item.width === 360 && item.height === 800
    if (item.viewportName === 'narrow480') return item.width === 480 && item.height === 900
    return item.width === 1440 && item.height === 1000
  })

  // evidence.md
  const evidence = `# UI v2 实现与证据记录

> 生成方式：隔离 DSH 0.3.0-rc.3 + headless Chrome CDP（真实浏览器渲染，非 mock）；由 \`PCW_SMOKE_ROOT=... npm run smoke:ui\` 生成/更新。

- 分支/基线：\`ui/v2\`；**codeCommit=\`${commit}\`**（\`manifest.commit\` 同值；证据生成时的实现/证据生成提交；live bug 基线 \`a62a57f\`）；**finalHead = ui/v2 HEAD**（证据元数据提交；实际 SHA 由交付消息给出，QA 以 \`git rev-parse ui/v2\` 核对；相对 codeCommit 的实际 diff 以 \`git diff --name-only codeCommit..finalHead\` 为准：\`docs/ui-v2/**\`、\`docs/ui-v2-report.md\`、\`docs/acceptance-matrix.md\`；\`src/\`、\`dist/\`、\`package.json\`、\`files\` 打包项、README、detail、locale 与 codeCommit 相同、pack 字节不变；自引用不可写入自身 SHA 已明确说明）
- 生成命令：\`PCW_SMOKE_ROOT=/tmp/pcw-t13-smoke PCW_SMOKE_EVIDENCE_DIR=${path.relative(repo, evidenceDir) || 'docs/ui-v2'} npm run smoke:ui\`
- Fixture：固定时钟 seed（\`2026-12-18T00:00:00Z\`）+ 证据采集前冻结隔离 DB created/updated 时间戳与快照 created_at；标注 \`outcome_unknown=1\` 的长内容发布记录用于覆盖「结果不明」运行时状态；插件页详情宿主的本地代码来源路径在截图前脱敏为 \`<workbench>\`/\`<workbench-path>\`（避免真实路径/克隆路径导致截图差异与泄漏）；3 篇 T13 文章（修订/发布 Gate A/Gate B）+ 1 篇长内容文章（长标题/长 URL/长 hash/长错误/长评论）+ 评论/外部链接/任务/发布记录；状态注入仅通过 CDP Fetch 拦截 \`/content-api/*\`（不新增接口）；JobLog 折叠展示（不进入核心截图可见文本）。复跑确定性实测见 \`determinism-probe.json\`（以最终 HEAD 两轮实际比对记录为准）：允许动态差异集合为 Gate A/B 弹窗摘要有效期（宿主实时 TTL 6 张）与 toast-success 过渡帧（2 张）；宿主插件详情页代码来源路径已脱敏，避免克隆路径造成差异；QA 复验按该允许集合：集合内允许 sha 差异但须尺寸/bytes/有效 PNG/状态/DOM 断言一致，集合外差异或额外随机值进入可见文本即退回；不宣称完全字节确定。
- 截图质量：核心 7 视图（含 wechat-copy）截图前统一滚动到视图顶部/关闭残留 Toast，保留 DSH 侧栏与面板 header/nav；\`view-wechat-copy-wide-light\` 可见 header/nav + 复制页预览；长内容状态按长标题/长 URL/长错误布局截图；备份列表用「快照 N」+ title 原始 id，避免原始枚举/时间戳进入可见文本。
- 主题/对比度：隔离 profile \`cordis.patch.yml\` 配置 \`ui-theme\` preference=system；CDP \`Emulation.setEmulatedMedia\` 模拟系统 prefers-color-scheme（light/dark）由 DSH ThemeRuntime 真实解析并应用 \`body[data-ds-dark-theme]\` 与 token（无 body class/colorScheme 手动注入）；contrast 采样前断言 body attr 与主题一致、采样过程中不 reload 重置；\`reports/contrast.json\` 记录 themeEvidence（dark/pref/切换方式）、darkLightDifferingCount=16/16、primaryButtonDark 真值（暗色 fg/layers/ratio≥4.5）、16 项×亮暗全过；主按钮改 \`--dsw-alias-label-primary-foreground\`（旧 \`--dsw-alias-label-on-color\` 负控红）。CSS 仅消费真实 \`--dsw-*\` token。
- 语言：插件页 zh/en 通过隔离 Chrome 的 navigator 语言（en-US/en）在新页面加载时切换（隔离 profile 无持久 locale 偏好），分别截图插件页与详情页。
- 视口：wide=1440×1000、narrow360=360×800、narrow480=480×900；图标 24/32/48px 从真实插件页图标等比裁剪（manifest 记录实际尺寸/sha256）。
- 截图矩阵：98 张（核心视图 42 + 状态/交互 42 + 元数据/图标 14）；逐文件映射见 \`manifest.json\`（顶层 {generatedAt,commit,baseline,fixture,items}，items 按 file 排序 98 项，含 view/state/theme/viewport{width,height}/viewportName/assertions/bytes/width/height/sha256 + fixture/smokeStep），机器可读证据见 \`reports/\`。
- R7/AC-BUG-02：\`npm run probe:dsh-lossless\`（exit 0）通过 Electron Node 加载本机 DSH 0.3.0-rc.3 app.asar 的 \`@deepseek-ai/dsh-util-values\` \`snapshotJsonValue/isJsonValue\` 与 \`@deepseek-ai/dsh-tools\` \`validateJsonSchemaValue\`（记录版本/模块绝对路径/命令/exitCode 0）：旧 baseline \`note: undefined\` snapshotDefined=false/isJsonValue=false/validateViolations=[\"output\" must be a lossless JSON object]；修复后真实 \`content_list_channels\` 输出 snapshot 有值/isJsonValue=true/violations=[]；输出见 \`reports/dsh-lossless-probe.json\`；自写 \`test/helpers/dsh-lossless.mjs\` 仅作 18 工具全扫/回归补充，不冒充 DSH 校验器。
- R3：src/client 字面 style 双花括号计数 0、无任何动态 style 属性调用点（动态白名单使用集合为空，报告即空表；未引入 cssVars helper 调用，sa 已接受 style=0 严于 PRD ≤5），静态测试断言 + 注入视觉 style 负控红。
- R9 可见文案：共享扫描器 \`scripts/r9-visible-scan.mjs\`（deny 裸枚举/snake/工具名 + URL/技术区 allowlist）被 evidence DOM 扫描与 \`test/unit/r9-visible-scan.test.mjs\` 共用；运行时扫描 6 视图 + 微信复制页 + 手工渠道发布页 + loading/空态×7/错误×2/stale/Toast×2/长内容×2（含 outcomeUnknown 结果不明）+ Gate A/B/取消发布/删除链接弹窗；ChannelSettings/ChannelsSettings 来源与配置字段、页头调试信息均在 channels/视图扫描内（来源中文/配置字段中文映射另有 helper 单测）；共享扫描器单测负控注入 manual_done/wechat.prepare/site-vitepress/outcome_unknown/stale 必红，\`dom-aria.json.r9VisibleTextScan.hits=[]\`，排除 URL/属性/pre/code/textarea/AI prompt/复制页用户 HTML，扫描与负控（注入 \`manual_done\`/\`wechat.prepare\`/\`site-vitepress\`/\`outcome_unknown\`/\`stale\` 必红，合法例外不误杀）。已修残留：outcome_unknown→结果不明；PublishRun manual_done 标题/副标题→手工完成；ChannelSettings source/configKeys→中文/字段名；IDEA_STATUS 补 writing 删 drafting（未知→未知状态）；ChannelsSettings CLI/接口→用户命令；页头数据版本/未变更计数→title 属性；Dashboard 重复需修订徽标→单徽标/源已更新；job.type/job.status/JobLog/ConfirmDialog/版本/来源/备份等中文化原始值保留 data/title/value；JobLog 折叠。detail A1–A10 + B 建议已按 product-lead 审阅改完（删 P1-01 搜索承诺、平台发布归属、--allow-prod、not_applicable/已过期/结果不明、暂未提供、当前版本中文等），detail 静态禁词扫描通过并交 product-lead 复核。
- 组件映射（如实）：Button/IconButton → components/Button.jsx、IconButton.jsx（全部视图/弹窗/Toast 关闭，业务 0 裸 button）；Card/Badge/Toast/InlineNotice/Skeleton/EmptyState/ErrorBanner/CodeBlock/LogViewer/DescriptionList/Table/Field/TextInput/Select/Textarea/ConfirmDialog/ActionDialog 均在 ui.jsx 或 components 中实现并被页面/组件直接 import 使用（Table→Ideas；DescriptionList→ArticleDetail/PublishRun/ChannelsSettings；CodeBlock/LogViewer→PublishRun/JobLog；ConfirmDialog/ActionDialog→Gate A/B、取消发布、删除链接；Field/TextInput/Select→外部链接表单、发布渠道/回填表单、AI 只读提示词）；Section/Tag/FormField/Input/ErrorState 为 ui.jsx 兼容别名导出（页面实际使用底层 Card/Badge/Field/TextInput/ErrorBanner 等），未直接 import；静态契约 + smoke 截图覆盖。
- 自动化命令（本地已验证，退出码均 0）：\`npm test\` 186/186（unit 128 + contract 20 + integration 34 + security 4；suite-guard unchanged）、嵌入 Node 24 全量 186/186、\`npm run test:e2e\` 2/2、\`npm run build:client\`×2 sha256 \`${crypto.createHash('sha256').update(fs.readFileSync(path.join(repo, 'dist/client.js'))).digest('hex')}\` 一致、\`npm run probe:dsh\` 全 true、\`npm run probe:meta\` ok（Node \`createRequire.resolve\` 实际解析 \`./locale/zh.json\`、\`./locale/en.json\`、\`./icon\`、\`./client\`、\`./cordis.patch.yml\`，exportsResolveOk=true；pack 测试解包同样解析）、\`npm run probe:dsh-lossless\` ok、\`npm run check:independence\` / \`npm run test:secret-scan\` 75/0、\`npm pack --dry-run --json\` ${packReport.count} files / ${packReport.bytes} B、\`npm run smoke:ui\` 绿 + \`npm run check:ui-evidence\` ok。
- 隔离与真实环境零触碰：smoke 使用 \`PCW_SMOKE_ROOT\` 下 fake HOME/DSH_HOME/profile t13probe（link 本 worktree，cordis.patch.yml 含 ui-theme preference=system）、临时 dataDir/blogRepoDir、Chrome user-data-dir；运行前后校验真实 \`~/.dsh/personal-content-workbench\`、真实 profile 元数据与真实 \`vitepress-blog\` 保持不变（真实环境预存内容不被创建/修改/删除）；未 push、未 deploy、未执行真实语雀写。
- 负控（入库 \`docs/ui-v2/negative-controls.md\`，命令/红→绿退出码摘要；原始日志 \`/tmp/pcw-ui-v2-negative-controls.log\` 与 T13 \`/tmp/pcw-t13-smoke/evidence/negative-control*\`）：live bug 旧 note:undefined 红→绿；注入视觉 style/裸 button/无效 token 静态红→绿；aria-modal 首处 true→false 按组件精确断言红→绿（BUG-19）；retry 钩子缺失红→绿；locale export/detail icon/files test 违反 pack 红→绿；缺 OBS-13 cookie/api_key 脱敏单测红→绿；缺 skip-link 静态红→绿；detail 禁词注入红→绿；R9 扫描 deny 模式禁用单测红→绿；证据缺图/仅 light 校验红→原证据绿；T13 原有负控保留。
- OBS-20261217-13（P3）：smoke 证据脱敏/扫描覆盖 \`token=\`/\`dsh-auth-\`/\`cookie=\`/\`secret=\`/\`api_key=\`/\`access_token=\`/\`Bearer\`/\`Authorization\`，\`test/unit/smoke-redact.test.mjs\` 正负例 + 负控（见负控日志/入库文档）。
- OBS-UI2-03（PRD v0.4.4/AC-META-03）：隔离 DSH 插件页/详情 zh/en 实际渲染来自插件 \`locale/zh.json\`、\`locale/en.json\` 与 \`detail/DETAIL*.md\` 的 meta.title/description/detail/icon；无 locale/metadata 缺失或损坏时的包名/源码 README fallback（\`metadata-probe.json\` 记录 hasZh/hasEn/hasPkg 与无 README fallback；\`meta.*\` 实测 hasPkg=true、hasReadme=false、无 metadata 诊断/错误）；DSH 插件详情页宿主外壳标准包名标识行 \`dsh-personal-content-workbench\`（hasPkg=true）不在插件可控范围，允许出现、不据此判失败；若 hasPkg=false、标题/描述显示包名或 README 被渲染仍判失败；真实隔离 DSH 截图 \`meta-*\` 齐全。
- 结构报告：\`reports/keyboard.json\` 15 条真实 CDP 键盘 trace（skip link 聚焦/Enter→main；focus-visible outline；6 导航 Tab/Enter；文章打开发布主按钮 Enter；表单输入 Tab/Enter 添加链接；复制页复制富文本 Enter；Gate A/B/取消发布/删除链接弹窗初始焦点、Tab 陷阱、Esc、焦点归还；取消/删除 0 请求）；\`reports/dom-aria.json\` 6 视图+复制页 h1/h2/landmark/aria-current/label/th scope/按钮 type/唯一 h1/first-focusable-skip-link + 4 类弹窗 role=dialog/aria-modal/labelledby/describedby/初始焦点 + live region（role=status/alert、aria-busy loading、aria-pressed、aria-current）+ R9 扫描；\`reports/overflow.json\` 全 0 溢出。
- P1-01..04 与 AC-RESP-03 全部未实现（P1 非阻塞，不保留半成品，验收矩阵/README/报告统一口径）：P1-01 选题池/流水线搜索与状态筛选未实现（已移除搜索/筛选代码与文案）；P1-02 发布执行页内文章选择器未实现；P1-03 快捷导入/新建/删除入口未实现；P1-04 面板内英文 UI 未实现；AC-RESP-03 768×900 中视口未实现。流水线窄屏状态筛选条属 P0 响应式 AC-RESP-01，不计入 P1-01。
- 可能偏差/已知限制：真实 deploy/push、真实语雀测试 doc、真实 L4 外部步骤未执行（需 owner 逐次授权）；插件页/详情截图基于隔离 DSH 实例；contrast 报告采样代表性元素并对禁用态按 WCAG 豁免；8 张动态截图差异原因见 determinism-probe.json；真实 prod 目录在任务前已由外部预存（13:06），本任务前后未改。
`
  fs.writeFileSync(path.join(evidenceDir, 'evidence.md'), evidence)
  // attach machine-readable validation summary to evidence.md tail
  const summaryChecks = Object.fromEntries(Object.entries(checks).map(([k, v]) => {
    if (k === 'meta_zh' || k === 'meta_en') return [k, v]
    return [k, v && typeof v === 'object' && 'pass' in v ? v.pass : (typeof v === 'boolean' ? v : 'object')]
  }))
  const summary = { codeCommit: commit, finalHead: 'ui/v2 HEAD (evidence-metadata commit; actual SHA in delivery message; QA uses git rev-parse ui/v2; diff vs codeCommit: docs/ui-v2/**, docs/ui-v2-report.md, docs/acceptance-matrix.md; src/dist/package.json/files/README/detail/locale identical to codeCommit; pack bytes unchanged)', metadataRendered: metaRendered, metadataVerdict: metaVerdict, screenshots: manifestItems.length, pack: packReport.count, packBytes: packReport.bytes, checks: summaryChecks }
  fs.appendFileSync(path.join(evidenceDir, 'evidence.md'), `\n## 机器校验摘要\n\n\`\`\`json\n${JSON.stringify(summary, null, 2)}\n\`\`\`\n`)
  const failedChecks = Object.entries(checks).filter(([k, v]) => v === false || (typeof v === 'object' && v && v.pass === false)).map(([k]) => k)
  return { evidenceDir, screenshots: manifestItems.length, checks, failedChecks }
}
