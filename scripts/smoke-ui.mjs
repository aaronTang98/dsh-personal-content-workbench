// T13 real-browser smoke: isolated DSH_HOME/profile + temp dataDir + headless Chrome CDP.
// Covers: sidebar->6 views, ArticleDetail (needs_revision/revise task board/links add+delete/AI assist),
// PublishRun (manual-export+mark-published, WechatCopyPage copy/preview, Gate A/B entries).
// Never touches real ~/.dsh/profile/data/vitepress-blog; evidence under /tmp/pcw-t13-smoke.
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import net from 'node:net'
import { spawn, spawnSync } from 'node:child_process'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { captureUiV2Evidence } from './ui-v2-evidence.mjs'
import { redactSensitive, findSensitiveLeak } from './smoke-redact.mjs'

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const ROOT = process.env.PCW_SMOKE_ROOT || '/tmp/pcw-t13-smoke'
const DSH_BIN = '/Applications/DeepSeek Harness.app/Contents/Resources/runtime/cli/bin/dsh'
const CHROME = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const bad = (root) => path.extname(root).toLowerCase() === '.docx'
const redactRaw = (text) => redactSensitive(text)
const leaks = (text) => Boolean(findSensitiveLeak(text))

function freePort() {
  return new Promise((resolve, reject) => {
    const srv = net.createServer()
    srv.listen(0, '127.0.0.1', () => { const { port } = srv.address(); srv.close(() => resolve(port)) })
    srv.on('error', reject)
  })
}
function realEnvFacts() {
  const prod = path.join(os.homedir(), '.dsh', 'personal-content-workbench')
  const prof = path.join(os.homedir(), '.dsh', 'profiles', 'desktop', 'cordis.patch.yml')
  let profMeta = 'absent'
  try { const st = fs.statSync(prof); profMeta = `${st.mtimeMs}:${st.size}` } catch { /* absent */ }
  return { prodExists: fs.existsSync(prod), profMeta }
}
function parseJsonSafe(value, fallback = null) { try { return JSON.parse(value) } catch { return fallback } }

