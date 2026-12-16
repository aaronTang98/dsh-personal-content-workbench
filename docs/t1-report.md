# T1 可测性基座与数据层 — 实现报告

> 任务：Phase 1 / T1（契约 §9.2 T1 + §13 M0 裁决修订 + §13.3 测试隔离硬防护 + QA 测试策略 v1.4）
> 最终分支与历史：`m1/t1-foundation`（唯一最终分支）保留 `afb0487`→`8797f79`→T2 `ea4a56f`→T3 `2275f76`→T4 `4be0efb`→T1 修复 `b966d84`→P2 审校版本盲区修复 `a761f49`；本 OBS-04 文档小修 commit 叠加在 `a761f49` 之上（最终 HEAD SHA 见交付消息；详情见 `docs/t2-t4-final-report.md`）。已有提交未改写/未重排。
> 分支：`m1/t1-foundation`（从 `main` `13db977` 新建独立 worktree `/Users/tanglei/github-blog-workspace/dsh-personal-content-workbench-t1`；本地提交，不 push）
> 日期：2026-12-17
> 范围：本轮只做 T1；未实现 T2 领域状态机、T5 业务路由、渠道适配器、client 6 视图或任何微信 API/凭证。

## 1. 结论摘要

- **T1 全部验收点通过**：
  - 测试（最终分支含 T2–T4 + P2）：`npm test`（`scripts/run-tests.mjs`）exit 0：`unit 89/89`、`contract 1/1`、`integration 1/1`、`security 4/4`（共 95 条）；其中 T1 层 unit 45/45（原 40 + 隔离/构建回归 5 条）。`npm test` 输出 `[suite-guard] ok:true, unchanged:true, existsBefore:false, existsAfter:false`。
  - 全部 `test/unit` 在 DSH 宿主嵌入 Node **24.22.3** 下也通过（89/89）。
  - `npm run check:independence` exit 0（仅扫描 `package.json` + `src/`，0 命中；空 src 通过、注入违规可红）。
  - `npm run test:secret-scan` exit 0（34 files 0 hits；临时哨兵正控 exit 1）。
  - `npm run probe:dsh` exit 0（build 可重复、dist 一致、`dirNameIndependent:true`、动态 module id 守卫、bundle 字段）。
  - `npm run build:client` 产出 `dist/client.js` 7941 B，sha256 `620352b3be26a64f906b6c340fc3afa7a100d88a9a6e17626167ad3f47a5b4ea`；同代码在两个不同 checkout 目录名下构建逐字节一致（见 §6 OBS-01）。
  - 隔离 DSH 0.3.0-rc.2 真实宿主冒烟通过：T1 bundle 经 `/tmp` 隔离 profile 加载，带 token cookie `GET /content-api/ping` → 200 JSON；无 cookie → 401 `unauthorized` JSON；坏 Host → DSH 层 403 `forbidden`；跨站 Origin POST → 403 `forbidden`；未知路由 → 404 `not_found`；数据目录建在 `/tmp`（证据 `/tmp/pcw-t1-smoke/host.log`）。
- **负控全部有红证**：5 项变异负控（临时改坏实现 → 对应用例必红 → 还原）全部被测试抓住，日志 `/tmp/pcw-t1-negative-controls.log`；另有内置负控用例（损坏迁移、快照夹带哨兵、生产路径守卫、`yuque.token` 直写 DSH 凭证映射、信任栅栏缺失头等）。
- **边界状态**：最终 `~/.dsh/personal-content-workbench` 不存在；`~/.dsh/profiles/desktop/cordis.patch.yml` 未修改（mtime 02:27:35/size 2154）；`~/.dsh/profiles/desktop/package.json` 与 `.dsh-market/` 在 03:11 窗口出现 mtime/size 更新，与运行中的 DSH/Orca 宿主自身活动一致（本仓库 test/src/scripts 无写入 profile 路径，测试均使用 `/tmp` fake home；观察日志 `/tmp/pcw-t1-profile-guard.log`；见 §8）；无 `/tmp/pcw-test-*` 残留。§13.3 测试隔离硬防护已落地：所有测试/helper 只用 `/tmp` fake home；`npm test` 经 `scripts/run-tests.mjs` 在四层测试前后核对真实 prod path 存在/元数据，变化即非零失败且不自动删除；「禁用守卫」变异已用 fake home 重跑，真实路径前后均不存在（证据见 §6）。

## 2. 环境与隔离

| 项 | 值 |
|---|---|
| DSH | `/Applications/DeepSeek Harness.app` 0.3.0-rc.2；宿主嵌入 Node v24.22.3（Electron 44.11.5） |
| 测试运行器 | Node 内置 `node --test`；系统 Node v26.5.0；同时验证宿主嵌入 Node 24.22.3 |
| Worktree | `/Users/tanglei/github-blog-workspace/dsh-personal-content-workbench-t1`（分支 `m1/t1-foundation`，基于 main `13db977`） |
| 真实 profile/数据 | `~/.dsh` 未改；未创建 `~/.dsh/personal-content-workbench`；未触碰 `vitepress-blog`、外部写接口、微信凭证/API |
| 测试隔离 | `test/helpers/temp-env.mjs` 用 `fs.mkdtempSync('/tmp/pcw-test-')`，提供 `env.homeDir=<root>/home` 与 fake prod path `env.prodDataDir=<root>/home/.dsh/personal-content-workbench`；`makeWorkbench/createTestHost` 传 `deps.homeDir` 且环境/子进程 `HOME=env.homeDir`；`process.once('exit')` 兜底清理；残留 0 |
| 套件级安全网 | `npm test` → `scripts/run-tests.mjs`：四层测试前后用 `test/helpers/real-prod-guard.mjs` 记录真实 `~/.dsh/personal-content-workbench` 存在/递归元数据；被创建/修改即非零退出并报错（`refusing to delete`），不自动删真实目录；支持 `--home-dir`/`--glob` 供正/负控自测 |
| 真实路径观测 | 测试中仅在 `observeRealProd()` 中观测真实 prod path 元数据做前后断言，不作为任何 createWorkbench/CLI 输入；`scripts/run-tests.mjs` 默认对真实 `os.homedir()` 生效 |
| 隔离宿主冒烟 | `DSH_HOME=/tmp/pcw-t1-smoke/dshhome`、`PCW_DATA_DIR=/tmp/pcw-t1-smoke/data`，profile `t1probe` 用 `link:` 指向 T1 worktree；测后已停进程，证据 `/tmp/pcw-t1-smoke/host.log` |
| 依赖 | 运行时按契约锁定：`markdown-it@15.1.0`、`@resvg/resvg-js@2.6.2`、`sharp@0.35.6`；dev：`esbuild@0.28.2` |

