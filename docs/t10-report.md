# T10 交付报告：站点渠道（临时 clone 预览 / Gate A sync+build / Gate B deploy / verify / health）

> 分支 `m1/t1-foundation`，基于 T9 最终 `1b788bd` 新增 T10 commits；main 仍 `1b788bd`；未 push/未合并；T11+ 冻结。
> 依据：契约 v1.0 §9.2 T10、§3.4、§4.3、§3.1/§3.2、§2.6/§2.7、§13；PRD AC-3/AC-4。
> 边界：测试全部使用 `/tmp` 临时 git 仓库 fixture + fake home；真实 `vitepress-blog` 只读未改（测试末尾断言 `git status --porcelain` 为空）；真实 `~/.dsh`/profile/数据/凭证未触碰；不执行真实 deploy/push/对外写；不调用语雀/微信/GitHub 真实 API；无定时器/docx/微信 API/凭证入口。

## 1. 实现
- `src/host/channels/site-vitepress/adapter.js` 由 T5 stub 替换为真实适配器（保留 `deps.exec`/`deps.fetch`/`credentials` 注入回退）：
  - **preflight**：保留 `site.meta.draft`（blog:false/status:draft/internal）、`site.meta.yuque_sync_false` 阻断覆盖；新增站点本地图片存在性检查 `site.assets.missing`（blog/public 绝对/相对图）；不触网、不写盘。
  - **prepare → `site.preview_build`**：`git clone --quiet --local <blogRepoDir> <dataDir>/tmp/site-preview-*` 一次性临时副本，`node_modules` 软链（缺失报错不自动 npm install）；副本内执行与 Gate A 同 ABI `node scripts/sync_yuque.mjs --doc <yuqueDocId> --strict --review --write --force --build`；捕获 stdout/stderr 到 job 日志（脱敏）、退出码、失败/超时；解析审校输出 `{ok,errors,warnings}`；收集 commitBefore/After、`git status --porcelain -uall` changedFiles（过滤 node_modules）、`.vitepress/dist/ai/<date>-<slug>.html` artifactPaths；写 `artifacts`（`kind:'site_preview'` 摘要 JSON 文件）与 job summary（versionId/contentHash）；finally 清理临时副本，真实仓库零变更；失败不登记 artifact/不写真实仓库。
  - **Gate A (`gateA`) → `site.sync_build`**：仅在 Gate A 确认后对配置 `blogRepoDir` 执行同一 sync/build 命令；cwd=blogRepoDir；最小 env 仅 `PATH`/`HOME` + `YUQUE_TOKEN`（从 credentials `yuque.token` 解析，不泄漏其它 process.env/凭证）；超时可配（previewTimeoutMs，默认 300s），非 0/超时抛错记录失败；不 deploy、不自动重试；记录 commit/变更/artifact/review/logPath（`normalizeGateResult` 接入既有 Gate A 结果与 buildEvidenceHash）。
  - **Gate B (`publish`) → `site.deploy`**：仅 Gate B 确认后执行配置 `deployCommand`（默认 `['npm',['run','deploy']]`，测试用注入 exec 假 deploy runner；本任务未执行真实 deploy/push）；cwd=blogRepoDir；最小 env 仅 PATH/HOME（不携带 YUQUE_TOKEN 或其它凭据，不传播 process.env）；超时默认 600s，失败/超时抛错（超时 `outcomeUnknown=true` 路由置 outcome_unknown=1，失败回退 article ready）；不自动重试；成功后 `target_url` 优先 options.targetUrl 或 `<siteBaseUrl>/ai/<date>-<slug>.html`；只读 `git ls-remote <pagesRepoUrl> refs/heads/master` 解析 `deploySha`（失败/缺失则 null + `deployShaSource='unavailable'`，不伪装成功）；不执行 fetch/push。
  - **verify/health**：verify 使用既有 `/publications/:id/verify` + 注入 fetch 记录 verify_http_status/事件；`healthCheck` 只读检查 blogRepoDir 存在、sync/review 脚本存在、node/git/npm 可用（`--version`/path）、仓库 clean/dirty 与当前分支；`remote=1` 额外只读 `git ls-remote pagesRepoUrl`；不 deploy、不写仓库、不 fetch/push；缺仓库返回 healthy=false + `site.repo.missing`。
  - 嵌入式宿主 process.execPath 非 node（Electron/DSH）时默认 node 回退到 PATH 中 `node`，避免最小 env 下宿主 wrapper 依赖私有 env。