async function seed(dataDir, blogRepoDir) {
  process.env.NODE_ENV = 'test'
  const { createWorkbench } = await import(pathToFileURL(path.join(REPO, 'src/host/app.js')).href)
  const FIXED_NOW = 1766025600000
  const wb = createWorkbench({ config: { dataDir, blogRepoDir, siteBaseUrl: 'https://example.test' }, clock: { now: () => FIXED_NOW, nowIso: () => new Date(FIXED_NOW).toISOString() } })
  await wb.ready
  const s = wb.services
  const actor = { type: 'ui', id: 'ui:local' }
  const now = 1766025600000
  const gitSmoke = (args) => spawnSync('git', args, { cwd: blogRepoDir, encoding: 'utf8' })
  gitSmoke(['init'])
  gitSmoke(['config', 'user.email', 'smoke@example.test'])
  gitSmoke(['config', 'user.name', 'Smoke Fixture'])
  if (!fs.existsSync(path.join(blogRepoDir, 'docs-topic-placeholder.txt'))) fs.writeFileSync(path.join(blogRepoDir, 'docs-topic-placeholder.txt'), 'ui v2 smoke\n')
  gitSmoke(['add', 'docs-topic-placeholder.txt'])
  gitSmoke(['commit', '-m', 'smoke fixture initial commit', '-q'])
  const repoHead = gitSmoke(['rev-parse', 'HEAD']).stdout.trim()
  const mkArticle = async (title, slug, docId, body) => {
    const idea = s.ideas.create({ title: `${title} 选题`, angle: 'browser smoke' }, { actor })
    const article = s.articles.create({ title, slug, yuqueDocId: docId, ideaId: idea.id }, { actor })
    await s.versions.refresh({ articleId: article.id, fetchDocument: async () => ({ title, body, updated_at: '2026-12-16T08:00:00.000Z' }), actor })
    return { idea, article: s.articles.get(article.id) }
  }
  const body1 = '---\nblog: true\nstatus: ready\ntopic: AI 研发实践\ndate: 2026-12-16\ndescription: 浏览器冒烟摘要\n---\n\n# T13 浏览器修订文章\n\n正文第一段：浏览器端到端冒烟。\n'
  const body2 = body1.replace('正文第一段：浏览器端到端冒烟。', '正文第二段：修订后的内容。')
  const a1 = await mkArticle('T13 浏览器修订文章', 't13-ui-1', '295429590', body1)
  const v1 = s.versions.listCurrent ? s.versions.listCurrent(a1.article.id) : s.versions.getCurrent(a1.article.id)
  const r1 = await s.versions.refresh({ articleId: a1.article.id, fetchDocument: async () => ({ title: a1.article.title, body: body1, updated_at: '2026-12-16T08:00:00.000Z' }), actor }).catch(() => null)
  const firstVersion = s.versions.getCurrent(a1.article.id)
  for (const to of ['outline', 'drafting', 'in_review', 'ready', 'publishing', 'published']) {
    try { await s.articles.updateStatus(a1.article.id, { to, reason: 'smoke' }, { actor }) } catch { /* best effort */ }
  }
  const r2 = await s.versions.refresh({ articleId: a1.article.id, fetchDocument: async () => ({ title: a1.article.title, body: body2, updated_at: '2026-12-16T09:00:00.000Z' }), actor }).catch(() => null)
  const secondVersion = s.versions.getCurrent(a1.article.id)
  const cur1 = s.articles.get(a1.article.id)
  if (cur1.status !== 'needs_revision') {
    try { await s.articles.updateStatus(a1.article.id, { to: 'needs_revision', reason: 'smoke' }, { actor }) } catch {
      s.db.run("UPDATE articles SET status = 'needs_revision', revision = revision + 1, updated_at = ? WHERE id = ?", now, a1.article.id)
    }
  }
  s.tasks.create({ type: 'revise', articleId: a1.article.id, title: '修订 T13 浏览器文章', status: 'todo', fromVersionId: firstVersion.id, relatedVersionId: secondVersion.id, channelIds: ['jianshu', 'site-vitepress'], checklist: ['核对最新版本', '更新受影响渠道'] }, { actor })
  s.links.add({ entityType: 'article', entityId: a1.article.id, kind: 'external', label: '已有参考', url: 'https://example.test/ref' }, { actor })
  s.comments.create({ entityType: 'article', entityId: a1.article.id, body: '浏览器冒烟评论：检查修订说明与外部链接。' }, { actor })
  s.db.run('UPDATE articles SET canonical_url = ? WHERE id = ?', 'https://example.test/articles/' + 'long-canonical-segment-'.repeat(16), a1.article.id)

  const mkReady = async (title, slug, docId, body) => {
    const x = await mkArticle(title, slug, docId, body)
    for (const to of ['outline', 'drafting', 'in_review', 'ready']) {
      try { await s.articles.updateStatus(x.article.id, { to, reason: 'smoke' }, { actor }) } catch { /* best effort */ }
    }
    return { ...x, article: s.articles.get(x.article.id), version: s.versions.getCurrent(x.article.id) }
  }
  const a2 = await mkReady('T13 浏览器发布文章', 't13-ui-2', '295429591', '---\nblog: true\nstatus: ready\ntopic: AI 研发实践\ndate: 2026-12-16\n---\n\n# T13 浏览器发布文章\n\n正文。\n')
  const previewJob = s.queue.enqueue({
    type: 'site.preview_build',
    payload: { articleId: a2.article.id, versionId: a2.version.id, contentHash: a2.version.contentHash, channelId: 'site-vitepress' },
    articleId: a2.article.id, channelId: 'site-vitepress', actor,
    handler: async () => ({ summary: { preview: true, versionId: a2.version.id, contentHash: a2.version.contentHash, repoHeadBefore: repoHead, repoDirtyBefore: false, repoStatusBefore: [] } }),
  })
  await s.queue.waitForJob(previewJob.id)
  s.db.run("INSERT INTO publications (id, article_id, version_id, channel_id, status, idempotency_key, attempt_no, meta_json, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?,?,?)",
    'publication_t13_gate_a', a2.article.id, a2.version.id, 'site-vitepress', 'pending', `${a2.article.id}:${a2.version.contentHash}:site-vitepress`, 1, '{}', now, now)
  const a3 = await mkReady('T13 浏览器发布文章B', 't13-ui-3', '295429592', '---\nblog: true\nstatus: ready\ntopic: AI 研发实践\ndate: 2026-12-16\n---\n\n# T13 浏览器发布文章B\n\n正文。\n')
  const gateAResult = { contentHash: a3.version.contentHash, commitBefore: null, commitAfter: null, changedFiles: [], artifactPaths: [], review: { ok: true } }
  s.db.run("INSERT INTO publications (id, article_id, version_id, channel_id, status, idempotency_key, attempt_no, gate_a_confirm_by, gate_a_confirmed_at, gate_a_result_json, meta_json, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)",
    'publication_t13_gate_b', a3.article.id, a3.version.id, 'site-vitepress', 'pending', `${a3.article.id}:${a3.version.contentHash}:site-vitepress`, 1, 'ui:local', now, JSON.stringify(gateAResult), '{}', now, now)
  const aLong = await mkReady('长篇内容可读性验证文章：' + '用于检查长标题与长摘要自动换行与溢出控制'.repeat(5), 'ui-v2-long', '295429593', '---\nblog: true\nstatus: ready\ntopic: 长内容\ndate: 2026-12-16\n---\n\n# 长篇内容可读性验证\n\n' + '这是用于验证长内容排版的正文段落。'.repeat(80) + '\n')
  s.links.add({ entityType: 'article', entityId: aLong.article.id, kind: 'external', label: '长链接参考', url: 'https://example.test/' + 'long-path-segment-'.repeat(24) }, { actor })
  s.comments.create({ entityType: 'article', entityId: aLong.article.id, body: '很长的评论：' + '需要检查评论长文本自动换行与可读性。'.repeat(20) }, { actor })
  s.tasks.create({ type: 'revise', articleId: aLong.article.id, title: aLong.article.title, status: 'blocked', blockedReason: '等待外部确认：' + '阻塞原因说明'.repeat(20), fromVersionId: aLong.version.id, relatedVersionId: aLong.version.id, channelIds: ['jianshu', 'site-vitepress'] }, { actor })
  const longTargetUrl = 'https://example.test/' + 'very-long-target-url-segment-'.repeat(24)
  const longSha = 'a'.repeat(64)
  const longError = '很长的错误摘要：' + '请检查外部发布结果与日志。'.repeat(30)
  s.db.run("INSERT INTO publications (id, article_id, version_id, channel_id, status, idempotency_key, attempt_no, target_url, deploy_sha, error, meta_json, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)", 'publication_ui2_long', aLong.article.id, aLong.version.id, 'site-vitepress', 'failed', `${aLong.article.id}:${aLong.version.contentHash}:site-vitepress`, 1, longTargetUrl, longSha, longError, '{}', now, now)
  s.db.run("UPDATE publications SET outcome_unknown = 1 WHERE id = 'publication_ui2_long'")
  return { a1: a1.article.id, a2: a2.article.id, a3: a3.article.id, aLong: aLong.article.id, longTitle: aLong.article.title }
}