## 3. 交付文件

| 文件 | 内容 |
|---|---|
| `src/host/app.js` | `createWorkbench({config,deps})` 容器（返回 `{services, handler, tools, dispose, ready}`）、`resolveConfig({...,homeDir})`（默认值 < 插件配置/`<dataDir>/config.json` < `PCW_*` env < 直接 config；`deps.dataDir` 最终覆盖）、`deps.homeDir` 注入；DEFAULT_CONFIG 不固化真实 homedir（dataDir 空串/legacyTokenFile `~` 模板），dataDir/legacy 在 resolveConfig/createWorkbench 内按 homeDir 解析；目录解析、测试守卫 |
| `src/host/http.js` | `createContentApiHandler({services,config})`：T1 骨架（信任栅栏 → `/content-api/ping` 200 → 404/405/503/500 JSON 封套；无审计写入） |
| `src/host/trust.js` | 四项本地栅栏（Host/Origin-Referer/X-PCW/JSON Content-Type）+ 可选 `sessionChecker` + `connection.admit({method,headers,socket,url})`（401/403/owner 映射）；无 `requestRejection` |
| `src/host/tools/schema.js` | raw JSON Schema 子集校验（`type/oneOf/properties/required/additionalProperties/items/enum/const` + annotations）与 `assertContentToolDefinition` |
| `src/host/tools.js` | `createContentTools(services)`（T1 返回 `[]`，T5 填充 18 个 content_*）、`registerContentTools(ctx, tools)`（校验+注册+失败回滚+disposer） |
| `src/host/dsh/credentials.js` | `createCredentialStore({backend,filePath,legacyTokenFile,secretsRegistry,allowedKeys,dsh})` → `{get,set,delete,has,describe}`；默认 `file`（`<dataDir>/secrets.json` 0600、目录 0700、tmp+rename 原子写、拒绝过宽权限）；`memory` 测试后端（OBS-03：`describe().source='memory'`）；可选 `dsh` 后端仅合法键映射（默认 record `personal-content-workbench/yuque-token`，支持 ref `YUQUE_TOKEN`，`yuque.token` 映射直接拒绝）；legacy 只读回退；逻辑键白名单仅 `yuque.token` |
| `src/host/dsh/config.js` | `savePluginConfig`（优先 `configEditor.edit`；EACCES/权限错误干净降级 `<dataDir>/config.json` 原子写 0600；非权限错误上抛）、`readConfigFallback`/`writeConfigFallback` |
| `src/host/domain/schema.js` | 表/快照常量、`DEFAULT_CHANNELS` 种子（site-vitepress/wechat/jianshu/generic；site-vitepress `canUpdate:true`/`irreversibleActions:['deploy']`，wechat `canDraft:false/secretKeys:[]/draftPushImplemented:false/note:'仅导出（草稿推送后置）'`） |
| `src/host/domain/migrations/001_initial.sql` | Phase 1 全部表与索引（含 `ideas.column/source_refs/visual_note`、`articles.channel_overrides`、`tasks.type`、`confirm_tokens.action_digest`、`publications` 部分唯一索引、`article_versions` 唯一、`entity_links` 唯一、`tasks.idempotency_key` 唯一等） |
| `src/host/domain/db.js` | `openDatabase`（`journal_mode=WAL`、`busy_timeout=5000`、`foreign_keys=ON`）、`migrationsFromDisk`/`runMigrations`（迁移前快照、事务、失败回滚且抛 `migration_failed`）、`seedChannels`/`loadChannels`、`createDbService`（`transaction(fn)` 成功后 `meta.revision+1` + `updated_at`，失败回滚）、`initializeDatabase`（迁移+种子+startup 快照） |
| `src/host/domain/snapshot.js` | `pcw-snapshot/v1` 构建/校验/序列化/写盘（注册哨兵命中即拒绝 `secret_leak` 且不落盘）、`storeSnapshot`（文件名按 reason，裁剪统一保留最近 10 份）、`listSnapshots`/`readSnapshotFile`/`readSnapshotById`（防路径穿越）、`restoreSnapshot`（confirm:true、pre-restore 快照、单事务清空+导入、discard confirm_tokens、清空 jobs、`meta.revision = revision+1`、写 `snapshot.restored` 事件）、`applyStartupSnapshot`（仅 revision != last_snapshot_revision 时写并更新 last_snapshot_revision） |
| `src/host/domain/redact.js` | `createSecretsRegistry` / `redactText`（已知值 + `access_token=`/`secret=`/`X-Auth-Token`/`Authorization` 正则）/ `assertNoSecrets` |
| `src/host/domain/paths.js` | `defaultDataDir(homeDir)`、`defaultLegacyTokenFile(homeDir)`、`expandTilde(value,homeDir)`、`isProductionDataDir(dir,{homeDir})`、`assertTestDataDirAllowed(dataDir,{env,homeDir})`、`assertNotProductionDataDir(dataDir,{allowProd,homeDir})`、`resolveDirs(config,overrides,{homeDir})`；生产守卫 `NODE_ENV=test` + 生产路径且无 `PCW_ALLOW_PROD_DATA=1` 抛 `production_data_dir_forbidden`；CLI `--allow-prod` |
| `src/host/domain/exec.js` | 默认 `{run(cmd,args,{cwd,env,timeoutMs,onLog}) -> {exitCode,stdout,stderr,timedOut,signal}}`（`AbortSignal.timeout` 超时，无 `setTimeout`） |
| `src/host/index.js` | DSH 薄适配入口：`name='personal-content-workbench'` + `apply(ctx, pluginConfig)`；`ctx.inject(['connection','connection.authentication'])` 懒作用域、`ctx.inject(['webServer'])` 注册 `/content-api`（`auth:'anonymous'`）、`ctx.inject(['tools'])` 注册工具、`ctx.effect` 清理；连续 apply 幂等（先清理旧 workbench/route/tool）；早期 `connection`/credentials 不可用不崩 |
| `src/client/index.jsx`、`scripts/build-client.mjs`、`icon.svg`、`cordis.patch.yml` | 复用 M0 最小 bundle 骨架（侧栏+主面板占位；动态 module id 包装 + `assertDynamicModuleId` 守卫；产物已构建提交） |
| `scripts/snapshot-export.mjs` / `scripts/snapshot-restore.mjs` | 独立 CLI；`--data-dir`/`--out`/`--in`/`--yes`；按 `HOME || os.homedir()` 解析生产目录（测试子进程传 `HOME=env.homeDir`），无 `--allow-prod` 拒绝且不创建；restore 写 pre-restore 快照并校验 `format/schema_version` |
| `scripts/check-independence.mjs` | 仅扫描 `package.json` + `src/`；支持 `--root <dir>`；禁止其它插件名/未允许依赖/非白名单 import/定时器/`ctx.schedule`/`requestRejection`；空 src 通过 |
| `scripts/secret-scan.mjs` | 默认扫描 `src/`+`package.json`；支持传路径；哨兵/常见 key/私钥模式；发现命中 exit 1 |
| `scripts/probe-dsh.mjs` | T1 轻量 bundle/build 契约探针（完整 M0 DSH 探针报告保留在 `docs/m0-probe-report.md`）；新增 `dirNameIndependent`：在 `checkout-alpha-dir` 与 `completely-different-dir-beta` 两个临时目录名构建并断言与 dist 哈希一致、不泄漏目录名 |
| `scripts/run-tests.mjs` | 套件级安全网包装脚本：默认跑 unit/contract/integration/security 四层，前后记录真实 `~/.dsh/personal-content-workbench` 元数据；支持 `--home-dir`/`--glob` 做正/负控自测 |
| `scripts/build-client.mjs` | 移除 `DIR_NAME=basename(root)`；bundle 只含 `PACKAGE_NAME`，运行期从 `__DSH_BOOT__.entries`/script src 动态解析；输出与 checkout 目录名无关 |
| `scripts/check-wechat-html.mjs` | T8 前的基线 HTML 门禁占位（禁 script/style/iframe/form/div/style=/on*） |
| `test/helpers/{temp-env,make-workbench,create-test-host,real-prod-guard}.mjs` | `makeTempEnv()` 返回 `{root,homeDir,prodDataDir,fakeProdDataDir,dataDir,...}`；`makeWorkbench()`/`createTestHost()` 传 `deps.homeDir` 与 `HOME=env.homeDir`；`real-prod-guard.mjs` 只读观测真实 prod path 元数据（`observePath/observeRealProd/prodPathForHome`） |
| `test/unit/*.test.mjs` | db-migration、injection-config、credential-store、trust-fence、snapshot、snapshot-cli、scope-guards、tool-schema、exec；新增 `suite-guard.test.mjs`（homeDir API + 安全网正/负控）、`build-client-independence.test.mjs`（双目录名构建逐字节一致） |
| `test/contract/db-contract.test.mjs`、`test/integration/backup-restore.test.mjs`、`test/security/secret-leak.test.mjs` | 契约约束/真 HTTP 集成+重启/安全与哨兵扫描 |
| `docs/m0-probe-report.md` | 从 M0 分支保留的探针报告（历史证据） |
| `docs/t1-report.md` | 本报告 |

