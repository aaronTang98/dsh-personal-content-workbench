# T4 队列/jobs/日志/脱敏/产物存储 — 实现报告

- 最终分支状态（T2–T4 + T1 修复 + P2 修复后，OBS-04）：`m1/t1-foundation`；历史 `afb0487`→`8797f79`→T2 `ea4a56f`→T3 `2275f76`→T4 `4be0efb`→T1 修复 `b966d84`→P2 修复 `a761f49`→OBS-04 文档小修（最终 HEAD 见交付消息）。最终全量 `npm test` exit 0：unit **89/89** + contract 1/1 + integration 1/1 + security 4/4 = **95**；Node24.22.3 unit 89/89；`secret-scan` 34 files 0 hits；`probe:dsh` 全 true（dist sha256 `620352b3…`，`dirNameIndependent:true`）；详见 `docs/t2-t4-final-report.md`。

- 分支：`m1/t1-foundation`（基于 T3 `2275f76`；本地提交，不 push/不合并）
- 范围：`src/host/domain/{queue,jobs,logging,redact,artifacts,exports}.js`；不做具体渠道 job 执行逻辑。

## 交付
- `domain/redact.js`：保留 T1 哨兵/正则脱敏，新增 `redactValue` 递归脱敏（敏感键名 token/secret/password/authorization/cookie/apiKey 及嵌套对象/数组），正则幂等且不破坏 JSON（忽略已 `[REDACTED]`，不吞引号/换行）。
- `domain/logging.js`：`createLoggingService({logsDir,secretsRegistry,dataDir,maxFileBytes,maxJobLogs,defaultTailBytes,maxReadBytes,fsOps})`；每 job 独立 `<logsDir>/<jobId>.log`（jobId 白名单校验，禁路径穿越）；写入前 `redactText`；单文件默认上限 5MB（超限保留尾部 UTF-8 边界 + `[truncated]` 标记）；`readTail(jobId,{offset,limit})` 默认尾读 64KB / 最大 256KB，返回 `{offset,nextOffset,truncated,text}`，offset 分块与 UTF-8 边界对齐（不产生 U+FFFD、不丢字符）；`prune()` 保留最近 200 份（按 mtime 裁剪）；日志路径相对 dataDir 写入 jobs.log_path。
- `domain/jobs.js`：`createJobsService` 持久化/事件/状态机：`createRecord/get/getRow/findByKey/list/listQueuedRows/listActive/listRecent/countByStatuses/markStarted/markProgress/markSucceeded/markFailed/markCancelled/markInterrupted/recoverInterrupted`；payload/result/error 脱敏后落库；事件 `job.queued`/`job.started`/`job.succeeded`/`job.failed`/`job.interrupted`（actor 默认 `{type:'system',id:'queue'}`）；启动 `recoverInterrupted()` 将遗留 queued/running 置 `interrupted` + `finished_at` + error，写 `job.interrupted`，不自动重跑。
- `domain/queue.js`：`createQueueService({jobs,logging,clock,ids,queueConfig})`；默认并发 2（读取 `queue.maxConcurrent`）；同 `(articleId,channelId)` 串行（不同键可并行，容量空出后 FIFO）；`enqueue` 入队/事件/调度；`waitForJob/waitForIdle` 无定时器；超时用 `AbortSignal.timeout` + `AbortSignal.any` kill/abort 并将 job 置 `failed`（`job_timeout`，`result.timedOut=true`，写日志）；`cancel` 支持 queued/running → `cancelled`，running 触发 abort；`retryPrepare(jobId,{handler})` 仅允许 `site.preview_build|wechat.prepare|manual-export.prepare`（失败/中断/取消态），其它类型（含 `site.deploy`、`site.sync_build`）409 `not_retryable`；`dispose()` 中断活动中 job 并清理内存 handler/waiters；服务对象保留 `maxConcurrent/jobTimeoutDefaults` 兼容 T1 `services.queue` 断言，`services.queueConfig` 为原始配置。
- `domain/exports.js`：`assertSafeRelativePath`（拒空/绝对/反斜杠/`..`/`.`/空段/NUL）、`isPathInside`、`resolveSafePath`（符号链接逐段校验并解析真实路径在根内，返回保留词法根的路径）、`validateExportChannelId/Date/Slug/Filename`、`resolveExportDirPath`；`createExportsService({exportDir,dataDir,secretsRegistry,fsOps})`：`resolveDir` 按 `<exportDir>/<channelId>/<YYYY-MM-DD>-<slug>`，`resolveFile` 后缀白名单（html/md/json/png/jpg/jpeg/webp/txt/log），`ensureDir`、`writeTextFile`/`writeMeta` 写入前脱敏（meta 递归脱敏，无哨兵），`writeBinaryFile`；拒绝符号链接逃逸。
- `domain/artifacts.js`：`createArtifactsService`：`register` 校验 kind 白名单、相对路径安全、meta 递归脱敏，落 artifacts 表并写 `artifact.created`；`list/get`；`resolveFile(id)` 要求相对路径经 dataDir 安全解析后真实文件位于 artifactsDir 或 exportsDir 内、后缀白名单、拒符号链接逃逸，返回 `{path,mime,size,relativePath,suffix}`（路径保留词法根，真实路径做根校验）。
- `app.js` 接入：`services.logs/logging`、`services.artifacts`、`services.exports`、`services.jobs`、`services.queue`（队列服务）、`services.queueConfig`、`services.recoveredJobs`；启动恢复 running/queued → interrupted；`dispose()` 先 `queue.dispose()` 再关闭 DB。