class CDP {
  constructor(wsUrl) { this.wsUrl = wsUrl; this.id = 0; this.pending = new Map(); this.onEvent = null }
  async connect() {
    this.ws = new WebSocket(this.wsUrl)
    await new Promise((resolve, reject) => {
      this.ws.onopen = resolve
      this.ws.onerror = (e) => reject(new Error(`ws error: ${e?.message ?? 'unknown'}`))
    })
    this.ws.onmessage = (event) => {
      const msg = JSON.parse(typeof event.data === 'string' ? event.data : Buffer.from(event.data).toString('utf8'))
      if (msg.id && this.pending.has(msg.id)) {
        const { resolve, reject } = this.pending.get(msg.id)
        this.pending.delete(msg.id)
        if (msg.error) reject(new Error(msg.error.message || JSON.stringify(msg.error)))
        else resolve(msg.result)
        return
      }
      if (msg.method && typeof this.onEvent === 'function') this.onEvent(msg)
    }
  }
  send(method, params = {}) {
    const id = ++this.id
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject })
      this.ws.send(JSON.stringify({ id, method, params }))
      setTimeout(() => { if (this.pending.has(id)) { this.pending.delete(id); reject(new Error(`CDP timeout ${method}`)) } }, 45000)
    })
  }
  async evaluate(expression) {
    let res
    try { res = await this.send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true }) } catch (error) { throw new Error(`eval error: ${error.message} | expr=${String(expression).slice(0,220)}`) }
    if (res.exceptionDetails) throw new Error(`eval error: ${res.exceptionDetails.exception?.description || res.exceptionDetails.text || JSON.stringify(res.exceptionDetails)} | expr=${String(expression).slice(0,160)}`)
    return res.result?.value
  }
  async screenshot(file, clip) {
    const res = await this.send('Page.captureScreenshot', { format: 'png', ...(clip ? { clip: { ...clip, scale: clip.scale ?? 1 } } : {}) })
    fs.mkdirSync(path.dirname(file), { recursive: true })
    fs.writeFileSync(file, Buffer.from(res.data, 'base64'))
  }
}

async function freezeFixtureTimes(dataDir) {
  const FIXED_ISO = '2026-12-18T00:00:00.000Z'
  const dbPath = path.join(dataDir, 'workbench.db')
  if (fs.existsSync(dbPath)) {
    const { DatabaseSync } = await import('node:sqlite')
    const db = new DatabaseSync(dbPath)
    try {
      db.exec('PRAGMA busy_timeout = 4000')
      const tables = db.prepare("SELECT name FROM sqlite_master WHERE type='table'").all().map((r) => r.name)
      for (const table of tables) {
        if (!/^[a-z_]+$/.test(table)) continue
        const cols = db.prepare(`PRAGMA table_info(${table})`).all().map((r) => r.name)
        for (const col of ['created_at', 'updated_at', 'started_at', 'finished_at']) {
          if (!cols.includes(col)) continue
          if (table === 'confirmations') continue
          db.prepare(`UPDATE ${table} SET ${col} = ? WHERE ${col} IS NOT NULL`).run(FIXED_ISO)
        }
      }
    } finally { db.close() }
  }
  const snapDir = path.join(dataDir, 'snapshots')
  if (fs.existsSync(snapDir)) {
    for (const name of fs.readdirSync(snapDir)) {
      if (!name.endsWith('.json')) continue
      const full = path.join(snapDir, name)
      try {
        const obj = JSON.parse(fs.readFileSync(full, 'utf8'))
        if (obj && typeof obj === 'object' && 'created_at' in obj) {
          obj.created_at = FIXED_ISO
          fs.writeFileSync(full, JSON.stringify(obj, null, 2) + '\n')
        }
      } catch { /* ignore */ }
    }
  }
}