## 4. 验收点对照

| 验收项（契约 §9.2 T1 + §13） | 结果 | 证据 |
|---|---|---|
| 建库 / 全部表存在 | ✅ | `test/unit/db-migration.test.mjs` 校验 14 张表与关键字段（含 `ideas.column/source_refs/visual_note`、`articles.channel_overrides`、`tasks.type`、`confirm_tokens.action_digest`…） |
| 迁移幂等（重复打开） | ✅ | 第二用例：数据保留、无重复种子、schema_version 不变、不再写 pre-migrate 快照 |
| 迁移前快照生成 | ✅ | 首次建库生成 `snapshots/pre-migrate-v0-*.json`；`reason=pre-migrate` |
| WAL 生效 | ✅ | `PRAGMA journal_mode=wal`、`busy_timeout=5000`、`foreign_keys=1` 断言 |
| `meta.revision` 递增 | ✅ | `db.transaction()` 成功 +1、`updated_at` 用注入 clock；抛错回滚 revision 不变 |
| 快照格式 `pcw-snapshot/v1` 字段齐 | ✅ | `format/schema_version/app_version/revision/created_at/reason/tables` 13 个表 key；`jobs` 不含；示例行完整 |
| 导出→恢复往返一致 | ✅ | 恢复后 10 张业务表行集合与快照逐行一致；`confirm_tokens` 丢弃；`jobs` 清空；`meta.revision = snapshot.revision+1`；事件 `snapshot.restored` 写入 |
| 快照无凭证 | ✅ | file 后端写哨兵后 SQLite 二进制、导出快照、stored 快照均不含哨兵；`secrets.json` 0600 且仅在 secrets 文件；故意夹带哨兵被拒绝且不落盘 |
| 恢复前自动 `pre-restore` | ✅ | 恢复前写 `pre-restore-*.json`（含被改前状态），`preRestoreSnapshotId` 返回 |
| 保留 10 份裁剪 | ✅ | 写 12 份混合 reason 快照后目录仅 10 份，最旧 pre-migrate 被裁剪 |
| 测试隔离硬防护（§13.3） | ✅ | `temp-env.mjs` 提供 `/tmp` fake home + fake prod path；所有测试/helper/CLI 用 fake home（`HOME=env.homeDir` / `deps.homeDir`），无测试把真实 prod path 作为输入；`suite-guard.test.mjs` 正控通过、负控（创建/修改 fake prod）均非零失败且不自动删；`injection-config`/`snapshot-cli` 回归断言真实 prod path 前后元数据未变；`npm test` 包装脚本输出 `[suite-guard] ok:true, unchanged:true, existsBefore:false, existsAfter:false` |
| 守卫 `NODE_ENV=test` 生产目录抛错 | ✅ | `production_data_dir_forbidden`；拒绝发生在创建目录前；allow 标志纯函数校验；变异负控可红 |
| 注入 clock/ids/credentials(memory)/fetch/exec/channels stub 等 | ✅ | `injection-config.test.mjs` 覆盖 clock/ids/randomBytes/fetch/exec/credentials/adapters/channels/resolveActor/trust/queue/fsOps/openDb/deps.config/sessionChecker/exportDir；默认 exec 测试覆盖正常/超时/退出码 |
| `test:unit`/`test:contract` 可空跑通过 | ✅ | `node --test "test/<layer>/**/*.test.mjs"` 无匹配时 exit 0（已验证空 glob）；当前两层有真实测试 |
| `check:independence` 对空 src 通过 | ✅ | `scope-guards.test.mjs` 建临时空 src root → exit 0；注入违规 → exit 1 并命中对应 violations |
| 快照 CLI 临时目录可用 + 拒绝无 `--allow-prod` 写生产目录 | ✅ | `snapshot-cli.test.mjs`：export/restore 往返；无 `--yes` 拒绝；生产路径无 `--allow-prod` 拒绝且不创建目录 |
| §13 credentials 默认 file/0600/0700/原子/重启可读/legacy 只读 | ✅ | `credential-store.test.mjs` 全项；过宽权限文件被拒绝；legacy 文件不被修改；`describe().source ∈ file/legacy-file/memory/none/dsh`（OBS-03：memory 后端报告 `memory`，契约 §2.6 枚举已扩为含 `memory`） |
| §13 dsh 后端合法键映射 + 禁原样 `yuque.token` | ✅ | record/ref 映射往返；adapter 永不收到 `yuque.token`；raw 映射创建即抛 `invalid_dsh_credential_key`；变异负控可红 |
| §13 信任栅栏两层（有/无 connection，401/403 映射，无 requestRejection） | ✅ | `trust-fence.test.mjs`：无 connection 四项正负控；有 connection `admit` 事实形状/401/403/owner/非 owner/异常；仅含 requestRejection 的假 connection 不会被调用；HTTP 正负控；栅栏失败无 events/revision 变化；503 `migration_failed` |
| §13 configEditor 双热重载幂等 + EACCES 降级 | ✅ | `scope-guards.test.mjs` 连续两次 `apply` 仅 1 条路由、无重复迁移/快照、旧 DB 关闭、cleanup 移除路由；`savePluginConfig` EACCES → `config.json` 0600；config.json 读取与优先级测试 |
| §13 启动早期服务未就绪不崩 | ✅ | `scope-guards.test.mjs` 缺失 webServer/tools/connection 时 apply 正常；connection + connection.authentication 晚到后懒生效（401→200）；数据层与 credentials 的 lazy 取值不依赖 DSH credentials |
| 渠道种子 capabilities 契约（§4.1） | ✅ | `db-migration.test.mjs`/`db-contract.test.mjs`：site-vitepress `canUpdate:true`、`irreversibleActions:['deploy']`；wechat `note:'仅导出（草稿推送后置）'`、`tier:'export'`、`canDraft/canPublish/canUpdate/draftPushImplemented:false`、`secretKeys:[]` |
| §13 工具 raw JSON Schema + 注册形状 | ✅ | `tool-schema.test.mjs` 允许/拒绝关键字；`assertContentToolDefinition`；`registerContentTools` 注册/清理/无效回滚；`createContentTools` 为数组（T5 填充） |
| §13 客户端模块 id 动态解析与构建守卫 + OBS-01 | ✅ | 移除 `DIR_NAME`；`build:client` 两次构建及 `checkout-alpha-dir`/`completely-different-dir-beta` 双目录名构建逐字节一致（sha256 `620352b3…`）；`probe:dsh` 的 `distMatchesBuild=true`/`dirNameIndependent=true`，`assertDynamicModuleId` 拒绝写死 id，cordis patch name 逐字一致；M0 真浏览器双 id/负控证据见 `docs/m0-probe-report.md` |
| 隔离真实 DSH 宿主冒烟 | ✅ | `/tmp/pcw-t1-smoke`：ping 200（带 cookie）/401（无 cookie）/坏 Host 403/跨站 403/未知路由 404；数据目录 `/tmp`，无真实 profile/data 改动 |

