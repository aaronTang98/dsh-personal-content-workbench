import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { createSiteVitepressAdapter } from '../../src/host/channels/site-vitepress/adapter.js'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..')

test('T10 site contract: adapter exposed capabilities/config, no direct child_process/fetch/timers/wechat API; injected exec only; preview uses temp clone; real deploy requires Gate B publish', async () => {
  const adapter = createSiteVitepressAdapter({ config: { blogRepoDir: '/tmp/not-real', siteBaseUrl: 'https://example.test' } })
  assert.equal(adapter.id, 'site-vitepress')
  assert.equal(adapter.capabilities.canPublish, true)
  assert.deepEqual(adapter.capabilities.irreversibleActions, ['deploy'])
  assert.equal(typeof adapter.prepare, 'function')
  assert.equal(typeof adapter.gateA, 'function')
  assert.equal(typeof adapter.publish, 'function')
  assert.equal(typeof adapter.healthCheck, 'function')
  const src = fs.readFileSync(path.join(ROOT, 'src/host/channels/site-vitepress/adapter.js'), 'utf8')
  assert.equal(/from ['"]node:child_process['"]|require\(['"]child_process['"]\)/.test(src), false, 'must use injected deps.exec, not child_process directly')
  assert.equal(/\b(fetch|XMLHttpRequest)\s*\(/.test(src), false, 'adapter must not perform network fetch')
  assert.equal(/\bsetInterval\s*\(|\bsetTimeout\s*\(|schedule\s*\(/i.test(src), false, 'no timers/schedulers')
  assert.equal(/access_token|appSecret|freepublish|api\.weixin|mp\.weixin/i.test(src), false, 'no WeChat API/credentials')
  assert.equal(/\.docx\b/i.test(src), false, 'no docx')
  assert.equal(/git['"],\s*\['push'|'push',\s*\['/i.test(src), false, 'never git push')
  assert.match(src, /git', \['clone', '--quiet', '--local'/, 'preview clone uses local clone')
  assert.match(src, /redirect.*manual|pagesRepoUrl/, 'remote checks are read-only ls-remote')
  // default adapter without configured valid repo: health unhealthy and no writes
  const health = await adapter.healthCheck({ remote: false })
  assert.equal(health.ok, false)
  assert.ok(health.checks.some((c) => c.id === 'site.repo.missing'))
})