- 接线：`app.js` 在 credentials 后创建默认适配器并传入 `exec/credentials/secretsRegistry/dirs/fsOps`；`routes/index.js` prepare handler 与 `routes/publications.js` Gate A/B handler 将 queue `log` 传入 adapter 以便同步/部署输出写入 job 日志。
- 配置沿用契约 §3.4：blogRepoDir/pagesRepoUrl/siteBaseUrl/branch/nodePath/npmPath/syncScript/reviewScript/buildCommand/deployCommand/previewTimeoutMs/deployTimeoutMs 等；无凭证写入新入口（YUQUE_TOKEN 由既有 credentials store 提供）。
- 测试：`test/integration/t10-site-adapter.test.mjs`（2 条：主流程 preview 临时副本真实仓库零变更→Gate A 真实配置仓 sync/build→Gate B fake deploy+ls-remote+verify+health+最小 env token；负例 yuque_sync:false 阻断、预览失败无 artifact/真实仓库 clean、Gate A 失败 publication failed 不重试、Gate B deploy 失败/超时不重试与 outcomeUnknown、health 缺仓库）、`test/contract/t10-site-contract.test.mjs`（1 条静态契约：无 child_process/fetch/timers/微信 API/凭证/docx/push、注入 exec、临时 clone、健康只读）。

## 2. 验收/负控（`/tmp/pcw-t10-negative-controls.log`，5 项均红后还原，恢复 3/3 绿）
1. 去掉 `yuque_sync:false` 保护 → 负例测试红（fail 1）；
2. `gateA` 跳过 sync/build（stub） → 主流程测试红（fail 2）；
3. 传播额外 `process.env` 到子进程 → 最小 env/无泄漏断言红（fail 1）；
4. deploy 失败/超时自动重试一次 → 不重试断言红（deployCalls=2 / fail 1）；
5. 预览在真实配置仓库执行而非临时副本 → 真实仓库 clean 断言红（fail 1）。
负控日志：`/tmp/pcw-t10-negative-controls.log`。

## 3. 验证（T10 干净 HEAD）
- 新增 T10 测试 3 条（integration 2 + contract 1）；全量 `npm test` exit 0 **167/167**（unit 124 + contract 15 + integration 27 + security 4；suite-guard `ok:true unchanged:true existsBefore/After:false`；`/tmp/pcw-t10-final-npmtest3.log`）。
- 嵌入 Node 24.22.3 全量 **167/167** exit 0（`/tmp/pcw-t10-final-node24c.log`）。
- `npm run probe:dsh`：全 true（dist 未变 `35f43e1e7bb9b3992e53e7d42a577879b58482c75a2c96b663f14414c524df9b`/68454 B；`/tmp/pcw-t10-final-probe.log`）。
- `node scripts/check-independence.mjs`：70/0；`node scripts/secret-scan.mjs`：70/0。
- 边界：真实 `~/.dsh/personal-content-workbench` 不存在；真实 `vitepress-blog` `git status --porcelain` 为空（测试末尾断言）；main 仍 `1b788bd`（T10 未合并/未 push）；worktree 干净；无 `/tmp/pcw-test-*` 残留；未执行真实 deploy/push/对外写。

## 4. 偏差/说明与 T11 交接
- T10 测试为隔离集成/fixture 仓库验证，不执行真实 vitepress-blog 写入或真实 deploy；真实 deploy/push 待 owner 逐次确认（L4）。
- 预览/Gate A 审校结果从 `sync_yuque --review` 输出解析（JSON 或退出码 fallback）；未额外单独调用 review_article 以免重复审校；脚本缺失时 health 报告 `site.sync_script.missing`/`site.review_script.missing`。
- 子进程最小 env：sync/review 子进程 `PATH/HOME/+YUQUE_TOKEN`；git/npm/deploy 子进程 `PATH/HOME`（不发送 token，不传播其它 env）；适配器不直接 import child_process/fetch/定时器。
- 嵌入式宿主（Node24 测试）process.execPath 为 DSH 应用时默认使用 PATH 中 `node`；正常 Node 环境默认 process.execPath，或由 config.nodePath 覆盖。
- T10 未做：真实 deploy/push、运维看板、定时巡检、AI、docx、公众号 API；T11/T12 按 DAG 等 CEO 放行。

## 5. T10 评审修复（2026-12-17；最终以本节为准；修复 commit 见交付消息）