## 5. 关键行为与契约确认

1. **`createWorkbench({config, deps})`** 返回 `{services, handler, tools, dispose, ready}`；初始化（目录创建、打开 DB、迁移、pre-migrate/startup 快照、种子）同步执行，`ready` 为 Promise（失败时 reject 且不产生 unhandledRejection，`services.initError` 可用，handler 返回 503 `migration_failed`）；`dispose()` 幂等并关闭 SQLite。
   - `services` 含 `config, appVersion, dataDir, dirs{dataDir,snapshotsDir,exportsDir,artifactsDir,logsDir,cacheDir,tmpDir}, dbPath, clock, ids, randomBytes, fetch, exec, fsOps, credentials, secretsRegistry, trust, queue, resolveActor, adapters, channels, db, snapshot, migrationResult, startupSnapshot, initError, sessionChecker, getConnection`。
2. **配置优先级**：默认值 < 插件配置（`deps.pluginConfig`；缺省读 `<dataDir>/config.json`）< `PCW_DATA_DIR`/`PCW_CONFIRM_TTL_MS` < 直接 `config`（及 `deps.config` 合并） < `deps.dataDir` 覆盖；`yuque.timeoutMs=30000`、`wechat.baseUrl` 预留、`confirmTtlMs=600000`、默认 `blogRepoDir/siteBaseUrl/pagesRepoUrl=''`、`yuque.legacyTokenFile=~/.dsh/secrets/yuque-token`。
3. **DB/迁移**：`DatabaseSync`；`WAL/busy_timeout=5000/foreign_keys=ON`；`meta` 单行；`migrations/00X_*.sql` 按版本排序；pending 迁移前写 `pre-migrate-v<old>-<ts>.json`，单事务应用，失败回滚且不破坏原库（handler 503）；`channels` 启动 `INSERT OR IGNORE` 幂等种子；`db.transaction(fn)` 成功 `revision+1` 并写 `updated_at`。
4. **快照**：格式/保留/恢复按契约 §2.5；快照写盘前扫已知密钥值（`secret_leak` 拒绝且不写文件）；恢复只操作 DB 与快照目录，不触外部写/不重放作业。
5. **CredentialStore**：`file` 默认、`memory`、可选 `dsh`（合法键映射 + 语法校验）；白名单仅 `yuque.token`；`describe()` 返回 `{configured, source}`；`secretsRegistry` 同步注册值供脱敏/快照扫描。
6. **信任栅栏**：`checkTrustFence` 四项自检 + 可选 `sessionChecker` + `connection.admit`；`auth:'anonymous'` 注册；401/403 JSON 封套；DSH 层 source policy 在真实宿主先返回 403 纯文本（与 M0 一致，测试兼容状态码/层级）。
7. **DSH 适配入口**：仅 `src/host/index.js` 处理 DSH 服务注入；idempotent double apply 与 cleanup；无 DSH 内部 import；独立性扫描范围严格限定 `package.json` + `src/`。
8. **工具 schema 守卫**：使用 raw JSON Schema 子集，不 import `@deepseek-ai/dsh-tools`；`createContentTools` 在 T1 返回空数组，T5/T6 必须经 `assertContentToolDefinition` 校验。

