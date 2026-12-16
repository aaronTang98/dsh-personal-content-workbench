# T1 可测性基座与数据层 — 实现报告

> 任务：Phase 1 / T1（契约 §9.2 T1 + §13 M0 裁决修订 + QA 测试策略 v1.4）
> 分支：`m1/t1-foundation`（从 `main` `13db977` 新建独立 worktree `/Users/tanglei/github-blog-workspace/dsh-personal-content-workbench-t1`；本地提交，不 push）
> 日期：2026-12-17
> 范围：本轮只做 T1；未实现 T2 领域状态机、T5 业务路由、渠道适配器、client 6 视图或任何微信 API/凭证。

## 1. 结论摘要

- **T1 全部验收点通过**：
  - 测试：`unit 40/40`、`contract 1/1`、`integration 1/1`、`security 4/4`（共 46 条，`npm test` exit 0）。
  - 同一套 `test/unit` 在 DSH 宿主嵌入 Node **24.22.3** 下也通过（40/40）。
  - `npm run check:independence` exit 0（仅扫描 `package.json` + `src/`，0 命中；空 src 通过、注入违规可红）。
  - `npm run test:secret-scan` exit 0（17 files 0 hits；临时哨兵正控 exit 1）。
  - `npm run probe:dsh` exit 0（build 可重复、dist 一致、动态 module id 守卫、bundle 字段）。
  - `npm run build:client` 产出 `dist/client.js` 8068 B，sha256 `b26163273c3ca7dcb7ff323d5554eb15d5c8f597a688cbfc6581e802a7d063f8`，两次构建一致。
  - 隔离 DSH 0.3.0-rc.2 真实宿主冒烟通过：T1 bundle 经 `/tmp` 隔离 profile 加载，带 token cookie `GET /content-api/ping` → 200 JSON；无 cookie → 401 `unauthorized` JSON；坏 Host → DSH 层 403 `forbidden`；跨站 Origin POST → 403 `forbidden`；未知路由 → 404 `not_found`；数据目录建在 `/tmp`（证据 `/tmp/pcw-t1-smoke/host.log`）。
- **负控全部有红证**：5 项变异负控（临时改坏实现 → 对应用例必红 → 还原）全部被测试抓住，日志 `/tmp/pcw-t1-negative-controls.log`；另有内置负控用例（损坏迁移、快照夹带哨兵、生产路径守卫、`yuque.token` 直写 DSH 凭证映射、信任栅栏缺失头等）。
- **边界状态**：最终 `~/.dsh/personal-content-workbench` 不存在；真实 `~/.dsh/profiles/desktop/{package.json,cordis.patch.yml}` 未修改（mtime 仍为 02:27:35 / 01:19:46）；无 `/tmp/pcw-test-*` 残留。说明：在「禁用守卫」变异负控运行期间，守卫测试的生产路径用例曾短暂创建 `~/.dsh/personal-content-workbench/`（只有新库 `workbench.db` 与 `pre-migrate-v0` 快照），已立即删除并确认不存在（见 §6）。

## 2. 环境与隔离

| 项 | 值 |
|---|---|
| DSH | `/Applications/DeepSeek Harness.app` 0.3.0-rc.2；宿主嵌入 Node v24.22.3（Electron 44.11.5） |
| 测试运行器 | Node 内置 `node --test`；系统 Node v26.5.0；同时验证宿主嵌入 Node 24.22.3 |
| Worktree | `/Users/tanglei/github-blog-workspace/dsh-personal-content-workbench-t1`（分支 `m1/t1-foundation`，基于 main `13db977`） |
| 真实 profile/数据 | `~/.dsh` 未改；未创建 `~/.dsh/personal-content-workbench`；未触碰 `vitepress-blog`、外部写接口、微信凭证/API |
| 测试隔离 | `test/helpers/temp-env.mjs` 用 `fs.mkdtempSync('/tmp/pcw-test-')`；`process.once('exit')` 兜底清理；测试结束 `/tmp/pcw-test-*` 残留 0 |
| 隔离宿主冒烟 | `DSH_HOME=/tmp/pcw-t1-smoke/dshhome`、`PCW_DATA_DIR=/tmp/pcw-t1-smoke/data`，profile `t1probe` 用 `link:` 指向 T1 worktree；测后已停进程，证据 `/tmp/pcw-t1-smoke/host.log` |
| 依赖 | 运行时按契约锁定：`markdown-it@15.1.0`、`@resvg/resvg-js@2.6.2`、`sharp@0.35.6`；dev：`esbuild@0.28.2` |

