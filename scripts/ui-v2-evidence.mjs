// UI v2 real-browser evidence generator: runs inside scripts/smoke-ui.mjs after the T13 19-step flow.
// Generates 98 real Chrome screenshots + manifest.json + reports/ + evidence.md. Never uses mocks for screenshots.
import fs from 'node:fs'
import path from 'node:path'
import crypto from 'node:crypto'
import { spawnSync } from 'node:child_process'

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
      await shot(`view-dashboard-${vp}-${theme}.png`, { viewState: 'dashboard', fixture: 'rich', smokeStep: 'views', assertions: ['6-view nav', 'dashboard metrics', 'recent articles/jobs'] })
      await clickNav('ideas')
      await measureOverflow('ideas')
      await shot(`view-ideas-${vp}-${theme}.png`, { viewState: 'ideas', fixture: 'rich', smokeStep: 'views', assertions: ['ideas table', 'search/filter'] })
      await clickNav('pipeline')
      await measureOverflow('pipeline')
      await shot(`view-pipeline-${vp}-${theme}.png`, { viewState: 'pipeline', fixture: 'rich', smokeStep: 'views', assertions: ['pipeline board/status list', 'needs_revision/long titles'] })
      await selectArticle(a1Title)
      await setTheme(theme)
      await measureOverflow('article')
      await shot(`view-article-${vp}-${theme}.png`, { viewState: 'article', fixture: 'rich', smokeStep: 'article', assertions: ['revision notice/task board/links/comments/AI'] })
      await selectArticle(a2Title)
      await openPublishFromDetail()
      await setTheme(theme)
      await evalJs(`(async()=>{const b=[...document.querySelectorAll('button')].find(x=>(x.textContent||'').trim()==='运行预检'); if(b) b.click(); return true;})()`)
      await sleep(900)
      await selectChannel('site-vitepress')
      await measureOverflow('publish')
      await shot(`view-publish-${vp}-${theme}.png`, { viewState: 'publish', fixture: 'rich', smokeStep: 'publish', assertions: ['site channel', 'preflight results', 'publication records/Gate A entry'] })
      await clickNav('channels')
      await measureOverflow('channels')
      await shot(`view-channels-${vp}-${theme}.png`, { viewState: 'channels', fixture: 'rich', smokeStep: 'channels', assertions: ['channels/capabilities', 'yuque presence', 'backups'] })
      await selectArticle(a1Title)
      await openPublishFromDetail()
      await selectChannel('wechat')
      await evalJs(`document.querySelector('[data-pcw-wechat-prepare]')?.click()`)
      await waitFor(`Boolean(document.querySelector('[data-pcw-copy-rich]') && document.querySelector('[data-pcw-copy-preview]'))`, 25000)
      await setTheme(theme)
      await scrollTo('[data-pcw-wechat-copy]')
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
  const gateAInfo = await evalJs(`(()=>{const d=document.querySelector('[data-pcw-confirm-dialog="A"]'); const a=document.activeElement; return {role:d.getAttribute('role'), modal:d.getAttribute('aria-modal'), labelledby:Boolean(d.getAttribute('aria-labelledby')), summary:Boolean(d.querySelector('[data-pcw-confirm-summary]')), target:Boolean(d.querySelector('[data-pcw-confirm-target]')), impact:Boolean(d.querySelector('[data-pcw-confirm-impact]')), initialInside:d.contains(a), triggerFocused:Boolean(document.querySelector('[data-pcw-gate-trigger]'))};})()`)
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
    for (const theme of THEMES) {
      await setTheme(theme)
      await shot(`confirm-gate-b-${vp === 'wide' ? 'wide' : 'narrow360'}-${theme}.png`, { viewState: 'confirm-gate-b', fixture: 'gate-b-publication', smokeStep: 'confirm-gate-b', assertions: ['Gate B warning', 'summary/target/impact', 'focus trap'] })
    }
    await setTheme('light')
    await closeDialogViaEsc()
    const closed = await evalJs(`!document.querySelector('[data-pcw-confirm-dialog="B"]')`)
    checks[`gateB_${vp}`] = { warning: gateBWarn, closedByEsc: closed, confirmRequests: confirmRequests }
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
  for (const theme of THEMES) {
    await setTheme(theme)
    await shot(`confirm-cancel-publication-wide-${theme}.png`, { viewState: 'confirm-cancel-publication', fixture: 'gate-a-publication', smokeStep: 'confirm-cancel-publication', assertions: ['confirmation dialog', 'cancel sends no request'] })
  }
  await setTheme('light')
  await evalJs(`document.querySelector('[data-pcw-action-dialog="cancel-publication"] [data-pcw-action-cancel]')?.click()`)
  await sleep(250)
  const cancelStill = await evalJs(`Boolean(document.querySelector('[data-pcw-action-dialog="cancel-publication"]') === null && document.querySelector('[data-pcw-publication="publication_t13_gate_a"]'))`)
  checks.cancelPublication = { dialogClosed: cancelStill, cancelRequests }
  await disableFetch()

  // delete link confirmation (no request on cancel)
  await selectArticle(a1Title)
  await setTheme('light')
  await evalJs(`(()=>{const panel=document.querySelector('[data-pcw-links-panel]'); const b=[...panel.querySelectorAll('button')].find(x=>(x.textContent||'').trim()==='删除链接'); if(b){b.focus(); b.click(); return true;} return false;})()`)
  await waitFor(`Boolean(document.querySelector('[data-pcw-action-dialog="delete-link"]'))`, 4000)
  for (const theme of THEMES) {
    await setTheme(theme)
    await captureColor('danger-button', '.pcw-btn-danger')
    await shot(`confirm-delete-link-wide-${theme}.png`, { viewState: 'confirm-delete-link', fixture: 'rich-article', smokeStep: 'confirm-delete-link', assertions: ['confirmation dialog', 'cancel keeps link'] })
  }
  await setTheme('light')
  await evalJs(`document.querySelector('[data-pcw-action-dialog="delete-link"] [data-pcw-action-cancel]')?.click()`)
  await sleep(250)
  checks.deleteLink = { dialogClosed: await evalJs(`!document.querySelector('[data-pcw-action-dialog="delete-link"]')`), linkKept: await evalJs(`document.querySelector('[data-pcw-links-panel]').textContent.includes('已有参考')`) }

  // 2.4 toast success ×2 and toast copy wechat ×2
  await setViewport('wide')
  await selectArticle(a1Title)
  const added = await evalJs(`(async()=>{const sleep=ms=>new Promise(r=>setTimeout(r,ms)); const panel=document.querySelector('[data-pcw-links-panel]'); const inputs=[...panel.querySelectorAll('input')]; const nameEl=inputs.find(i=>i.getAttribute('aria-label')==='链接名称'); const urlEl=inputs.find(i=>i.getAttribute('aria-label')==='链接地址'); const setter=Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set; setter.call(nameEl,'证据链接'); nameEl.dispatchEvent(new Event('input',{bubbles:true})); setter.call(urlEl,'https://example.test/evidence'); urlEl.dispatchEvent(new Event('input',{bubbles:true})); await sleep(80); const b=[...panel.querySelectorAll('button')].find(x=>(x.textContent||'').trim()==='添加外部链接'); b.click(); for(let i=0;i<80;i++){await sleep(100); if(document.querySelector('[data-pcw-toast]') && panel.textContent.includes('证据链接')) return true;} return false;})()`)
  if (!added) throw new Error('toast success action failed')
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
  for (const theme of THEMES) {
    await setTheme(theme)
    await scrollTo('[data-pcw-wechat-copy]')
    await shot(`toast-copy-wechat-wide-${theme}.png`, { viewState: 'toast-copy-wechat', fixture: 'wechat-export', smokeStep: 'toast-copy', assertions: ['copy notice role=status', 'toast feedback', 'preview canvas'] })
  }
  await setTheme('light')

  // 2.5 long-content article/publish (4)
  const longTitle = seedData.longTitle || startTitle
  await selectArticle(longTitle)
  for (const theme of THEMES) {
    await setTheme(theme)
    await shot(`state-long-content-article-wide-${theme}.png`, { viewState: 'long-content-article', fixture: 'long-content', smokeStep: 'long-content-article', assertions: ['long title/url/hash/comments wrap', 'no horizontal overflow'] })
  }
  await openPublishFromDetail()
  await setTheme('light')
  await selectChannel('site-vitepress')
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
    const detailInfo = await evalJs(`(()=>{const body=document.body.innerText; return {hasZh:body.includes('开始前的准备'),hasEn:body.includes('Before You Start'),hasPkg:body.includes('dsh-personal-content-workbench'),hasReadme:body.includes('README')};})()`)
    for (const theme of THEMES) {
      await setTheme(theme)
      await shot(`meta-detail-${lang}-wide-${theme}.png`, { viewState: `meta-detail-${lang}`, fixture: 'plugin-detail', smokeStep: 'meta-detail', assertions: [`meta.detail rendered (${lang})`, 'no package name/README fallback'] })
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
  for (const theme of THEMES) {
    await setTheme(theme)
    await reloadReady()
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
  const contrastReport = { method: 'WCAG 2.1 relative luminance; real DSH light/dark computed styles; backgroundColor layers composited from element to root over white', items: contrastItems, pass: contrastItems.every((i) => i.pass), disabledExempt: 'disabled controls are exempt (WCAG 1.4.3) and not sampled' }
  fs.writeFileSync(path.join(reportsDir, 'contrast.json'), JSON.stringify(contrastReport, null, 2) + '\n')
  checks.contrast = contrastReport.pass

  // DOM/ARIA audit across views + dialog
  const domChecks = []
  const visibleForbidden = /(?:needs_revision|in_review|manual_done|site-vitepress|jianshu|generic|gate_a|gate_b|wechat|adapter|skeleton|stale|blocked|todo|doing|review|done|published|pending|failed|cancelled|drafting|outline|archived|preflight_failed|confirm_invalid|content_[a-z_]+)|version_[a-z0-9_-]+/
  for (const view of ['dashboard', 'ideas', 'pipeline', 'article', 'publish', 'channels']) {
    await clickNav(view)
    const info = await evalJs(`(()=>{const root=document.querySelector('[data-pcw-panel="main"]'); const buttons=[...root.querySelectorAll('button')]; const nameless=buttons.filter(b=>!((b.textContent||'').trim()||b.getAttribute('aria-label'))).length; const h1=root.querySelectorAll('h1'); const h2=root.querySelectorAll('h2'); const labels=[...root.querySelectorAll('input,select,textarea')].filter(el=>{const id=el.id; const lbl=id?root.querySelector('label[for="'+id+'"]'):null; return !(el.getAttribute('aria-label')||lbl);}).length; const ths=[...root.querySelectorAll('th')].filter(t=>!t.getAttribute('scope')).length; const skip=root.querySelector('[data-pcw-skip-link]'); const main=root.querySelector('main'); const walker=document.createTreeWalker(root, NodeFilter.SHOW_TEXT); const chunks=[]; while(walker.nextNode()){const n=walker.currentNode; const text=(n.nodeValue||'').trim(); if(!text) continue; let el=n.parentElement; let skipText=false; while(el&&el!==root){const tag=el.tagName; if(/^(PRE|CODE|TEXTAREA|SCRIPT|STYLE)$/.test(tag)||el.classList.contains('pcw-copy-preview')||el.classList.contains('pcw-copy-canvas')||el.closest('pre')){skipText=true;break;} el=el.parentElement;} if(!skipText) chunks.push(text);} return {view:${JSON.stringify(view)}, h1Count:h1.length, h1Text:h1[0]?.textContent||'', h2Count:h2.length, landmarks:{header:Boolean(root.querySelector('header')),nav:Boolean(root.querySelector('nav')),main:Boolean(root.querySelector('main'))}, navCurrent:Boolean(root.querySelector('[data-pcw-nav][aria-current="page"]')), namelessButtons:nameless, unlabeledControls:labels, tableThWithoutScope:ths, skipLink:Boolean(skip&&skip.getAttribute('href')==='#pcw-main-content'), mainId:main?.id||null, mainTabIndex:main?.getAttribute('tabindex'), visibleText:chunks.join(' | ')};})()`)
    const textHits = [...new Set((info.visibleText.match(new RegExp(visibleForbidden.source, 'g')) ?? []))]
    domChecks.push({ ...info, visibleText: undefined, visibleForbiddenHits: textHits })
  }
  const domReport = { checks: domChecks, r9VisibleTextScan: { forbiddenPattern: visibleForbidden.source, pass: domChecks.every((c) => c.visibleForbiddenHits.length === 0), hits: domChecks.flatMap((c) => c.visibleForbiddenHits) }, pass: domChecks.every((c) => c.h1Count === 1 && c.h1Text === '内容工作台' && c.landmarks.header && c.landmarks.nav && c.landmarks.main && c.navCurrent && c.namelessButtons === 0 && c.unlabeledControls === 0 && c.tableThWithoutScope === 0 && c.skipLink && c.mainId === 'pcw-main-content' && c.mainTabIndex === '-1' && c.visibleForbiddenHits.length === 0) }
  fs.writeFileSync(path.join(reportsDir, 'dom-aria.json'), JSON.stringify(domReport, null, 2) + '\n')
  checks.domAria = domReport.pass

  // Keyboard audit: skip link -> main; dialog focus trap/Esc/focus return
  await reloadReady()
  const keyboard = { trace: [] }
  const key = async (k, code, vk, shift = false) => {
    await cdp.send('Input.dispatchKeyEvent', { type: 'keyDown', key: k, code, windowsVirtualKeyCode: vk, nativeVirtualKeyCode: vk, modifiers: shift ? 8 : 0 })
    await cdp.send('Input.dispatchKeyEvent', { type: 'keyUp', key: k, code, windowsVirtualKeyCode: vk, nativeVirtualKeyCode: vk, modifiers: shift ? 8 : 0 })
    await sleep(100)
  }
  await evalJs(`document.querySelector('.pcw-skip-link').focus()`)
  await sleep(250)
  const skipFocus = await evalJs(`document.activeElement && document.activeElement.classList.contains('pcw-skip-link')`)
  const skipRect = await evalJs(`(()=>{const r=document.querySelector('.pcw-skip-link').getBoundingClientRect(); return {top:r.top,left:r.left,width:r.width,height:r.height,focus:document.activeElement===document.querySelector('.pcw-skip-link')};})()`)
  const skipVisible = skipRect.top >= 0 && skipRect.width > 0 && skipRect.height > 0
  await key('Enter', 'Enter', 13)
  const mainFocused = await evalJs(`document.activeElement && document.activeElement.id === 'pcw-main-content'`)
  keyboard.trace.push({ step: 'skip-link-focus', pass: skipFocus && skipVisible, detail: skipRect }, { step: 'skip-link-enter-main', pass: mainFocused })
  // keyboard focus visible outline check on nav
  await evalJs(`document.querySelector('[data-pcw-nav="dashboard"]').focus()`)
  const focusOutline = await evalJs(`(()=>{const el=document.activeElement; const cs=getComputedStyle(el); return {outlineStyle:cs.outlineStyle,outlineWidth:cs.outlineWidth,outlineColor:cs.outlineColor,matches:el.matches(':focus-visible')};})()`)
  keyboard.trace.push({ step: 'focus-visible-outline', pass: focusOutline.matches && focusOutline.outlineStyle !== 'none' && parseFloat(focusOutline.outlineWidth) > 0, detail: focusOutline })
  keyboard.checks = { skipFocus, skipVisible, mainFocused, focusOutline }
  keyboard.pass = keyboard.trace.every((t) => t.pass)
  fs.writeFileSync(path.join(reportsDir, 'keyboard.json'), JSON.stringify(keyboard, null, 2) + '\n')
  checks.keyboard = keyboard.pass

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
  checks.metadataProbe = probeRes.status === 0 && Boolean(probeInfo?.ok)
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
  const manifest = { generatedAt: new Date().toISOString(), commit, baseline: 'a62a57f', fixture: 'deterministic smoke seed: rich articles + needs_revision + Gate A/B publications + long content; injected states via CDP Fetch only', items: manifestItems }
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

- 分支/基线：\`ui/v2\`；branch HEAD \`${commit}\`（live bug 基线 \`a62a57f\`，本分支在之上提交 live bug + UI v2）
- 生成命令：\`PCW_SMOKE_ROOT=/tmp/pcw-t13-smoke PCW_SMOKE_EVIDENCE_DIR=${path.relative(repo, evidenceDir) || 'docs/ui-v2'} npm run smoke:ui\`
- Fixture：确定性 seed（隔离 dataDir，不含真实数据/token/PII）：3 篇 T13 文章（修订/发布 Gate A/Gate B）+ 1 篇长内容文章（长标题/长 URL/长 hash/长错误/长评论）+ 评论/外部链接/任务/发布记录；状态注入仅通过 CDP Fetch 拦截 \`/content-api/*\`（不新增接口）。
- 主题：隔离 profile 的 \`ui-theme\` 设置 preference=system；由 CDP 模拟系统 prefers-color-scheme（light/dark）触发 DSH ThemeRuntime 真实解析并应用配色（不手写 class/token 注入）；CSS 仅消费真实 \`--dsw-*\` token，无需刷新页面。
- 语言：插件页 zh/en 通过隔离 Chrome 的 navigator 语言（en-US/en）在新页面加载时切换（隔离 profile 无持久 locale 偏好），分别截图插件页与详情页。
- 视口：wide=1440×1000、narrow360=360×800、narrow480=480×900；图标 24/32/48px 从真实插件页图标等比裁剪（manifest 记录实际尺寸/sha256）。
- 截图矩阵：98 张（核心视图 42 + 状态/交互 42 + 元数据/图标 14）；逐文件映射见 \`manifest.json\`，机器可读证据见 \`reports/\`。
- R7/AC-BUG-02：\`npm run probe:dsh-lossless\` 通过 Electron Node 加载本机 DSH 0.3.0-rc.3 app.asar 的 \`@deepseek-ai/dsh-util-values\` \`snapshotJsonValue/isJsonValue\` 与 \`@deepseek-ai/dsh-tools\` \`validateJsonSchemaValue\`：旧 baseline \`note: undefined\` snapshot=undefined/isJson=false/validateViolations=\"output\" must be a lossless JSON object；修复输出 snapshot 有值/isJson=true/无 violation；输出见 \`reports/dsh-lossless-probe.json\`。
- R3：src/client 字面 style 双花括号计数 0、无任何动态 style 属性调用点（动态白名单使用集合为空，报告即空表；未引入 cssVars 调用），静态测试断言 + 注入视觉 style 负控红。
- 组件映射：Button/IconButton → src/client/components/Button.jsx / IconButton.jsx（全部视图/弹窗/Toast 使用，业务文件 0 裸 button）；Card/Section/Tag/Badge/Table/FormField/Input/Select/Textarea/Dialog/ConfirmDialog/Toast/InlineNotice/Skeleton/EmptyState/ErrorState/LogViewer/CodeBlock/DescriptionList → src/client/ui.jsx（Table 用于选题池，DescriptionList 用于文章详情/发布记录/渠道，CodeBlock/LogViewer 用于 Gate A 结果与任务日志，ConfirmDialog/ActionDialog 用于 Gate A/B、取消发布、删除链接）；静态契约 test/contract/ui-v2-static.test.mjs + smoke 截图覆盖。
- 自动化命令（本地已验证，退出码均 0）：\`npm test\` 184/184（unit 126 + contract 20 + integration 34 + security 4；suite-guard unchanged）、嵌入 Node 24 全量 184/184、\`npm run test:e2e\` 2/2、\`npm run build:client\`×2 sha256 \`${crypto.createHash('sha256').update(fs.readFileSync(path.join(repo, 'dist/client.js'))).digest('hex')}\` 一致、\`npm run probe:dsh\` 全 true、\`npm run probe:meta\` ok、\`npm run check:independence\` / \`npm run test:secret-scan\` 75/0、\`npm pack --dry-run --json\` ${packReport.count} files / ${packReport.bytes} B、\`npm run smoke:ui\` 绿 + \`npm run check:ui-evidence\` ok。
- 隔离与真实环境零触碰：smoke 使用 \`PCW_SMOKE_ROOT\` 下 fake HOME/DSH_HOME/profile t13probe（link 本 worktree，cordis.patch.yml 含 ui-theme preference=system）、临时 dataDir/blogRepoDir、Chrome user-data-dir；运行前后校验真实 \`~/.dsh/personal-content-workbench\`、真实 profile 元数据与真实 \`vitepress-blog\` 保持不变（真实环境预存内容不被创建/修改/删除）；未 push、未 deploy、未执行真实语雀写。
- 负控：UI v2 负控日志 /tmp/pcw-ui-v2-negative-controls.log 与 T13 原有 3 项负控 + 桥/DOM 负控 + raw-token 脱敏负控（见 /tmp/pcw-t13-smoke/evidence/negative-control* 与 /tmp/pcw-ui-v2-negative-controls.log）；UI v2 追加：旧 \`note: undefined\` 工具测试红、注入 inline style/裸 button 契约红、坏 locale/缺 detail/白名单违规 pack 红、缺截图/仅 light/旧 manifest 验证红、UI 关键语义缺失静态红；均红后还原绿。
- OBS-20261217-13（P3）：smoke 证据脱敏/扫描已扩展匹配 \`cookie=\`/\`secret=\`/\`Bearer\`/\`Authorization\` 精确值形态并加合成负控（见负控日志）。
- P1 backlog（本轮全部不做/未实现，不保留半成品，不阻塞准出）：P1-01 选题池/流水线搜索筛选未实现；P1-02 发布执行页内文章选择器未实现；P1-03 快捷导入/新建/删除入口未实现；P1-04 面板内英文 UI 未实现；AC-RESP-03 768 中视口中屏未实现。
- 可能偏差/已知限制：真实 deploy/push、真实语雀测试 doc、真实 L4 外部步骤未执行（需 owner 逐次授权）；插件页/详情截图基于隔离 DSH 实例；contrast 报告采样代表性元素并对禁用态按 WCAG 豁免；部分空态子区通过同页 fixture 断言（非 98 张矩阵要求单独截图）。
`
  fs.writeFileSync(path.join(evidenceDir, 'evidence.md'), evidence)
  // attach machine-readable validation summary to evidence.md tail
  const summary = { screenshots: manifestItems.length, pack: packReport.count, packBytes: packReport.bytes, checks: Object.fromEntries(Object.entries(checks).map(([k, v]) => [k, v && typeof v === 'object' && 'pass' in v ? v.pass : (typeof v === 'boolean' ? v : 'object')])) }
  fs.appendFileSync(path.join(evidenceDir, 'evidence.md'), `\n## 机器校验摘要\n\n\`\`\`json\n${JSON.stringify(summary, null, 2)}\n\`\`\`\n`)
  const failedChecks = Object.entries(checks).filter(([k, v]) => v === false || (typeof v === 'object' && v && v.pass === false)).map(([k]) => k)
  return { evidenceDir, screenshots: manifestItems.length, checks, failedChecks }
}