## 6. 负控与红证（证据）

- **内置负控用例**（全部在测试中，跑绿即行为成立）：
  - 损坏迁移脚本 `002_broken.sql` → `ready` 拒绝 `migration_failed`，原库 schema_version/数据/表不变，无 `broken_table`；
  - 快照故意夹带 `SENTINEL_X`（DB 行或手工 snapshot）→ `secret_leak` 拒绝且输出文件不存在；
  - 守卫传生产路径 → `production_data_dir_forbidden`，且抛错发生在创建目录前；
  - DSH credentials 后端 raw `yuque.token` 映射 → `invalid_dsh_credential_key`，adapter 零调用；
  - 信任栅栏缺 `X-PCW`/错 `X-PCW`/非 JSON/缺 Origin-Referer/坏 Host/坏 Origin/跨站 → 403 且 events/revision 不变；
  - 无 `--allow-prod` 操作生产目录（CLI export/restore）→ 拒绝且不创建目录。
- **变异负控（证明测试能红，日志 `/tmp/pcw-t1-negative-controls.log`）**：
  1. 禁用守卫条件 → guard 用例红（`Missing expected exception`）；
  2. 绕过快照脱敏断言 → 哨兵/脱敏用例红（`Missing expected exception`）；
  3. 吞掉迁移失败异常并 COMMIT → corrupt migration 用例红（`Missing expected rejection`）；
  4. 禁用 `X-PCW` 校验 → 信任栅栏用例红；
  5. 绕过 DSH 键语法校验 → poison 映射用例红（adapter 收到非法键）。
  每次变异后已 `cp` 还原实现文件；还原后全套测试重新全绿。
