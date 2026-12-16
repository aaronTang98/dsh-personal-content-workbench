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
- 新增 T10 测试 3 条（integration 2 + contract 1）；全量 `npm test` exit 0 **167/167**（unit 123 + contract 13 + integration 27 + security 4；suite-guard `ok:true unchanged:true existsBefore/After:false`；`/tmp/pcw-t10-final-npmtest3.log`）。
- 嵌入 Node 24.22.3 全量 **167/167** exit 0（`/tmp/pcw-t10-final-node24c.log`）。
- `npm run probe:dsh`：全 true（dist 未变 `35f43e1e7bb9b3992e53e7d42a577879b58482c75a2c96b663f14414c524df9b`/68454 B；`/tmp/pcw-t10-final-probe.log`）。
- `node scripts/check-independence.mjs`：67/0；`node scripts/secret-scan.mjs`：67/0。
- 边界：真实 `~/.dsh/personal-content-workbench` 不存在；真实 `vitepress-blog` `git status --porcelain` 为空（测试末尾断言）；main 仍 `1b788bd`（T10 未合并/未 push）；worktree 干净；无 `/tmp/pcw-test-*` 残留；未执行真实 deploy/push/对外写。

## 4. 偏差/说明与 T11 交接
- T10 测试为隔离集成/fixture 仓库验证，不执行真实 vitepress-blog 写入或真实 deploy；真实 deploy/push 待 owner 逐次确认（L4）。
- 预览/Gate A 审校结果从 `sync_yuque --review` 输出解析（JSON 或退出码 fallback）；未额外单独调用 review_article 以免重复审校；脚本缺失时 health 报告 `site.sync_script.missing`/`site.review_script.missing`。
- 子进程最小 env：sync/review 子进程 `PATH/HOME/+YUQUE_TOKEN`；git/npm/deploy 子进程 `PATH/HOME`（不发送 token，不传播其它 env）；适配器不直接 import child_process/fetch/定时器。
- 嵌入式宿主（Node24 测试）process.execPath 为 DSH 应用时默认使用 PATH 中 `node`；正常 Node 环境默认 process.execPath，或由 config.nodePath 覆盖。
- T10 未做：真实 deploy/push、运维看板、定时巡检、AI、docx、公众号 API；T11/T12 按 DAG 等 CEO 放行。