## 3. 交付文件

| 文件 | 内容 |
|---|---|
| `src/host/app.js` | `createWorkbench({config,deps})` 容器（返回 `{services, handler, tools, dispose, ready}`）、`resolveConfig`（默认值 < 插件配置/`<dataDir>/config.json` < `PCW_*` env < 直接 config；`deps.dataDir` 最终覆盖）、DEFAULT_CONFIG、目录解析、测试守卫 |
| `src/host/http.js` | `createContentApiHandler({services,config})`：T1 骨架（信任栅栏 → `/content-api/ping` 200 → 404/405/503/500 JSON 封套；无审计写入） |
| `src/host/trust.js` | 四项本地栅栏（Host/Origin-Referer/X-PCW/JSON Content-Type）+ 可选 `sessionChecker` + `connection.admit({method,headers,socket,url})`（401/403/owner 映射）；无 `requestRejection` |
| `src/host/tools/schema.js` | raw JSON Schema 子集校验（`type/oneOf/properties/required/additionalProperties/items/enum/const` + annotations）与 `assertContentToolDefinition` |
| `src/host/tools.js` | `createContentTools(services)`（T1 返回 `[]`，T5 填充 18 个 content_*）、`registerContentTools(ctx, tools)`（校验+注册+失败回滚+disposer） |
| `src/host/dsh/credentials.js` | `createCredentialStore({backend,filePath,legacyTokenFile,secretsRegistry,allowedKeys,dsh})` → `{get,set,delete,has,describe}`；默认 `file`（`<dataDir>/secrets.json` 0600、目录 0700、tmp+rename 原子写、拒绝过宽权限）；`memory` 测试后端；可选 `dsh` 后端仅合法键映射（默认 record `personal-content-workbench/yuque-token`，支持 ref `YUQUE_TOKEN`，`yuque.token` 映射直接拒绝）；legacy 只读回退；逻辑键白名单仅 `yuque.token` |
| `src/host/dsh/config.js` | `savePluginConfig`（优先 `configEditor.edit`；EACCES/权限错误干净降级 `<dataDir>/config.json` 原子写 0600；非权限错误上抛）、`readConfigFallback`/`writeConfigFallback` |
| `src/host/domain/schema.js` | 表/快照常量、`DEFAULT_CHANNELS` 种子（site-vitepress/wechat/jianshu/generic；site-vitepress `canUpdate:true`/`irreversibleActions:['deploy']`，wechat `canDraft:false/secretKeys:[]/draftPushImplemented:false/note:'仅导出（草稿推送后置）'`） |
| `src/host/domain/migrations/001_initial.sql` | Phase 1 全部表与索引（含 `ideas.column/source_refs/visual_note`、`articles.channel_overrides`、`tasks.type`、`confirm_tokens.action_digest`、`publications` 部分唯一索引、`article_versions` 唯一、`entity_links` 唯一、`tasks.idempotency_key` 唯一等） |
| `src/host/domain/db.js` | `openDatabase`（`journal_mode=WAL`、`busy_timeout=5000`、`foreign_keys=ON`）、`migrationsFromDisk`/`runMigrations`（迁移前快照、事务、失败回滚且抛 `migration_failed`）、`seedChannels`/`loadChannels`、`createDbService`（`transaction(fn)` 成功后 `meta.revision+1` + `updated_at`，失败回滚）、`initializeDatabase`（迁移+种子+startup 快照） |
| `src/host/domain/snapshot.js` | `pcw-snapshot/v1` 构建/校验/序列化/写盘（注册哨兵命中即拒绝 `secret_leak` 且不落盘）、`storeSnapshot`（文件名按 reason，裁剪统一保留最近 10 份）、`listSnapshots`/`readSnapshotFile`/`readSnapshotById`（防路径穿越）、`restoreSnapshot`（confirm:true、pre-restore 快照、单事务清空+导入、discard confirm_tokens、清空 jobs、`meta.revision = revision+1`、写 `snapshot.restored` 事件）、`applyStartupSnapshot`（仅 revision != last_snapshot_revision 时写并更新 last_snapshot_revision） |
| `src/host/domain/redact.js` | `createSecretsRegistry` / `redactText`（已知值 + `access_token=`/`secret=`/`X-Auth-Token`/`Authorization` 正则）/ `assertNoSecrets` |
| `src/host/domain/paths.js` | 默认数据目录、生产目录守卫（`NODE_ENV=test` + 生产路径且无 `PCW_ALLOW_PROD_DATA=1` 抛 `production_data_dir_forbidden`；CLI `--allow-prod`）、目录派生/覆盖 |
| `src/host/domain/exec.js` | 默认 `{run(cmd,args,{cwd,env,timeoutMs,onLog}) -> {exitCode,stdout,stderr,timedOut,signal}}`（`AbortSignal.timeout` 超时，无 `setTimeout`） |
| `src/host/index.js` | DSH 薄适配入口：`name='personal-content-workbench'` + `apply(ctx, pluginConfig)`；`ctx.inject(['connection','connection.authentication'])` 懒作用域、`ctx.inject(['webServer'])` 注册 `/content-api`（`auth:'anonymous'`）、`ctx.inject(['tools'])` 注册工具、`ctx.effect` 清理；连续 apply 幂等（先清理旧 workbench/route/tool）；早期 `connection`/credentials 不可用不崩 |
| `src/client/index.jsx`、`scripts/build-client.mjs`、`icon.svg`、`cordis.patch.yml` | 复用 M0 最小 bundle 骨架（侧栏+主面板占位；动态 module id 包装 + `assertDynamicModuleId` 守卫；产物已构建提交） |
| `scripts/snapshot-export.mjs` / `scripts/snapshot-restore.mjs` | 独立 CLI；`--data-dir`/`--out`/`--in`/`--yes`；生产目录无 `--allow-prod` 拒绝且不创建；restore 写 pre-restore 快照并校验 `format/schema_version` |
| `scripts/check-independence.mjs` | 仅扫描 `package.json` + `src/`；支持 `--root <dir>`；禁止其它插件名/未允许依赖/非白名单 import/定时器/`ctx.schedule`/`requestRejection`；空 src 通过 |
| `scripts/secret-scan.mjs` | 默认扫描 `src/`+`package.json`；支持传路径；哨兵/常见 key/私钥模式；发现命中 exit 1 |
| `scripts/probe-dsh.mjs` | T1 轻量 bundle/build 契约探针（完整 M0 DSH 探针报告保留在 `docs/m0-probe-report.md`） |
| `scripts/check-wechat-html.mjs` | T8 前的基线 HTML 门禁占位（禁 script/style/iframe/form/div/style=/on*） |
| `test/helpers/{temp-env,make-workbench,create-test-host}.mjs` | `makeTempEnv()` / `makeWorkbench()` / `createTestHost()`（真 `127.0.0.1:0` HTTP server，返回 `{url,port,close,services,handler,workbench,request,env}`） |
| `test/unit/*.test.mjs` | db-migration、injection-config、credential-store、trust-fence、snapshot、snapshot-cli、scope-guards、tool-schema、exec |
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
| 测试隔离 `makeTempEnv()` mkdtemp | ✅ | `temp-env.mjs`；所有测试在 `/tmp/pcw-test-*`，跑完残留 0 |
| 守卫 `NODE_ENV=test` 生产目录抛错 | ✅ | `production_data_dir_forbidden`；拒绝发生在创建目录前；allow 标志纯函数校验；变异负控可红 |
| 注入 clock/ids/credentials(memory)/fetch/exec/channels stub 等 | ✅ | `injection-config.test.mjs` 覆盖 clock/ids/randomBytes/fetch/exec/credentials/adapters/channels/resolveActor/trust/queue/fsOps/openDb/deps.config/sessionChecker/exportDir；默认 exec 测试覆盖正常/超时/退出码 |
| `test:unit`/`test:contract` 可空跑通过 | ✅ | `node --test "test/<layer>/**/*.test.mjs"` 无匹配时 exit 0（已验证空 glob）；当前两层有真实测试 |
| `check:independence` 对空 src 通过 | ✅ | `scope-guards.test.mjs` 建临时空 src root → exit 0；注入违规 → exit 1 并命中对应 violations |
| 快照 CLI 临时目录可用 + 拒绝无 `--allow-prod` 写生产目录 | ✅ | `snapshot-cli.test.mjs`：export/restore 往返；无 `--yes` 拒绝；生产路径无 `--allow-prod` 拒绝且不创建目录 |
| §13 credentials 默认 file/0600/0700/原子/重启可读/legacy 只读 | ✅ | `credential-store.test.mjs` 全项；过宽权限文件被拒绝；legacy 文件不被修改；`describe().source ∈ file/legacy-file/none/dsh`（memory 后端报告 `file` 以符合枚举） |
| §13 dsh 后端合法键映射 + 禁原样 `yuque.token` | ✅ | record/ref 映射往返；adapter 永不收到 `yuque.token`；raw 映射创建即抛 `invalid_dsh_credential_key`；变异负控可红 |
| §13 信任栅栏两层（有/无 connection，401/403 映射，无 requestRejection） | ✅ | `trust-fence.test.mjs`：无 connection 四项正负控；有 connection `admit` 事实形状/401/403/owner/非 owner/异常；仅含 requestRejection 的假 connection 不会被调用；HTTP 正负控；栅栏失败无 events/revision 变化；503 `migration_failed` |
| §13 configEditor 双热重载幂等 + EACCES 降级 | ✅ | `scope-guards.test.mjs` 连续两次 `apply` 仅 1 条路由、无重复迁移/快照、旧 DB 关闭、cleanup 移除路由；`savePluginConfig` EACCES → `config.json` 0600；config.json 读取与优先级测试 |
| §13 启动早期服务未就绪不崩 | ✅ | `scope-guards.test.mjs` 缺失 webServer/tools/connection 时 apply 正常；connection + connection.authentication 晚到后懒生效（401→200）；数据层与 credentials 的 lazy 取值不依赖 DSH credentials |
| 渠道种子 capabilities 契约（§4.1） | ✅ | `db-migration.test.mjs`/`db-contract.test.mjs`：site-vitepress `canUpdate:true`、`irreversibleActions:['deploy']`；wechat `note:'仅导出（草稿推送后置）'`、`tier:'export'`、`canDraft/canPublish/canUpdate/draftPushImplemented:false`、`secretKeys:[]` |
| §13 工具 raw JSON Schema + 注册形状 | ✅ | `tool-schema.test.mjs` 允许/拒绝关键字；`assertContentToolDefinition`；`registerContentTools` 注册/清理/无效回滚；`createContentTools` 为数组（T5 填充） |
| §13 客户端模块 id 动态解析与构建守卫 | ✅ | `build:client` 复现 sha256；`probe:dsh` 断言 `assertDynamicModuleId` 拒绝写死 id、dist 与 build 一致、cordis patch name 逐字一致；M0 真浏览器双 id/负控证据见 `docs/m0-probe-report.md` |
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
- **负控副作用与清理**：第 1 项变异（禁用守卫）运行时，守卫测试传入生产路径，被变异实现错误放行并短暂创建了 `~/.dsh/personal-content-workbench/`（仅含新库与 pre-migrate 快照）；随后测试因 `existedBefore=false, actual=true` 失败暴露，已立即 `rm -rf` 删除该目录并确认 `~/.dsh/personal-content-workbench` 不存在；真实 desktop profile 的 `package.json`/`cordis.patch.yml` 未被触碰（mtime 保持不变）。教训：涉及生产路径的变异负控应配合 fake fs 或断言前检查，避免真实写入。