- **测试隔离硬防护（BUG-20261217-01 / 契约 §13.3）**：T1 初版曾因守卫变异负控把真实 `defaultDataDir()` 作为 guard 测试输入而短暂创建真实生产目录（事后已清理；sa/QA 已复核无残留）。本次修复提交从根因消除该风险：
  1. **homeDir 可注入**：`paths.js` 的 `defaultDataDir(homeDir)`/`defaultLegacyTokenFile(homeDir)`/`expandTilde(value,homeDir)`/`isProductionDataDir(dir,{homeDir})`/`assertTestDataDirAllowed`/`assertNotProductionDataDir`/`resolveDirs(...,{homeDir})` 与 `resolveConfig({...,homeDir})`/`createWorkbench({deps:{homeDir}})`；`DEFAULT_CONFIG` 不再在模块加载时固化真实 homedir（dataDir 空串、legacyTokenFile `~` 模板，均在 resolveConfig/createWorkbench 按 homeDir 展开）；CLI 按 `HOME || os.homedir()` 解析生产路径。
  2. **所有测试/helper 只用 /tmp fake home**：`makeTempEnv()` 提供 `env.homeDir=<root>/home` 与 fake prod path `env.prodDataDir=<root>/home/.dsh/personal-content-workbench`；`makeWorkbench`/`createTestHost`/`scope-guards` 传 `deps.homeDir` 且 `HOME=env.homeDir`；`injection-config`/`snapshot-cli` 守卫用例只传 fake prod path，CLI 子进程 `HOME=env.homeDir`；真实 prod path 仅由 `observeRealProd()` 做前后元数据观测，不作为输入。
  3. **套件级安全网**：`npm test` → `scripts/run-tests.mjs`；四层前后用 `observePath` 记录真实 `~/.dsh/personal-content-workbench` 存在/递归元数据；变化即非零退出并在 stderr 报 `VIOLATION`/`refusing to delete`，不自动删除真实目录；自测覆盖正控（不变 exit 0）、负控（测试创建/修改 fake prod → wrapper exit 1 且保留文件、真实路径不变）。
  4. **禁用守卫变异重跑证据**（`/tmp/pcw-t1-isolation-mutation.log`）：临时禁用 `assertTestDataDirAllowed` 守卫 → `injection-config.test.mjs` exit 1（`Missing expected exception`）；在禁用守卫下用 fake home 独占探针确认仅 `/tmp/pcw-fake-home-mutation-*/home/.dsh/personal-content-workbench` 被创建（含 workbench.db），真实 `~/.dsh/personal-content-workbench` 在变异前/期间/清理后均为 `exists:false` 且元数据相同；还原后 guard 用例 7/7 绿。

## 7. 复跑命令与结果

```bash
cd /Users/tanglei/github-blog-workspace/dsh-personal-content-workbench-t1
npm install
npm run build:client                 # 7941 B; sha256 620352b3be26a64f906b6c340fc3afa7a100d88a9a6e17626167ad3f47a5b4ea
npm test                             # 包装脚本四层（最终分支含 T2–T4 + P2）：unit 89 + contract 1 + integration 1 + security 4 = 95, exit 0
                                     # [suite-guard] ok:true, existsBefore:false, existsAfter:false, unchanged:true
node scripts/check-independence.mjs  # ok, violations []
node scripts/secret-scan.mjs         # ok, 34 files / 0 hits
npm run probe:dsh                    # ok, buildRepeatable/distMatchesBuild/dirNameIndependent/dynamicIdGuard...
# 嵌入 Node 24.22.3 复核：
DSH_DESKTOP_NODE_EXECUTABLE="/Applications/DeepSeek Harness.app/Contents/MacOS/DeepSeek Harness" \
  "/Applications/DeepSeek Harness.app/Contents/Resources/runtime/bin/node" --test "test/unit/**/*.test.mjs"  # 89/89
```

- 真实宿主冒烟：`/tmp/pcw-t1-smoke/host.log`（隔离 DSH_HOME/profile，`link:` T1 worktree；接口结果见 §1）。
- 变异负控日志：`/tmp/pcw-t1-negative-controls.log`；禁用守卫 fake-home 重跑：`/tmp/pcw-t1-isolation-mutation.log`；构建双目录名一致证据：`/tmp/pcw-t1-build-independence.log`；`npm test` 套件安全网输出：`/tmp/pcw-t1-fix-combined-npmtest-final.log`；profile 观察日志：`/tmp/pcw-t1-profile-guard.log`。

## 8. 边界、清理确认与风险

- **边界确认**：未改 main、未 push、未合并；未触碰 `vitepress-blog`、外部写接口、微信凭证/API、其它插件数据目录；`~/.dsh/profiles/desktop/cordis.patch.yml` 未改（mtime 02:27:35/size 2154）；`~/.dsh/profiles/desktop/package.json` 与 `.dsh-market/` 在 03:11 出现 mtime/size 更新，与运行中的 DSH/Orca 宿主自身活动一致（同时间段宿主也在写 `~/.dsh/storages/session_projcache`、skills 等；本仓库 test/src/scripts 无写入 profile 路径，测试全部使用 `/tmp` fake home/temp；证据 `/tmp/pcw-t1-profile-guard.log`；未手动改真实 profile）；`~/.dsh/personal-content-workbench` 不存在（`npm test` 安全网记录 `existsBefore:false, existsAfter:false, unchanged:true`；禁用守卫变异重跑前后均不存在，见 §6）；无 `/tmp/pcw-test-*` 残留；隔离宿主进程已停止，证据保留在 `/tmp/pcw-t1-smoke`（可 `rm -rf /tmp/pcw-t1-smoke` 清理）。
- **分支与修复 commit 范围**：最终分支 `m1/t1-foundation` 保留既有提交顺序 `afb0487`→`8797f79`→T2 `ea4a56f`→T3 `2275f76`→T4 `4be0efb`，T1 修复 `b966d84` 叠加在 `4be0efb` 之上，P2 修复 `a761f49` 叠加其后，本 OBS-04 文档小修 commit 为最终 HEAD；已有提交未改写/未重排，临时侧分支已删除。T1 修复 commit 含 T1 文件（paths/app/credentials/CLI/build-client/probe/run-tests/helpers/guard 与回归/suite-guard/build 测试、docs/t1-report.md、dist/client.js），并按 CEO 要求把 T2–T4 新增测试（queue.test 的 restart 用例）也改用 fake home；T2–T4 偏差已获 sa 接受（confirm gate/actor、T4 cancel 写 job.failed、queued+running→interrupted、jobs 无 channel_id 进程内锁、refresh/version 行为）；DTO 裁定见 `docs/t2-t4-final-report.md`。
- **OBS 裁决落实**：OBS-01 已在本修复 commit 修复（构建与目录名无关 + 重新生成 dist + 双目录测试/probe）；OBS-03 已修复（memory source `'memory'` + 契约 §2.6 枚举说明 + 测试）；OBS-02（T5/T10 真宿主冒烟 HTTP 结果摘要写入 `host.log`）按裁决留待 T5/T10，不在 T1 扩展。
- **留给后续任务的范围边界**：T2 业务状态机/hash/ideas/articles/links 服务；T5 18 个 `content_*` 工具与全部 `/content-api/*` 路由（T1 仅 `/content-api/ping` + 404 骨架）；T6 Client 6 视图；T8 完整微信 HTML gate（当前 `check:wechat-html` 为基线占位）；T10 站点 exec 使用 `exec` 默认实现。
- **风险/注意**：
  1. `configEditor` 双热重载已用连续 apply 模拟通过，但 DSH 真实 profile 热重载（写 `cordis.patch.yml` + watcher）在 T1 未再次跑（M0 已验证 configEditor 行为）；T5 接线设置保存时应重跑隔离 DSH 冒烟。
  2. `snapshot-restore` CLI 在空目录会先迁移建表再导入（预写 pre-restore 空快照），与 API 恢复路径（表已存在）行为一致但多一次迁移快照；符合"CLI 不依赖 DSH"要求。
  3. `test:secret-scan` 默认仅扫 `src/`+`package.json`（避免把测试里的哨兵常量误报）；运行时 DB/日志/导出哨兵扫描由测试/后续 T4/T7 的路径参数覆盖。
  4. `dsh` credentials 后端仅实现适配与单测（可选、未接入 DSH 实际 credentials 服务）；M1 生产默认 `file` 后端，符合 §13。
  5. `/tmp/pcw-t1-smoke` 证据目录未自动删除；按需清理，不影响真实 `~/.dsh`。