async function main() {
  const realBefore = realEnvFacts()
  const preservedEvidence = {}
  try {
    const evDir = path.join(ROOT, 'evidence')
    if (fs.existsSync(evDir)) {
      for (const entry of fs.readdirSync(evDir, { withFileTypes: true })) {
        if (!entry.isFile()) continue
        preservedEvidence[entry.name] = redactRaw(fs.readFileSync(path.join(evDir, entry.name), 'utf8'))
      }
    }
  } catch { /* ignore */ }
  fs.rmSync(ROOT, { recursive: true, force: true })
  const dataDir = path.join(ROOT, 'data')
  const blogRepoDir = path.join(ROOT, 'blog')
  const fakeHome = path.join(ROOT, 'home')
  const dshHome = path.join(ROOT, 'dshhome')
  const profileDir = path.join(dshHome, 'profiles', 't13probe')
  const screenshotDir = path.join(ROOT, 'screenshots')
  for (const d of [fakeHome, profileDir, path.join(blogRepoDir, 'scripts'), path.join(blogRepoDir, 'node_modules'), screenshotDir]) fs.mkdirSync(d, { recursive: true })
  fs.mkdirSync(path.join(profileDir, 'node_modules'), { recursive: true })
  fs.symlinkSync(REPO, path.join(profileDir, 'node_modules', 'dsh-personal-content-workbench'), 'dir')
  fs.writeFileSync(path.join(profileDir, 'package.json'), JSON.stringify({
    name: 'dsh-profile-t13probe', private: true,
    dependencies: { 'dsh-personal-content-workbench': `link:${REPO}` },
    dsh: { profile: { bundles: ['@deepseek-ai/dsh-base', '@deepseek-ai/dsh-web-app', 'dsh-personal-content-workbench'] } },
  }, null, 2) + '\n')
  fs.writeFileSync(path.join(profileDir, 'cordis.yml'), '[]\n')
  fs.writeFileSync(path.join(profileDir, 'pnpm-workspace.yaml'), 'packages:\n  - .\nnodeLinker: hoisted\nautoInstallPeers: false\n')
  fs.writeFileSync(path.join(profileDir, 'cordis.patch.yml'), `- id: personal-content-workbench\n  name: 'dsh-personal-content-workbench'\n  config:\n    dataDir: '${dataDir}'\n    blogRepoDir: '${blogRepoDir}'\n    siteBaseUrl: 'https://example.test'\n    yuque:\n      legacyTokenFile: '${path.join(ROOT, 'legacy-token-absent')}'\n- id: ui-theme\n  name: '@deepseek-ai/dsh-client-ui-theme'\n  config:\n    preference: system\n`)
  fs.writeFileSync(path.join(blogRepoDir, 'docs-topic-placeholder.txt'), 't13 browser smoke\n')
  const seeded = await seed(dataDir, blogRepoDir)
  fs.writeFileSync(path.join(ROOT, 'seed.json'), JSON.stringify(seeded, null, 2) + '\n')

  const dshLog = path.join(ROOT, 'dsh-raw.log')
  const dshOut = fs.openSync(dshLog, 'w')
  const dsh = spawn(DSH_BIN, ['--profile', 't13probe', '--port', '0', '--no-open'], {
    cwd: ROOT, env: { ...process.env, HOME: fakeHome, DSH_HOME: dshHome }, stdio: ['ignore', dshOut, dshOut],
  })
  let chrome = null
  let cdp = null
  const result = { ok: false, steps: [], screenshots: [], error: null }
  try {
    let authUrl = ''
    for (let i = 0; i < 250; i += 1) {
      try {
        const text = fs.readFileSync(dshLog, 'utf8')
        const m = text.match(/http:\/\/127\.0\.0\.1:\d+\/\?token=[A-Za-z0-9_-]+/)
        if (m) { authUrl = m[0]; break }
      } catch { /* wait */ }
      await sleep(200)
    }
    if (!authUrl) throw new Error(`DSH did not print URL; tail=${fs.readFileSync(dshLog, 'utf8').slice(-1000)}`)
    await sleep(2000)
    const base = authUrl.replace(/\/\?token=.*$/, '')
    const cdpPort = await freePort()
    const chromeOut = fs.openSync(path.join(ROOT, 'chrome.log'), 'w')
    chrome = spawn(CHROME, ['--headless=new', '--no-sandbox', '--disable-gpu', '--disable-extensions', '--no-first-run', '--no-default-browser-check', '--disable-background-networking', '--disable-sync', '--hide-scrollbars', `--remote-debugging-port=${cdpPort}`, `--user-data-dir=${path.join(ROOT, 'chrome-profile')}`, '--window-size=1440,1200', 'about:blank'], {
      env: { ...process.env }, stdio: ['ignore', chromeOut, chromeOut],
    })
    let wsUrl = ''
    for (let i = 0; i < 100; i += 1) {
      try {
        const res = await fetch(`http://127.0.0.1:${cdpPort}/json/list`)
        const list = await res.json()
        const page = list.find((t) => t.type === 'page')
        if (page?.webSocketDebuggerUrl) { wsUrl = page.webSocketDebuggerUrl; break }
      } catch { /* wait */ }
      await sleep(150)
    }
    if (!wsUrl) throw new Error('Chrome CDP not available')
    cdp = new CDP(wsUrl)
    await cdp.connect()
    await cdp.send('Page.enable')
    await cdp.send('Runtime.enable')
    try { await cdp.send('Browser.grantPermissions', { origin: base, permissions: ['clipboardReadWrite', 'clipboardSanitizedWrite'] }) } catch { /* best effort */ }
    const navRace = await Promise.race([cdp.send('Page.navigate',{url:authUrl}).then(r=>({r})).catch(e=>({err:e.message})), sleep(5000).then(()=>({timeout:true}))])
    console.log('[t13-ui-smoke-debug] nav=' + JSON.stringify(navRace))
    const step = (name, value) => { result.steps.push({ name, value }); console.log(`[t13-ui-smoke] ${name}=${typeof value === 'string' ? value.slice(0, 300) : JSON.stringify(value)}`) }
    await sleep(2500)
    const pageDebug = await cdp.evaluate(`({href:location.href.replace(/token=[^&]+/,'token=[REDACTED]'), title:document.title, ready:document.readyState, text:(document.body?.innerText||'').slice(0,600)})`)
    console.log('[t13-ui-smoke-debug] page=' + JSON.stringify(pageDebug))
    console.log('[t13-ui-smoke-debug] dshAlive=' + (dsh.exitCode === null))
    // wait app + sidebar -> click 内容工作台
    const sidebar = await cdp.evaluate(`(async()=>{const sleep=ms=>new Promise(r=>setTimeout(r,ms)); for(let i=0;i<60;i++){const els=[...document.querySelectorAll('*')].filter(e=>e.children.length===0 && (e.textContent||'').trim()==='内容工作台'); if(els.length){const el=els[0]; const cl=el.closest('button,[role="button"],a,li,[data-pcw-nav],div'); (cl||el).click(); return true;} await sleep(200);} return false;})()`)
    step('sidebarClick', sidebar)
    const waitPanel = await cdp.evaluate(`(async()=>{const sleep=ms=>new Promise(r=>setTimeout(r,ms)); for(let i=0;i<150;i++){const p=document.querySelector('[data-pcw-panel="main"]'); if(p){return {ok:true, nav:[...p.querySelectorAll('[data-pcw-nav]')].map(b=>b.getAttribute('data-pcw-nav'))};} await sleep(200);} return {ok:false};})()`)
    step('panel', waitPanel)
    if (!waitPanel?.ok) throw new Error('content workbench panel did not render')
    const modalDismiss = await cdp.evaluate(`(async()=>{const sleep=ms=>new Promise(r=>setTimeout(r,ms)); let closed=0; for(let i=0;i<30;i++){const dialogs=[...document.querySelectorAll('[role=\"dialog\"], [class*=\"modal\" i], [class*=\"Modal\"]')]; let clicked=false; for(const d of dialogs){const text=d.textContent||''; if(!/预览版说明|开始使用|Get started/i.test(text)) continue; const btn=[...d.querySelectorAll('button')].find(b=>/继续/.test(b.textContent||'')||/关闭|close/i.test(b.getAttribute('aria-label')||'')||/关闭|close/i.test(b.getAttribute('title')||'')); if(btn){btn.click(); clicked=true; closed++; await sleep(300); break;}} if(!clicked){const b=[...document.querySelectorAll('button')].find(x=>(x.textContent||'').trim()==='继续'||/关闭|close/i.test(x.getAttribute('aria-label')||'')); if(b){b.click(); clicked=true; closed++; await sleep(300);}} if(!clicked) break;} return {closed, remaining: Boolean([...document.querySelectorAll('[role=\"dialog\"], [class*=\"modal\" i]')].find(d=>/预览版说明|开始使用/.test(d.textContent||'')))};})()`)
    step('previewModalDismissed', modalDismiss)
    result.steps.push({ name: 'sixViews', value: waitPanel.nav })
    if (waitPanel.nav.length !== 6) throw new Error(`expected 6 view navs, got ${waitPanel.nav.length}`)
    // click all 6 views
    const viewChecks = await cdp.evaluate(`(async()=>{const sleep=ms=>new Promise(r=>setTimeout(r,ms)); const out=[]; for(const id of ['dashboard','ideas','pipeline','article','publish','channels']){ const b=document.querySelector('[data-pcw-nav="'+id+'"]'); if(!b){out.push({id,ok:false}); continue;} b.click(); await sleep(250); const c=document.querySelector('[data-pcw-view-container]'); const cmp=c?.['data-pcw-view']||null; out.push({id, ok: c && c.textContent.trim().length>0, active: b.getAttribute('aria-current'), childMarker: c ? c.innerHTML.includes('data-pcw-view') : false}); } return out;})()`)
    step('views', viewChecks)
    if (viewChecks.some((v) => !v.ok)) throw new Error(`view render failed: ${JSON.stringify(viewChecks)}`)
    await cdp.screenshot(path.join(screenshotDir, '01-dashboard.png'))
    // open article1 via pipeline card
    const openArticle = async (title) => cdp.evaluate(`(async()=>{const sleep=ms=>new Promise(r=>setTimeout(r,ms)); const nav=document.querySelector('[data-pcw-nav="pipeline"]'); nav?.click(); await sleep(300); const btn=[...document.querySelectorAll('[data-pcw-article-card]')].find(b=>b.getAttribute('title')===${JSON.stringify(title)}||b.querySelector('.pcw-break')?.textContent.trim()===${JSON.stringify(title)}); if(!btn) return false; btn.click(); await sleep(400); return Boolean(document.querySelector('[data-pcw-article-detail]'));})()`)
    // ArticleDetail for article1
    const opened1 = await openArticle('T13 浏览器修订文章')
    step('openArticle1', opened1)
    if (!opened1) throw new Error('article detail did not open')
    const detailText = await cdp.evaluate(`document.querySelector('[data-pcw-article-detail]').textContent`)
    step('detailHasRevisionHint', /修订提示/.test(detailText) && /受影响渠道/.test(detailText) && /简书/.test(detailText) && /站点 VitePress/.test(detailText) && Boolean(await cdp.evaluate(`(document.querySelector('[data-pcw-revision-panel]')?.getAttribute('data-channel-ids')||'').includes('jianshu') && (document.querySelector('[data-pcw-revision-panel]')?.getAttribute('data-channel-ids')||'').includes('site-vitepress')`)))
    step('detailHasTaskBoard', Boolean(await cdp.evaluate(`document.querySelector('[data-pcw-task-board]')?.textContent.includes('修订任务与内容任务')`)))
    step('detailHasLinksPanel', Boolean(await cdp.evaluate(`document.querySelector('[data-pcw-links-panel]')?.textContent.includes('已有参考')`)))
    await cdp.screenshot(path.join(screenshotDir, '02-article-detail.png'))
    // add external link via form inputs
    const addLink = await cdp.evaluate(`(async()=>{const sleep=ms=>new Promise(r=>setTimeout(r,ms)); const panel=document.querySelector('[data-pcw-links-panel]'); const inputs=[...panel.querySelectorAll('input')]; const nameEl=inputs.find(i=>i.getAttribute('aria-label')==='链接名称'); const urlEl=inputs.find(i=>i.getAttribute('aria-label')==='链接地址'); const setter=Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set; setter.call(nameEl,'浏览器新增链接'); nameEl.dispatchEvent(new Event('input',{bubbles:true})); setter.call(urlEl,'https://example.test/browser-new'); urlEl.dispatchEvent(new Event('input',{bubbles:true})); await sleep(50); const btn=[...panel.querySelectorAll('button')].find(b=>(b.textContent||'').includes('添加外部链接')); btn.click(); for(let i=0;i<80;i++){await sleep(100); if(panel.textContent.includes('浏览器新增链接')) return true;} return false;})()`)
    step('linkAdded', addLink)
    if (!addLink) throw new Error('link add failed')
    const delLink = await cdp.evaluate(`(async()=>{const sleep=ms=>new Promise(r=>setTimeout(r,ms)); const panel=document.querySelector('[data-pcw-links-panel]'); const li=[...panel.querySelectorAll('li')].find(l=>(l.textContent||'').includes('浏览器新增链接')); if(!li) return false; const btn=[...li.querySelectorAll('button')].find(b=>(b.textContent||'').includes('删除链接')); btn.click(); await sleep(200); const confirm=document.querySelector('[data-pcw-action-dialog="delete-link"] [data-pcw-action-confirm]'); if(!confirm) return false; confirm.click(); for(let i=0;i<80;i++){await sleep(100); if(!panel.textContent.includes('浏览器新增链接')) return true;} return false;})()`)
    step('linkDeleted', delLink)
    if (!delLink) throw new Error('link delete failed')
    // task board transition
    const taskFlow = await cdp.evaluate(`(async()=>{const sleep=ms=>new Promise(r=>setTimeout(r,ms)); await sleep(500); const board=document.querySelector('[data-pcw-task-board]'); const btn=[...board.querySelectorAll('button')].find(b=>(b.textContent||'').includes('流转任务状态')); if(!btn) return {ok:false,reason:'no button'}; btn.click(); for(let i=0;i<120;i++){await sleep(120); const err=document.querySelector('[role="alert"]')?.textContent||''; if(err) return {ok:false,error:err, text:board.textContent.slice(0,200)}; if(board.textContent.includes('任务已更新')) return {ok:true, text: board.textContent.slice(0,200)};} return {ok:false, timeouts:true, text: board.textContent.slice(0,200)};})()`)
    step('taskFlow', taskFlow)
    if (!taskFlow.ok) throw new Error('task status flow failed')
    // AI assist: unavailable fallback (no bridge) -> status degraded, prompt visible with 18 tools/发布需人工确认
    const aiUnavailable = await cdp.evaluate(`(async()=>{const sleep=ms=>new Promise(r=>setTimeout(r,ms)); const box=document.querySelector('[data-pcw-ai-assist]'); const btn=box.querySelector('[data-pcw-ai-open]'); btn.click(); await sleep(300); const status=box.querySelector('[data-pcw-ai-status]')?.textContent||''; const promptEl=box.querySelector('[data-pcw-ai-prompt]'); return {status, hasPrompt:Boolean(promptEl), prompt:(promptEl?.value||'').slice(0,600), visible:Boolean(promptEl)};})()`)
    step('aiUnavailable', { status: aiUnavailable.status, hasPrompt: aiUnavailable.hasPrompt, visible: aiUnavailable.visible })
    const promptText = await cdp.evaluate(`document.querySelector('[data-pcw-ai-prompt]')?.value||''`)
    step('aiPromptHasToolsAndConfirm', { tools: /content_prepare_channel/.test(promptText) && /content_get_job_log/.test(promptText), manualConfirm: /发布需人工确认/.test(promptText), noConfirm: /不能确认 Gate A\/B/.test(promptText), toolCount: (promptText.match(/content_[a-z_]+/g)||[]).length })
    if (!(aiUnavailable.status.includes('降级') || aiUnavailable.status.includes('未检测到')) || aiUnavailable.status.includes('已通过宿主接口')) throw new Error(`AI unavailable fallback wrong: ${aiUnavailable.status}`)
    if (!aiUnavailable.hasPrompt || !/content_prepare_channel/.test(promptText) || !/发布需人工确认/.test(promptText)) throw new Error('AI prompt missing tools/manual confirmation')
    await cdp.screenshot(path.join(screenshotDir, '03-ai-assist.png'))
    // AI assist: bridge available -> calls bridge, status opened
    const aiAvailable = await cdp.evaluate(`(async()=>{const sleep=ms=>new Promise(r=>setTimeout(r,ms)); window.__PCW_HOST_BRIDGE__={openSession:async({prompt})=>{window.__smokePrompt=prompt; return {ok:true};}}; const box=document.querySelector('[data-pcw-ai-assist]'); const btn=box.querySelector('[data-pcw-ai-open]'); btn.click(); for(let i=0;i<50;i++){await sleep(100); const st=box.querySelector('[data-pcw-ai-status]')?.textContent||''; if(st.includes('已通过宿主接口')) return {status:st, hasPrompt: typeof window.__smokePrompt==='string' && window.__smokePrompt.includes('发布需人工确认')};} return {status:box.querySelector('[data-pcw-ai-status]')?.textContent||'', hasPrompt:false};})()`)
    step('aiAvailable', aiAvailable)
    if (!aiAvailable.status.includes('已通过宿主接口') || !aiAvailable.hasPrompt) throw new Error('AI available bridge path failed')
    // open PublishRun from article detail
    const openPublish = await cdp.evaluate(`(async()=>{const sleep=ms=>new Promise(r=>setTimeout(r,ms)); const btn=[...document.querySelectorAll('button')].find(b=>(b.textContent||'').trim()==='打开发布执行'); if(!btn) return false; btn.click(); for(let i=0;i<80;i++){await sleep(100); if(document.querySelector('[data-pcw-view="publish"]')) return true;} return false;})()`)
    step('openPublish', openPublish)
    if (!openPublish) throw new Error('publish view did not open')
    // manual-export jianshu prepare + mark-published
    const manual = await cdp.evaluate(`(async()=>{const sleep=ms=>new Promise(r=>setTimeout(r,ms)); const sel=document.querySelector('[data-pcw-publish-channel]'); const setter=Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype,'value').set; setter.call(sel,'jianshu'); sel.dispatchEvent(new Event('change',{bubbles:true})); await sleep(200); const btn=document.querySelector('[data-pcw-manual-prepare]'); if(!btn) return {ok:false, reason:'no prepare button'}; btn.click(); for(let i=0;i<200;i++){await sleep(150); const res=document.querySelector('[data-pcw-manual-result]'); if(res && /导出目录/.test(res.textContent)){ const url=document.querySelector('[data-pcw-mark-url]'); const us=Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set; us.call(url,'https://www.jianshu.com/p/t13-browser'); url.dispatchEvent(new Event('input',{bubbles:true})); await sleep(100); const sub=document.querySelector('[data-pcw-mark-submit]'); sub.click(); for(let j=0;j<100;j++){await sleep(120); const done=document.querySelector('[data-pcw-mark-result]'); if(done) return {ok:true, exportText:res.textContent.slice(0,160), markText:done.textContent};} return {ok:false, reason:'mark timeout'}; } } return {ok:false, reason:'manual timeout'};})()`)
    step('manualExportAndMark', manual)
    if (!manual.ok) throw new Error(`manual export/mark failed: ${JSON.stringify(manual)}`)
    await cdp.screenshot(path.join(screenshotDir, '04-manual-export-mark.png'))
    // wechat prepare -> copy page
    const wechat = await cdp.evaluate(`(async()=>{const sleep=ms=>new Promise(r=>setTimeout(r,ms)); const sel=document.querySelector('[data-pcw-publish-channel]'); const setter=Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype,'value').set; setter.call(sel,'wechat'); sel.dispatchEvent(new Event('change',{bubbles:true})); await sleep(200); const btn=document.querySelector('[data-pcw-wechat-prepare]'); if(!btn) return {ok:false, reason:'no wechat prepare button'}; btn.click(); for(let i=0;i<260;i++){await sleep(150); const rich=document.querySelector('[data-pcw-copy-rich]'); const md=document.querySelector('[data-pcw-copy-md]'); const preview=document.querySelector('[data-pcw-copy-preview]'); if(rich && md && preview){ rich.click(); let n1=''; for(let k=0;k<40;k++){await sleep(100); n1=document.querySelector('[data-pcw-copy-notice]')?.textContent||''; if(n1) break;} md.click(); let n2=''; for(let k=0;k<40;k++){await sleep(100); n2=document.querySelector('[data-pcw-copy-notice]')?.textContent||''; if(n2) break;} return {ok:true, notice1:n1, notice2:n2, previewLen:(preview.textContent||'').length, previewText:(preview.textContent||'').slice(0,120)}; } } return {ok:false, reason:'wechat copy timeout'};})()`)
    step('wechatCopyPage', wechat)
    if (!wechat.ok) throw new Error(`wechat copy page failed: ${JSON.stringify(wechat)}`)
    if (!/复制/.test(wechat.notice1) || !/复制/.test(wechat.notice2)) throw new Error(`wechat copy notice missing: ${JSON.stringify(wechat)}`)
    await cdp.screenshot(path.join(screenshotDir, '05-wechat-copy-page.png'))
    // Gate A entry (article2) and Gate B entry (article3)
    const gateEntry = async (title, expected) => {
      const okOpen = await openArticle(title)
      if (!okOpen) return { title, ok: false, reason: 'article open failed' }
      const okPub = await cdp.evaluate(`(async()=>{const sleep=ms=>new Promise(r=>setTimeout(r,ms)); const btn=[...document.querySelectorAll('button')].find(b=>(b.textContent||'').trim()==='打开发布执行'); if(!btn) return false; btn.click(); for(let i=0;i<100;i++){await sleep(100); if(document.querySelector('[data-pcw-view="publish"]')) return true;} return false;})()`)
      if (!okPub) return { title, ok: false, reason: 'publish open failed' }
      const res = await cdp.evaluate(`(async()=>{const sleep=ms=>new Promise(r=>setTimeout(r,ms)); for(let i=0;i<80;i++){await sleep(100); const text=document.querySelector('[data-pcw-view="publish"]')?.textContent||''; if(text.includes(${JSON.stringify(expected)})) return {visible:true, text:text.slice(0,120)};} return {visible:false};})()`)
      return { title, expected, ok: true, ...res }
    }
    const gateA = await gateEntry('T13 浏览器发布文章', 'Gate A 确认')
    step('gateAEntry', gateA)
    if (!gateA.ok || !gateA.visible) throw new Error('Gate A entry not visible')
    const gateB = await gateEntry('T13 浏览器发布文章B', 'Gate B 确认')
    step('gateBEntry', gateB)
    if (!gateB.ok || !gateB.visible) throw new Error('Gate B entry not visible')
    await cdp.screenshot(path.join(screenshotDir, '06-publish-gates.png'))
    result.screenshots = fs.readdirSync(screenshotDir).map((n) => path.join(screenshotDir, n))
    await freezeFixtureTimes(dataDir)
    const v2 = await captureUiV2Evidence({ cdp, sleep, root: ROOT, repo: REPO, authUrl, seedData: seeded })
    result.uiV2Evidence = v2
    console.log('[t13-ui-smoke] uiV2Evidence=' + JSON.stringify({ screenshots: v2.screenshots, failedChecks: v2.failedChecks, checks: Object.keys(v2.checks) }))
    if (v2.failedChecks.length > 0) throw new Error('UI v2 evidence checks failed: ' + v2.failedChecks.join(','))
    result.ok = true
  } catch (error) {
    result.error = String(error?.message ?? error)
    try { if (cdp) await cdp.screenshot(path.join(screenshotDir, '99-failure.png')) } catch { /* ignore */ }
  } finally {
    try { if (cdp?.ws) cdp.ws.close() } catch { /* ignore */ }
    try { chrome?.kill('SIGTERM') } catch { /* ignore */ }
    try { dsh.kill('SIGTERM') } catch { /* ignore */ }
    await sleep(300)
    try { chrome?.kill('SIGKILL') } catch { /* ignore */ }
    try { dsh.kill('SIGKILL') } catch { /* ignore */ }
    result.realEnv = { before: realBefore, after: realEnvFacts() }
    result.isolatedRoot = ROOT
    // host.log summary: redact token/cookie values
    const dshRaw = fs.existsSync(dshLog) ? fs.readFileSync(dshLog, 'utf8') : ''
    const dshRedacted = redactRaw(dshRaw)
    // Overwrite raw DSH log so no plaintext auth token remains in the evidence directory.
    fs.writeFileSync(dshLog, dshRedacted, 'utf8')
    fs.writeFileSync(path.join(ROOT, 'host-raw.redacted.log'), dshRedacted)
    const lines = [
      `[t13-ui-smoke] isolated DSH_HOME=${dshHome} profile=t13probe dataDir=${dataDir} chrome headless CDP`,
      `[t13-ui-smoke] realEnv before=${JSON.stringify(realBefore)} after=${JSON.stringify(result.realEnv.after)}`,
      ...result.steps.map((s) => `[t13-ui-smoke] ${s.name}=${typeof s.value === 'string' ? s.value : JSON.stringify(s.value)}`),
      `[t13-ui-smoke] ok=${result.ok}${result.error ? ` error=${result.error}` : ''}`,
      `[t13-ui-smoke] screenshots=${result.screenshots.length}`,
    ]
    const hostLog = lines.join('\n') + '\n'
    fs.writeFileSync(path.join(ROOT, 'host.log'), hostLog)
    fs.writeFileSync(path.join(ROOT, 'browser-result.json'), JSON.stringify(result, null, 2) + '\n')
    // Scan all text evidence under isolated root (skip Chrome profile / screenshots binaries) for plaintext tokens/cookies.
    const leakScan = { files: 0, leaks: [] }
    const scanDir = (dir) => {
      for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        const full = path.join(dir, entry.name)
        const rel = path.relative(ROOT, full)
        if (entry.isDirectory()) { if (entry.name === 'chrome-profile' || entry.name === 'screenshots' || entry.name === 'node_modules') continue; scanDir(full); continue }
        if (!/\.(log|json|jsonl|txt|md|yml|yaml|html|redacted)$/.test(entry.name) && !entry.name.endsWith('.redacted.log')) continue
        leakScan.files += 1
        let text = ''
        try { text = fs.readFileSync(full, 'utf8') } catch { continue }
        if (leaks(text)) leakScan.leaks.push(rel)
      }
    }
    try { scanDir(ROOT) } catch (error) { leakScan.leaks.push('scan-error:' + String(error?.message ?? error)) }
    if (leakScan.leaks.length > 0 || leaks(hostLog)) {
      result.ok = false
      result.evidenceLeak = leakScan
      result.error = result.error || ('evidence leak: ' + leakScan.leaks.join(','))
    }
    fs.appendFileSync(path.join(ROOT, 'host.log'), '[t13-ui-smoke] evidenceLeakScan files=' + leakScan.files + ' leaks=' + leakScan.leaks.length + '\n')
    result.evidenceLeakScan = { files: leakScan.files, leaks: leakScan.leaks.length }
    if (result.realEnv.before.prodExists !== result.realEnv.after.prodExists || result.realEnv.before.profMeta !== result.realEnv.after.profMeta) result.ok = false
    // Preserve evidence/negative-control logs across reruns and copy final host/result into evidence.
    const evDir = path.join(ROOT, 'evidence')
    fs.mkdirSync(evDir, { recursive: true })
    for (const [name, content] of Object.entries(preservedEvidence)) {
      try { fs.writeFileSync(path.join(evDir, name), redactRaw(content), 'utf8') } catch { /* ignore */ }
    }
    fs.writeFileSync(path.join(evDir, 'host.log'), fs.readFileSync(path.join(ROOT, 'host.log'), 'utf8'), 'utf8')
    fs.writeFileSync(path.join(evDir, 'browser-result.json'), JSON.stringify(result, null, 2) + '\n')
    // Final recursive scan including preserved negative-control evidence.
    const finalScan = { files: 0, leaks: [] }
    const scanFinalDir = (dir) => {
      for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        const full = path.join(dir, entry.name)
        const rel = path.relative(ROOT, full)
        if (entry.isDirectory()) { if (entry.name === 'chrome-profile' || entry.name === 'screenshots' || entry.name === 'node_modules') continue; scanFinalDir(full); continue }
        if (!/\.(log|json|jsonl|txt|md|yml|yaml|html|redacted)$/.test(entry.name) && !entry.name.endsWith('.redacted.log')) continue
        finalScan.files += 1
        let text = ''
        try { text = fs.readFileSync(full, 'utf8') } catch { continue }
        if (leaks(text)) finalScan.leaks.push(rel)
      }
    }
    try { scanFinalDir(ROOT) } catch (error) { finalScan.leaks.push('scan-error:' + String(error?.message ?? error)) }
    result.evidenceLeakScan = { files: finalScan.files, leaks: finalScan.leaks.length }
    if (finalScan.leaks.length > 0) {
      result.ok = false
      result.evidenceLeak = finalScan
      result.error = result.error || ('evidence leak: ' + finalScan.leaks.join(','))
    }
    fs.appendFileSync(path.join(ROOT, 'host.log'), '[t13-ui-smoke] evidenceLeakScanFinal files=' + finalScan.files + ' leaks=' + finalScan.leaks.length + '\n')
    fs.writeFileSync(path.join(evDir, 'host.log'), fs.readFileSync(path.join(ROOT, 'host.log'), 'utf8'), 'utf8')
    fs.writeFileSync(path.join(evDir, 'browser-result.json'), JSON.stringify(result, null, 2) + '\n')
    fs.writeFileSync(path.join(ROOT, 'browser-result.json'), JSON.stringify(result, null, 2) + '\n')
    console.log(hostLog)
    console.log('[t13-ui-smoke] evidenceLeakScan files=' + leakScan.files + ' leaks=' + leakScan.leaks.length)
    console.log('[t13-ui-smoke] evidenceLeakScanFinal files=' + finalScan.files + ' leaks=' + finalScan.leaks.length + (finalScan.leaks.length ? ' files=' + finalScan.leaks.join(',') : ''))
    console.log('[t13-ui-smoke] result=' + path.join(ROOT, 'browser-result.json') + ' ok=' + result.ok + (result.error ? ' error=' + result.error : ''))
    process.exitCode = result.ok ? 0 : 1
  }
}

main().catch((error) => { console.error(`[t13-ui-smoke] fatal: ${error?.stack ?? error}`); process.exitCode = 1 })