sa 对 `d9e1015` 评审发现 P2/P3，已修复：
1. **预览绑定真实仓库状态（P2）**：adapter `prepare` 在 clone 前读取真实 `blogRepoDir` 的 `git rev-parse HEAD` + `git status --porcelain --untracked-files=all`（过滤 node_modules、排序归一化），存入 preview job summary/artifact：`repoHeadBefore`/`repoDirtyBefore`/`repoStatusBefore`；新增 `repoState()` 只读快照；`publications.js` 新增 `previewMatchesCurrentRepo`（真实 adapter 下比较当前 HEAD/dirty/status 与预览记录；stub adapter 保留旧逻辑兼容 T5），在 `POST /publications/request`、`POST /publications/:id/gate-a-challenge`、Gate A `confirm` 均校验，不一致返回 409 `preview_required`，不 enqueue `site.sync_build`、不消费 token；预览时若本身 dirty 按同一 dirty 摘要比较。回归：preview 后新增 untracked/新 commit → request 409；request 后新增 untracked → gate-a-challenge/confirm 409 且无 sync job；恢复一致后同一 token 确认 Gate A 成功。
2. **yuque.token fail-closed（P2/P3）**：`resolveToken` 缺失/读取异常抛 `credential_missing`（409）；`prepare` 在任何 clone/sync 子进程前、`gateA` 在 git/sync 子进程前先解析 token；缺失时 preview job failed、无 sync 子进程/无 artifact/临时目录清理/真实仓库不变；Gate A job failed → publication failed、文章回 ready、无写仓；deploy/git 子进程仍仅 PATH/HOME 无 token。回归：无凭证 preview job 失败 `credential_missing` 且 fake exec 无 sync；direct `gateA` 缺失/读取异常均 `credential_missing` 无子进程。
3. **health node 检查（P3）**：改用 `exec.run(nodePath(), ['--version'])` 判可用，不再对 `nodePath='node'` 误报 `site.node.unavailable`；主流程 health 断言无 node/npm unavailable。
4. **默认 deploy 使用 npmPath（P3）**：未显式配置 `deployCommand` 时默认 `[npmPath(), ['run','deploy']]`；主流程以 fake-npm 验证 deploy 调用命令为配置 npmPath。
5. **preflight reference-style 图片 + 路径边界（P3 建议）**：`site.assets.missing` 改用 markdown-it 解析（含 reference/collapsed/shortcut），候选限制在 `blogRepoDir` 或 `blogRepoDir/public` 内且拒绝 `..` 段；reference 缺图 preflight block + prepare 422。
- 新增 T10 评审修复回归测试 1 条（T10 集成测试第 3 条）；负控 `/tmp/pcw-t10fix-negative-controls.log`（4 项均红后还原，T10 4/4 绿）：去掉仓库状态比较→红 fail1；去掉凭证 fail-closed→红 fail1；默认 deploy 忽略 npmPath→红 fail1；禁用 reference 图片解析→红 fail1；原 5 项负控 `/tmp/pcw-t10-negative-controls.log` 保持。
- 全量（干净新 HEAD）：T10 测试累计 4 条（integration 3 + contract 1）；`npm test` **168/168**（unit123+contract13+integration28+security4；suite-guard false/false/unchanged；`/tmp/pcw-t10fix-npmtest.log`）；Node24 **168/168**（`/tmp/pcw-t10fix-node24.log`）；probe 全 true（dist 仍 `35f43e1e…`/68454 B；`/tmp/pcw-t10fix-probe.log`）；independence 70/0（`/tmp/pcw-t10fix-indep.json`）；secret-scan 70/0（`/tmp/pcw-t10fix-secret-scan.log`）；T5/T7/T9 回归保持；真实 vitepress-blog 干净；真实环境零触碰。

## 6. T10 QA 复验缺陷修复：BUG-20261217-09（站点 job 日志未捕获子进程 stdout/stderr）（2026-12-17；最终以本节为准）

QA 对 `dfbc880` 复验发现 BUG-20261217-09：`runCommand` 传给 `deps.exec.run` 的是 `onStdout/onStderr`，而 `createExec` 只支持 `onLog(text, stream)`；且命令返回后未转发 `result.stdout/stderr`，导致 preview/Gate A/deploy job 日志仅有 `$ command` 行，缺少审校输出/stderr 根因，`redactText` 脱敏路径实际未执行（失败诊断缺失）。

修复：`runCommand` 改为传入 `onLog: (chunk, stream) => forward(chunk, stream)`（实时转发 stdout/stderr，stderr 前缀 `[stderr]`，全部经 `logLine` → `redactText` 脱敏）；对注入/假执行器未调用 onLog 的情况，命令返回后 fallback 将 `result.stdout`/`result.stderr` 经 `logLine` 脱敏写入日志（标记 `[stdout]`/`[stderr]`），避免重复又覆盖 mock；超时/失败抛错前同样已记录已有输出；token 经 secretsRegistry 脱敏不会写入 logs/events。

回归（T10 集成测试内新增断言）：fixture sync 输出 `sync ok`、`TOKEN_PROBE=<token>`、审校 JSON（warnings `['fixture-warning']`）与 stderr `fixture stderr line` → preview job 日志包含审校 warning/stderr/token probe 行且不含明文 token；Gate A job 日志同样包含输出+stderr 且 token 脱敏；preview 失败 job 日志包含 fixture stderr `sync failed fixture`；Gate B 成功日志包含 `fake deploy ok`、deploy 失败日志包含 `deploy boom`；断言 job 日志长度 >397B（不再只有命令行）。负控 `/tmp/pcw-t10-bug09-negative-controls.log`：去掉 stdout/stderr 转发与 fallback → T10 日志断言红（fail 1），还原后 T10 4/4 绿。