## T5 后续状态（2026-12-17；含评审修复 c477c6a 与 OBS-05 测试补强 3a125bb）

- 分支 `m1/t1-foundation` 在 T1–T4 最终 HEAD `b45fb9d` 之后叠加 T5 实现/测试 `e7d887d` + 评审修复 `c477c6a` + OBS-05 契约测试 `3a125bb` + docs 同步提交（仅文档，HEAD 见交付消息）；未改写已有历史、未 push/未合并 main（main 仍 `b45fb9d`）。
- T5 新增 16 条 + 评审修复新增 6 条 + OBS-05 契约补强 1 条后全量 `npm test`：unit 91/91 + contract 7/7 + integration 16/16 + security 4/4 = **118/118**（suite guard `existsBefore/After:false, unchanged:true`；日志 `/tmp/pcw-t5-obs05-npmtest.log`）；嵌入 Node 24.22.3 全量 118/118（`/tmp/pcw-t5-obs05-node24-full.log`）；OBS-05 契约层变异红证 `/tmp/pcw-t5-obs05-negative.log`；修复 TDD 红证 `/tmp/pcw-t5-fix-red-all.log`、修复负控 `/tmp/pcw-t5-fix-negative-controls.log`；`probe:dsh` 全 true；independence 45 files 0 违规；secret-scan 45 files 0 hits；OBS-02 隔离真宿主冒烟 `/tmp/pcw-t5-smoke/host.log`；详见 `docs/t5-report.md`。

## T6/T7 后续状态（2026-12-17；含 OBS-07 报告同步）

- 分支 `m1/t1-foundation` 在 T5 最终 HEAD `526b1d5` 之上：T6 `a72846b`（Client 壳/6 视图/ConfirmDialog/ETag 轮询/只读 ChannelSettings）→ T7 `5335fc8`（语雀只读连接器/refresh 接线/importer 收口）→ T7 仅 docs `9a9ceb7` → T6 评审修复 `5108284`（/state 与 /articles/:id publications 装饰字段、PublishRun 取消显式 id、Dashboard 传 articleId+publicationId；T7 树不变）；main 仍 T5 最终 HEAD `526b1d5`（T6/T7 未合并/未 push）。
- 最新全量（T6 修复后）：`npm test` **131/131**（unit 97 + contract 9 + integration 21 + security 4；suite-guard `existsBefore/After:false, unchanged:true`；`/tmp/pcw-t6fix-npmtest.log`）；嵌入 Node 24.22.3 全量 131/131；`probe:dsh` 全 true + dirNameIndependent（dist sha `9b4225ab…`，61633 B）；independence 57/0；secret-scan 57/0；真实 `~/.dsh/personal-content-workbench` 不存在、profile/凭证未变、`vitepress-blog` 只读干净。
- 证据/报告：`docs/t6-report.md`（含 §5 T6 评审修复、负控 `/tmp/pcw-t6fix-negative-controls.log`、Chrome 端到端 `/tmp/pcw-t6-ui-smoke/host.log`）、`docs/t7-report.md`（§6 T6 修复后续）；T6/T7 交付时计数 125/130 为历史记录，最新统一为 131。

## T8 后续状态（2026-12-17）

- T8 纯函数模块已落地：`src/host/wechat/design-tokens.js` + `themes/default.json`（唯一 default 主题，schema_version 1 校验/安全回退/告警）、`renderer.js`（markdown-it 内联样式/无 class/脚注/危险清洗/Mermaid·ECharts 围栏阻断/确定性）、`gate.js`（完整 HTML 门禁正负例/数量对比）、`preflight.js`（§5.3 全部检查项与门禁分级/短标题/边界/告警）、`scripts/check-wechat-html.mjs`、`test/fixtures/wechat/`。
- 分支：`m1/t1-foundation` T8 首个 commit `48b8094`（OBS-07 t1–t4 报告同步）；T8 实现/测试/文档 commit `f1d6f2e`；T7 树 `5335fc8` 未改；main 已由 sa fast-forward 到 T6 修复 `5108284`；T8 未合并/未 push。
- 最新全量：`npm test` **149/149**（unit 113 + contract 11 + integration 21 + security 4；suite-guard false/false/unchanged；`/tmp/pcw-t8-final-npmtest.log`）；Node24 149/149；probe 全 true（dist 仍 `9b4225ab…`）；independence 62/0；secret-scan 62/0；T8 负控 `/tmp/pcw-t8-negative-controls.log`；CLI `check:wechat-html` 正例 exit 0 / 坏例 exit 1；本轮未接 prepare（T9）。