## 7. 复跑命令与结果

```bash
cd /Users/tanglei/github-blog-workspace/dsh-personal-content-workbench-t1
npm install
npm run build:client                 # 8068 B; sha256 b26163273c3ca7dcb7ff323d5554eb15d5c8f597a688cbfc6581e802a7d063f8
npm test                             # unit 40 + contract 1 + integration 1 + security 4, exit 0
node scripts/check-independence.mjs  # ok, violations []
node scripts/secret-scan.mjs         # ok, hits []
npm run probe:dsh                    # ok, buildRepeatable/distMatchesBuild/dynamicIdGuard/...
# 嵌入 Node 24.22.3 复核：
DSH_DESKTOP_NODE_EXECUTABLE="/Applications/DeepSeek Harness.app/Contents/MacOS/DeepSeek Harness" \
  "/Applications/DeepSeek Harness.app/Contents/Resources/runtime/bin/node" --test "test/unit/**/*.test.mjs"  # 40/40
```

- 真实宿主冒烟：`/tmp/pcw-t1-smoke/host.log`（隔离 DSH_HOME/profile，`link:` T1 worktree；接口结果见 §1）。
- 变异负控日志：`/tmp/pcw-t1-negative-controls.log`。

## 8. 边界、清理确认与风险

- **边界确认**：未改 main、未 push、未合并；未触碰 `vitepress-blog`、外部写接口、微信凭证/API、其它插件数据目录；`~/.dsh/profiles/desktop/{package.json,cordis.patch.yml}` 未改；`~/.dsh/personal-content-workbench` 最终不存在（见 §6 负控副作用说明）；无 `/tmp/pcw-test-*` 残留；隔离宿主进程已停止，证据保留在 `/tmp/pcw-t1-smoke`（可 `rm -rf /tmp/pcw-t1-smoke` 清理）。
- **留给后续任务的范围边界**：T2 业务状态机/hash/ideas/articles/links 服务；T5 18 个 `content_*` 工具与全部 `/content-api/*` 路由（T1 仅 `/content-api/ping` + 404 骨架）；T6 Client 6 视图；T8 完整微信 HTML gate（当前 `check:wechat-html` 为基线占位）；T10 站点 exec 使用 `exec` 默认实现。
- **风险/注意**：
  1. `configEditor` 双热重载已用连续 apply 模拟通过，但 DSH 真实 profile 热重载（写 `cordis.patch.yml` + watcher）在 T1 未再次跑（M0 已验证 configEditor 行为）；T5 接线设置保存时应重跑隔离 DSH 冒烟。
  2. `snapshot-restore` CLI 在空目录会先迁移建表再导入（预写 pre-restore 空快照），与 API 恢复路径（表已存在）行为一致但多一次迁移快照；符合"CLI 不依赖 DSH"要求。
  3. `test:secret-scan` 默认仅扫 `src/`+`package.json`（避免把测试里的哨兵常量误报）；运行时 DB/日志/导出哨兵扫描由测试/后续 T4/T7 的路径参数覆盖。
  4. `dsh` credentials 后端仅实现适配与单测（可选、未接入 DSH 实际 credentials 服务）；M1 生产默认 `file` 后端，符合 §13。
  5. `/tmp/pcw-t1-smoke` 证据目录未自动删除；按需清理，不影响真实 `~/.dsh`。