全量（干净新 HEAD）：`npm test` **168/168**（unit123+contract13+integration28+security4；suite-guard false/false/unchanged；`/tmp/pcw-t10bug09-npmtest.log`）；Node24 **168/168**（`/tmp/pcw-t10bug09-node24.log`）；probe 全 true（dist 仍 `35f43e1e…`/68454 B）；independence/secret-scan 70/0；原 5+4 项负控保持；T5/T7/T9 回归保持；真实 vitepress-blog/环境零触碰；main 仍 `1b788bd`，未 push/未合并；T11/T12 冻结。

### 6.1 脱敏加固与直接收集器回归（最终补充）

- 审校 findings 递归 `redactDeep`（review errors/warnings 中的 token 也脱敏）；新增直接 adapter 日志收集器测试（绕过 queue/logging 二次脱敏）：fixture sync 返回含 TOKEN_PROBE/token stderr/审校 warning token 的 stdout/stderr，直接 log collector 必须收到 stdout/stderr 且不含明文 token，review findings 不含明文 token；同时断言 preview/Gate A 的 jobs/events DB 查询无 token。
- 负控 `/tmp/pcw-t10-bug09-negative-controls.log` 两类均红后还原：① 去掉输出转发/fallback → 日志断言红（fail 1）；② 去掉 `redactText`/`redactDeep` 脱敏 → 直接收集器测试红（fail 1）；还原后 T10 5/5 绿，原 5+4 项负控保持。
- 最终全量：T10 测试 5 条（integration 4 + contract 1）；`npm test` **176/176**（unit123+contract13+integration29+security4；suite-guard false/false/unchanged；`/tmp/pcw-t10-redact-npmtest.log`）；Node24 **176/176**（`/tmp/pcw-t10-redact-node24.log`）；probe 全 true（dist 仍 `35f43e1e…`/68454 B）；independence/secret-scan 70/0；真实环境零触碰；main 仍 `1b788bd`；T11/T12 冻结。

## T11/T12 后续状态（2026-12-17）

- T11 手工渠道 manual-export（jianshu/generic 真实适配器+每渠道导出包 md/html/meta/images/copy-checklist、图片资产门禁、mark-published 回填校验/幂等/事件、任务/链接/stale 回归）与 T12（18 个 content_* 工具全量接线核对、Client AI 辅助入口/修订任务看板/外部链接 UI/手工导出与回填 UI、dist 重建 sha `405e4d66…`/88996 B）已完成，基于 T10 最终 `aae494d` 新增 T11/T12 commits；未 push/未合并 main，T13 冻结。
- 最新全量 npm test **176/176**（unit124+contract15+integration33+security4；`/tmp/pcw-t11t12-npmtest.log`）；Node24 176/176；probe 全 true+distMatchesBuild/dirNameIndependent；independence/secret-scan 70/0；T11 负控 `/tmp/pcw-t11-negative-controls.log` 3 项红还原绿；T5/T7/T9/T10 回归保持；真实环境零触碰；报告 `docs/t11-report.md`、`docs/t12-report.md`。

## T13 后续状态（2026-12-17）

- T13 M7（E2E 演练支持/备份恢复复查/安全扫描/打包文档/AC 证据矩阵）已完成，基于 T11/T12 最终 `b83ffc5` 新增 T13 commit；未 push/未合并 main，真实环境零触碰，未执行真实 deploy/push/真实语雀写。交付：`test/integration/t13-e2e.test.mjs`（`npm run test:e2e`，选题导入→refresh→预检→站点预览/Gate A/Gate B fake deploy/verify→公众号导出→手工导出+回填→修订 stale+revise→Orca 53 字 fixture）、`test/integration/t13-backup-e2e.test.mjs`、`test/contract/t13-package-contract.test.mjs`、`test/fixtures/e2e/orca-article.md`；`README.md` 完整文档+L4 runbook；`docs/acceptance-matrix.md` AC-1..AC-12；`docs/t13-report.md`。
- 最新全量 npm test **176/176**（unit124+contract15+integration33+security4；suite-guard false/false/unchanged；`/tmp/pcw-t13-npmtest.log`）；Node24 176/176；probe 全 true+distMatchesBuild（dist 405e4d66…/88996 B 不变）；independence/secret-scan 70/0；T13 负控 `/tmp/pcw-t13-negative-controls.log` 3 项红还原绿；npm pack dry-run 189 files 含 dist/docs/icon/cordis/README（`/tmp/pcw-t13-pack.json`）；T5/T7/T9/T10/T11/T12 回归保持。等 sa 评审 + qa 独立验证 → Phase 1 最终验收（qa 准出 + owner 确认）。