## T9 后续状态（2026-12-17）

- T9 公众号本地基线 assets/cover/export/复制页 + prepare 接线已完成（在 T8 最终 HEAD `0191e93` 之上新增 commits；T7/Client 仅在复制页组件/dist 变更，无回退 T8 功能；未 push/未合并 main，main 仍 `0191e93`）。
- 交付：`src/host/wechat/{assets.js,cover.js,export.js}`、`templates/cover/default.svg`、`src/host/channels/wechat/adapter.js`（canDraft=false/secretKeys=[]/publish 抛 capability_unavailable/health note）、`/prepare`+`content_prepare_channel`+`mark-published` wechat resolveAssets 预检接线、Client `WechatCopyPage`/PublishRun 导出+复制页数据接入、fixtures（small/large/article-assets）、5 个 T9 测试文件；报告 `docs/t9-report.md`。
- 最新全量（T9 HEAD）：`npm test` **176/176**（unit 124 + contract 15 + integration 33 + security 4；suite-guard false/false/unchanged；`/tmp/pcw-t9-final-npmtest.log`）；Node24 176/176；probe 全 true + dirNameIndependent/distMatchesBuild（dist sha `35f43e1e…`/68454 B）；independence 70/0；secret-scan 70/0；T9 负控 `/tmp/pcw-t9-negative-controls.log`（去图片压缩/输出 docx/canDraft=true 均红还原绿）；T9 测试 15 条；真实 prod 不存在、profile/凭证未变、vitepress 干净；无微信 API/凭证/网络（注入图片 fetch 除外）/定时器/docx。等 sa 评审 + qa 独立验证 + CEO 放行 T10。

## T10 后续状态（2026-12-17）

- T10 站点渠道真实适配器已完成（基于 T9 最终 `1b788bd` 新增 commits；未 push/未合并 main；T11+ 冻结）：`src/host/channels/site-vitepress/adapter.js`（临时 clone 预览真实仓库零变更、Gate A 真仓 sync/build + 最小 env/YUQUE_TOKEN/超时/失败不重试、Gate B deploy 注入 fake runner + ls-remote deploy_sha + verify/health 只读、yuque_sync:false 保护）；`docs/t10-report.md`。
- T10 测试 5 条（integration 2 + contract 1）；最新全量 npm test **176/176**（unit123+contract13+integration27+security4；`/tmp/pcw-t10-final-npmtest3.log`）；Node24 176/176；probe 全 true（dist 不变 35f43e1e…/68454 B）；independence/secret-scan 70/0；T10 负控 `/tmp/pcw-t10-negative-controls.log` 5 项均红还原绿；真实 vitepress-blog 零改动、真实环境零触碰。

## T11/T12 后续状态（2026-12-17）

- T11 手工渠道 manual-export（jianshu/generic 真实适配器+每渠道导出包 md/html/meta/images/copy-checklist、图片资产门禁、mark-published 回填校验/幂等/事件、任务/链接/stale 回归）与 T12（18 个 content_* 工具全量接线核对、Client AI 辅助入口/修订任务看板/外部链接 UI/手工导出与回填 UI、dist 重建 sha `f28ae653…`/88214 B）已完成，基于 T10 最终 `aae494d` 新增 T11/T12 commits；未 push/未合并 main，T13 冻结。
- 最新全量 npm test **176/176**（unit124+contract15+integration33+security4；`/tmp/pcw-t11t12-npmtest.log`）；Node24 176/176；probe 全 true+distMatchesBuild/dirNameIndependent；independence/secret-scan 70/0；T11 负控 `/tmp/pcw-t11-negative-controls.log` 3 项红还原绿；T5/T7/T9/T10 回归保持；真实环境零触碰；报告 `docs/t11-report.md`、`docs/t12-report.md`。

## T13 后续状态（2026-12-17）

- T13 M7（E2E 演练支持/备份恢复复查/安全扫描/打包文档/AC 证据矩阵）已完成，基于 T11/T12 最终 `b83ffc5` 新增 T13 commit；未 push/未合并 main，真实环境零触碰，未执行真实 deploy/push/真实语雀写。交付：`test/integration/t13-e2e.test.mjs`（`npm run test:e2e`，选题导入→refresh→预检→站点预览/Gate A/Gate B fake deploy/verify→公众号导出→手工导出+回填→修订 stale+revise→Orca 53 字 fixture）、`test/integration/t13-backup-e2e.test.mjs`、`test/contract/t13-package-contract.test.mjs`、`test/fixtures/e2e/orca-article.md`；`README.md` 完整文档+L4 runbook；`docs/acceptance-matrix.md` AC-1..AC-12；`docs/t13-report.md`。
- 最新全量 npm test **176/176**（unit124+contract15+integration33+security4；suite-guard false/false/unchanged；`/tmp/pcw-t13-npmtest.log`）；Node24 176/176；probe 全 true+distMatchesBuild（dist f28ae653…/88214 B 不变）；independence/secret-scan 70/0；T13 负控 `/tmp/pcw-t13-negative-controls.log` 3 项红还原绿；npm pack dry-run 189 files 含 dist/docs/icon/cordis/README（`/tmp/pcw-t13-pack.json`）；T5/T7/T9/T10/T11/T12 回归保持。等 sa 评审 + qa 独立验证 → Phase 1 最终验收（qa 准出 + owner 确认）。
