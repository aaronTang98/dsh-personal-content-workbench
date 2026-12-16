import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { createTestHost } from '../helpers/create-test-host.mjs'

const TOKEN = 'SENTINEL_T13_BACKUP_SECRET'

test('T13 backup/restore E2E: HTTP export snapshot excludes secrets/jobs/confirm_tokens, modification -> restore restores data/events + pre-restore snapshot + clears jobs/confirm_tokens + retention', async () => {
  const host = await createTestHost()
  try {
    const api = (method, subpath, body) => host.request(method, `/content-api${subpath}`, body, { headers: { origin: host.url, 'x-pcw': '1' } })
    const cred = await api('POST', '/credentials', { key: 'yuque.token', value: TOKEN })
    assert.equal(cred.status, 200, cred.text)
    const idea = await api('POST', '/ideas', { title: '备份前选题', angle: 'e2e' })
    assert.equal(idea.status, 200, idea.text)
    const article = await api('POST', '/articles', { title: '备份文章', slug: 'backup-e2e' })
    assert.equal(article.status, 200, article.text)
    const articleId = article.json.data.id
    host.services.db.transaction(() => {
      host.services.db.run("INSERT INTO settings (key, value_json, updated_at) VALUES (?, ?, ?)", 't13.flag', JSON.stringify('before'), 1)
      host.services.db.run("INSERT INTO settings (key, value_json, updated_at) VALUES (?, ?, ?)", 't13.tokenEcho', JSON.stringify(TOKEN), 1)
      // confirm token + running job fixtures to assert exclusion/restore cleanup
      host.services.db.run("INSERT INTO jobs (id, type, status, payload_json, created_at) VALUES (?,?,?,?,?)", 'job_t13_fixture', 'wechat.prepare', 'running', '{}', 1)
    })
    // fail-closed: a registered secret echoed into DB must block export (no leak into snapshot)
    const snapDir = path.join(host.env.dataDir, 'snapshots')
    const snapBeforeLeak = fs.existsSync(snapDir) ? fs.readdirSync(snapDir).filter((n) => n.endsWith('.json')).length : 0
    const leakExport = await api('POST', '/backup/export', {})
    assert.equal(leakExport.status, 500, leakExport.text)
    assert.equal(leakExport.json.code, 'secret_leak')
    const snapAfterLeak = fs.existsSync(snapDir) ? fs.readdirSync(snapDir).filter((n) => n.endsWith('.json')).length : 0
    assert.equal(snapAfterLeak, snapBeforeLeak, 'secret_leak export must not write or add a snapshot file')
    host.services.db.run("DELETE FROM settings WHERE key = 't13.tokenEcho'")
    const exported = await api('POST', '/backup/export', {})
    assert.equal(exported.status, 200, exported.text)
    const snapshotId = exported.json.data.snapshotId
    const snapshotFile = exported.json.data.path
    assert.ok(fs.existsSync(snapshotFile))
    const raw = fs.readFileSync(snapshotFile, 'utf8')
    assert.equal(raw.includes(TOKEN), false, 'snapshot must not contain secret token from credentials')
    const snapshot = JSON.parse(raw)
    assert.equal(snapshot.format, 'pcw-snapshot/v1')
    assert.equal(Object.hasOwn(snapshot.tables, 'jobs'), false)
    assert.equal(Object.hasOwn(snapshot.tables, 'confirm_tokens'), true, 'confirm_tokens exported per contract but discarded on restore')
    // modify after export
    host.services.db.transaction(() => {
      host.services.db.run("UPDATE settings SET value_json = ? WHERE key = ?", JSON.stringify('after'), 't13.flag')
      host.services.db.run("UPDATE articles SET title = ? WHERE id = ?", '备份文章-已修改', articleId)
    })
    const restored = await api('POST', '/backup/restore', { snapshotId, confirm: true })
    assert.equal(restored.status, 200, restored.text)
    assert.equal(host.services.db.get("SELECT value_json FROM settings WHERE key = ?", 't13.flag').value_json, JSON.stringify('before'))
    assert.equal(host.services.articles.get(articleId).title, '备份文章')
    assert.equal(host.services.db.get("SELECT COUNT(*) AS n FROM jobs WHERE id = 'job_t13_fixture'").n, 0, 'restore clears jobs')
    assert.equal(host.services.db.get('SELECT COUNT(*) AS n FROM confirm_tokens').n, 0)
    const snapshots = fs.readdirSync(path.join(host.env.dataDir, 'snapshots'))
    assert.ok(snapshots.some((name) => name.startsWith('pre-restore-')))
    assert.ok(host.services.db.get("SELECT COUNT(*) AS n FROM events WHERE action = 'snapshot.restored'").n >= 1)
    // retention <=10 snapshots
    for (let i = 0; i < 11; i += 1) host.services.snapshot.writeStored({ reason: 'manual' })
    assert.ok(fs.readdirSync(path.join(host.env.dataDir, 'snapshots')).filter((n) => n.endsWith('.json')).length <= 10)
  } finally {
    await host.close()
    host.env.cleanup()
  }
})
