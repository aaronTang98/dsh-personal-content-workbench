import http from 'node:http'
import { createWorkbench } from '../../src/host/app.js'
import { makeTempEnv } from './temp-env.mjs'

export async function createTestHost(overrides = {}) {
  const env = overrides.env ?? makeTempEnv()
  const baseConfig = overrides.config ?? {}
  const dataDir = baseConfig.dataDir ?? env.dataDir
  const config = {
    ...baseConfig,
    dataDir,
    yuque: {
      legacyTokenFile: env.legacyTokenFile,
      ...(baseConfig.yuque ?? {}),
    },
  }
  const envVars = {
    ...process.env,
    NODE_ENV: 'test',
    HOME: env.homeDir,
    PCW_DATA_DIR: dataDir,
    ...(overrides.envVars ?? {}),
  }
  const deps = {
    env: envVars,
    homeDir: env.homeDir,
    ...(overrides.deps ?? {}),
  }
  const workbench = createWorkbench({ config, deps })
  if (overrides.awaitReady !== false) await workbench.ready
  const server = http.createServer(workbench.handler)
  await new Promise((resolve, reject) => {
    server.once('error', reject)
    server.listen(0, '127.0.0.1', resolve)
  })
  const port = server.address().port
  const url = `http://127.0.0.1:${port}`

  const request = (method, requestPath, body, opts = {}) => new Promise((resolve, reject) => {
    const headers = { host: `127.0.0.1:${port}`, ...(opts.headers ?? {}) }
    let payload
    if (body !== undefined) {
      if (typeof body === 'string') {
        payload = body
      } else {
        payload = JSON.stringify(body)
        if (!Object.keys(headers).some((key) => key.toLowerCase() === 'content-type')) headers['content-type'] = 'application/json'
      }
    }
    const req = http.request({
      hostname: '127.0.0.1',
      port,
      path: requestPath,
      method,
      headers,
      setHost: false,
      timeout: opts.timeoutMs ?? 5000,
    }, (res) => {
      const chunks = []
      res.on('data', (chunk) => chunks.push(chunk))
      res.on('end', () => {
        const text = Buffer.concat(chunks).toString('utf8')
        let json = null
        try { json = JSON.parse(text) } catch { /* non-json */ }
        resolve({ status: res.statusCode, headers: res.headers, text, json })
      })
    })
    req.on('timeout', () => req.destroy(new Error('request timeout')))
    req.on('error', reject)
    if (payload !== undefined) req.write(payload)
    req.end()
  })

  let closed = false
  const close = async () => {
    if (closed) return
    closed = true
    await new Promise((resolve) => server.close(resolve))
    try { workbench.dispose() } catch { /* ignore */ }
    if (!overrides.keepEnv) env.cleanup()
  }
  return { url, port, close, services: workbench.services, handler: workbench.handler, workbench, request, env }
}
