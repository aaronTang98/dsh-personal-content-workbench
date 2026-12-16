import { createWorkbench } from '../../src/host/app.js'
import { makeTempEnv } from './temp-env.mjs'

export async function makeWorkbench(overrides = {}) {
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
  const envVars = overrides.envVars ?? {
    ...process.env,
    NODE_ENV: 'test',
    PCW_DATA_DIR: dataDir,
  }
  const deps = {
    env: envVars,
    ...(overrides.deps ?? {}),
  }
  const workbench = createWorkbench({ config, deps })
  if (overrides.awaitReady !== false) await workbench.ready
  const cleanup = async () => {
    try { workbench.dispose() } catch { /* ignore */ }
    if (!overrides.keepEnv) env.cleanup()
  }
  return { workbench, services: workbench.services, handler: workbench.handler, tools: workbench.tools, env, cleanup }
}