## 测试
- 新增：`test/unit/queue.test.mjs`（5）、`test/unit/jobs-log.test.mjs`（5）、`test/unit/artifacts-exports.test.mjs`（3），共 13 条。
- 红证：实现前 3 文件 7 条全失败（`/tmp/pcw-t4-red.log`：模块缺失/服务未接入）；实现中修正脱敏正则幂等（避免二次脱敏破坏 JSON）、artifact 返回词法路径、`retryPrepare` 改 async 后全绿。
- 绿：`npm test` 全绿（unit 82 + contract 1 + integration 1 + security 4 = 88）；`check:independence` 0 违规；嵌入 Node 24.22.3 unit 82/82。
- 负控变异（`/tmp/pcw-t4-negative-controls.log`，已还原）：
  1. 并发强制改 1 → 并发用例红；
  2. 去掉同 `(articleId,channelId)` 锁 → 串行用例红；
  3. 关闭脱敏 → 哨兵/日志用例红；
  4. 允许 `..` 路径穿越 → 路径安全用例红；
  5. 去掉 `retry-prepare` 白名单 → 不可逆 job 重试用例红；
  6. 去掉 UTF-8 边界对齐 → 分块读取用例红。
- 内置负控：超时 abort（handler 永不 resolve 仍被标记 failed + timedOut）、取消 queued/running、重启 running/queued → interrupted 不重跑、日志跨 UTF-8 分块无损重组、单文件截断标记/保留裁剪、符号链接逃逸与后缀白名单拒绝、meta/日志/事件/错误无哨兵。

## 说明/偏差
- 事件白名单（§2.7）没有 `job.cancelled`：队列取消写 `job.failed`（payload `{cancelled:true,reason}`），job 状态为 `cancelled`。
- 启动恢复把 `queued` 与 `running` 都置 `interrupted`（避免重启后卡在 queued；契约明确 running→interrupted，本实现更保守且不自动续跑）。
- `jobs` 表无 channel_id 列：`(articleId,channelId)` 串行锁仅在队列进程内存维护（入队/运行期间有效；重启后不自动重跑，无需恢复锁）；payload/payload_json 不注入 channelId。
- 日志/导出/产物均用注入 `fsOps` 合并真实 fs；路径安全测试覆盖 `/tmp`（macOS `/private/tmp`）符号链接/真实路径比较。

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

- T11 手工渠道 manual-export（jianshu/generic 真实适配器+每渠道导出包 md/html/meta/images/copy-checklist、图片资产门禁、mark-published 回填校验/幂等/事件、任务/链接/stale 回归）与 T12（18 个 content_* 工具全量接线核对、Client AI 辅助入口/修订任务看板/外部链接 UI/手工导出与回填 UI、dist 重建 sha `405e4d66…`/88996 B）已完成，基于 T10 最终 `aae494d` 新增 T11/T12 commits；未 push/未合并 main，T13 冻结。
- 最新全量 npm test **176/176**（unit124+contract15+integration33+security4；`/tmp/pcw-t11t12-npmtest.log`）；Node24 176/176；probe 全 true+distMatchesBuild/dirNameIndependent；independence/secret-scan 70/0；T11 负控 `/tmp/pcw-t11-negative-controls.log` 3 项红还原绿；T5/T7/T9/T10 回归保持；真实环境零触碰；报告 `docs/t11-report.md`、`docs/t12-report.md`。

## T13 后续状态（2026-12-17）

- T13 M7（E2E 演练支持/备份恢复复查/安全扫描/打包文档/AC 证据矩阵）已完成，基于 T11/T12 最终 `b83ffc5` 新增 T13 commit；未 push/未合并 main，真实环境零触碰，未执行真实 deploy/push/真实语雀写。交付：`test/integration/t13-e2e.test.mjs`（`npm run test:e2e`，选题导入→refresh→预检→站点预览/Gate A/Gate B fake deploy/verify→公众号导出→手工导出+回填→修订 stale+revise→Orca 53 字 fixture）、`test/integration/t13-backup-e2e.test.mjs`、`test/contract/t13-package-contract.test.mjs`、`test/fixtures/e2e/orca-article.md`；`README.md` 完整文档+L4 runbook；`docs/acceptance-matrix.md` AC-1..AC-12；`docs/t13-report.md`。
- 最新全量 npm test **176/176**（unit124+contract15+integration33+security4；suite-guard false/false/unchanged；`/tmp/pcw-t13-npmtest.log`）；Node24 176/176；probe 全 true+distMatchesBuild（dist 405e4d66…/88996 B 不变）；independence/secret-scan 70/0；T13 负控 `/tmp/pcw-t13-negative-controls.log` 3 项红还原绿；npm pack dry-run 189 files 含 dist/docs/icon/cordis/README（`/tmp/pcw-t13-pack.json`）；T5/T7/T9/T10/T11/T12 回归保持。等 sa 评审 + qa 独立验证 → Phase 1 最终验收（qa 准出 + owner 确认）。
