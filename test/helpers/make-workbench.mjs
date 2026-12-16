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
  const cleanup = async () => {
    try { workbench.dispose() } catch { /* ignore */ }
    if (!overrides.keepEnv) env.cleanup()
  }
  return { workbench, services: workbench.services, handler: workbench.handler, tools: workbench.tools, env, cleanup }
}
