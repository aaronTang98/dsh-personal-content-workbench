# T2–T4 最终集成分支与 P2 修复报告

> 分支：`m1/t1-foundation`（唯一最终分支；本地未 push/未合并 main `13db977`）
> Worktree：`/Users/tanglei/github-blog-workspace/dsh-personal-content-workbench-t1`
> 日期：2026-12-17
> 最终 HEAD：`a761f49`（P2）+ OBS-04 文档小修 commit（仅文档）；最终分支 `m1/t1-foundation`。
> 说明：T1 隔离硬防护（§13.3 + OBS-01 + OBS-03）已获 sa 复核通过；本报告记录 T2–T4 保留提交、T1 修复 commit 叠加位置、P2 审校版本盲区修复、DTO 裁定登记及最终全量验证。

## 1. 最终分支与新旧 commit 对照

最终分支 `m1/t1-foundation` 历史（**未改写/未重排任何已有提交**）：

| 顺序 | Commit | 内容 |
|---|---|---|
| 1 | `afb0487` | T1 可测性基座与数据层 |
| 2 | `8797f79` | T1 渠道种子 capabilities 小修（sa 复核通过） |
| 3 | `ea4a56f` | T2 领域核心（状态机/hash/选题文章/链接/版本 refresh/stale/revise/回滚） |
| 4 | `2275f76` | T3 确认门与审计（actors/events/confirm） |
| 5 | `4be0efb` | T4 队列/jobs/日志脱敏/产物与导出存储 |
| 6 | `b966d84` | T1 测试隔离硬防护 + OBS-01 + OBS-03（叠加在 `4be0efb` 之上） |
| 7 | `a761f49` | P2 修复：`evaluateReview` 审校版本盲区 + 回归测试 + DTO 裁定登记/报告 |
| 8 | 本 OBS-04 文档小修 commit（最终 HEAD，SHA 见交付消息） | 仅文档：更新 t1/t2/t3/t4 报告数字/最终分支状态/profile 表述（不改代码） |

新旧 SHA 对照：
- T1 隔离修复旧 SHA：`2287ecd`（在临时 T1-only 分支 `m1/t1-foundation` 上获 sa 复核通过的等价修复）；按 CEO 要求把该修复以 `b966d84` 叠加在保留 T2–T4 提交的最终分支 `4be0efb` 之上（内容为同一份 §13.3/§13.2 修复；相对 `2287ecd` 仅额外并入 T2–T4 `queue.test.mjs` restart 用例 fake-home 适配与 `docs/t1-report.md` 分支历史说明）。旧分支 `m1/t2-t4-draft @4be0efb`、临时 `m1/t1-fix-2287ecd @2287ecd` 仅作本地引用保留，不是最终分支、未 push。
- T2/T3/T4 提交保持 `ea4a56f` / `2275f76` / `4be0efb` 原 SHA 未变。
- 最终 HEAD 同时包含：T1 修复（§13.3 + OBS-01 + OBS-03）+ T2–T4（`4be0efb` 三提交）+ P2 修复。

## 2. P2 修复：审校/预检版本盲区

**缺陷（sa 独立复现）**：`src/host/domain/articles.js` 的 `evaluateReview` 默认按 article 取最近 `review.completed`/`preflight.completed`；v1 审校 `pass` → ready → v1 manual_done publication → refresh v2（stale、`needs_revision`）后，`updateStatus(needs_revision→ready)` 被旧 v1 审校放行（current=v2 从未审校）。

**修复**：
- 默认事件路径现在要求最新 `review.completed`/`preflight.completed` 事件必须属于当前版本：
  - `payload.versionId === currentVersion.id` 或 `payload.contentHash === currentVersion.contentHash` 才视为当前版本审校；若两者同时存在则必须一致；
  - 事件缺失版本标识（两者均无）→ `review_blocked(409)`，finding `review.missing`（视为无审校）；
  - 事件版本标识缺失/不匹配/相互矛盾 → `review_blocked(409)`，finding `review.stale_version`；
  - 匹配后继续走原审校结论/preflight checks/blockers 判定（匹配版本但存在 blocker 仍阻断）。
- 检查其它按事件判断审校/预检的位置：仅 `articles.js:evaluateReview` 一处读取 `review.completed`/`preflight.completed`（`events.js` 仅白名单登记；无其它同类判定处）。
- **T5 约定（本轮不实现 T5）**：T5 写 `review.completed`/`preflight.completed` 必须同时带 `versionId` 与 `contentHash`；`/articles/:id/review` 与 `/articles/:id/preflight` 路由按当前版本填写；T5 契约测试须覆盖。

**回归测试**（`test/unit/review-version.test.mjs`，2 条）：
1. 无审校 → `review_blocked`；v1 pass（带 versionId+contentHash）→ ready；v1 `manual_done` publication；refresh 生成 v2（stale=1、`needs_revision`）；用旧 v1 pass 执行 `updateStatus(needs_revision→ready)` **必须 409 `review_blocked` 且 finding `review.stale_version`**，状态保持 `needs_revision`；再写 v2 pass（versionId=v2.id + contentHash=v2.contentHash）→ ready 成功。
2. `preflight.completed`/`review.completed` 同规则：缺失版本标识 → `review.missing`；错误 versionId/contentHash 或两者矛盾 → `review.stale_version`；匹配 versionId+contentHash 且无 blocker → ready 成功；仅 contentHash 匹配也放行；匹配版本但 preflight 有 blocker → 仍阻断。
- 红证：修复前运行 `review-version.test.mjs` → 2/2 fail（`Missing expected exception`，`/tmp/pcw-t2-p2-red.log`）。
- 变异负控：禁用 P2 版本标识判断后运行回归 → 2/2 fail（`/tmp/pcw-t2-p2-negative-controls.log`）；还原后 2/2 pass。

## 3. DTO 裁定登记（T5 执行）

- 契约 §3.1 裁定：`/content-api/*` 响应 JSON **只输出 camelCase**；T2–T4 内部 DTO 的 snake_case 别名仅作内部/兼容保留，**不得**出现在 API 响应。
- T5 路由/序列化必须剥离 snake 别名并新增契约测试断言响应中无 snake_case 字段（如 `content_hash`/`yuque_doc_id`/`stale_to_version_id` 等）；请求别名仅接受契约明确列出的如 `channelTitleOverrides`。
- 本轮（T2–T4）不实现 T5、不改 T2–T4 内部 DTO；已同步 `docs/t2-report.md` 说明。

## 4. sa 已接受的偏差（不改）

- `confirm_tokens.gate` 存 `'A'|'B'`；`confirm_tokens.actor` 存 `${type}:${id}`。
- T4 取消写 `job.failed`（payload `cancelled:true`、status `cancelled`），不新增 `job.cancelled` 事件。
- 启动恢复将 queued+running 都置 `interrupted`（保守、不自动重跑）。
- `jobs` 表无 `channel_id`，同 `(articleId,channelId)` 串行锁为进程内；restart 不续跑故无需恢复锁。
- refresh 不变/回滚返回 `version:null`，回滚只写 `version.rollback_detected`；本地 `createVersion` 不触发 stale（仅 refresh 算法触发）。
- ready 默认读事件审校（修完版本过滤后即可）。

## 5. 最终全量验证（最终 HEAD）

- `npm test`（`scripts/run-tests.mjs` 包装 + suite guard）exit 0：
  - unit **89/89**（T1 45 + T2 20 + P2 2 + T3 9 + T4 13 = 89）；contract 1/1；integration 1/1；security 4/4（共 **95**）。
  - `[suite-guard] {"ok":true,"realProdPath":"/Users/tanglei/.dsh/personal-content-workbench","existsBefore":false,"existsAfter":false,"unchanged":true,"layers":[...all exitCode:0]}`。
  - 日志：`/tmp/pcw-t2-t4-final-npmtest.log`。
- 嵌入 Node 24.22.3：`test/unit` 89/89（exit 0）。
- `npm run probe:dsh`：ok=true；`buildRepeatable/distMatchesBuild/dirNameIndependent/dynamicIdGuard/packageName/bundlePatch/cordisPatchName` 全 true；`dist/client.js` sha256 `620352b3be26a64f906b6c340fc3afa7a100d88a9a6e17626167ad3f47a5b4ea`；两合成目录 `checkout-alpha-dir` / `completely-different-dir-beta` 构建哈希均等于 dist 且不泄漏目录名；日志 `/tmp/pcw-t2-t4-final-probe.log`、`/tmp/pcw-t1-build-independence.log`。
- `node scripts/check-independence.mjs`：0 违规（`/tmp/pcw-t2-t4-final-indep.json`）。
- `node scripts/secret-scan.mjs`：34 files，0 hits。
- 负控红证：
  - T1 隔离变异（最终分支 `b966d84`，`/tmp/pcw-t1-isolation-mutation.log`）：guard red；fake prod 仅 `/tmp/pcw-fake-home-mutation-*` 创建并清理；真实 `~/.dsh/personal-content-workbench` 前/中/后 `exists:false`；还原 guard 7/7 绿。
  - T2 `/tmp/pcw-t2-negative-controls.log`（4 项）、T3 `/tmp/pcw-t3-negative-controls.log`（5 项）、T4 `/tmp/pcw-t4-negative-controls.log`（6 项）此前均红后还原；P2 `/tmp/pcw-t2-p2-negative-controls.log`（2 项 red）。
- 边界：`~/.dsh/personal-content-workbench` 不存在；main 仍 `13db977` 未改、分支未 push/未合并、worktree 干净；`cordis.patch.yml` 未改；desktop `package.json`/`.dsh-market` 的 mtime/size 更新与运行中的 DSH/Orca 宿主自身活动一致（本仓库无 profile 写入代码；所有测试用 `/tmp` fake home；观察 `/tmp/pcw-t1-profile-guard.log`）；无 `/tmp/pcw-test-*` 残留。
- 证据：T1 报告 `docs/t1-report.md`；T2/T3/T4 报告 `docs/t2-report.md`、`docs/t3-report.md`、`docs/t4-report.md`；本报告 `docs/t2-t4-final-report.md`。
- OBS-04（文档小修，非阻断）：`docs/t1-report.md` §1/§7 的 `secret-scan` 数字已由 17 更新为最终 34 files/0 hits；§1 profile 表述已与 §8 统一（`cordis.patch.yml` 未改；desktop `package.json`/`.dsh-market` 03:11 外部宿主更新）；t2/t3/t4 报告已追加最终分支 HEAD/测试数说明（不改代码）。

## 6. T5 前置登记（不实现）

- `/content-api/*` serializer 仅 camelCase + 契约测试（剥离内部 snake 别名）。
- `POST /articles/:id/review` 与 `POST /articles/:id/preflight` 写 `review.completed`/`preflight.completed` 事件必须带 `versionId` 与 `contentHash`（当前版本）；测试覆盖 v1 pass 不放行 v2、v2 pass 可放行。
- T5 复用 T2–T4 的 `articles.updateStatus` 版本过滤；不绕过 `review_blocked`/`preflight_failed` 门禁。

## T5 后续状态（2026-12-17）

- T5 已在 `b45fb9d` 之上新增实现/测试 `e7d887d` + 评审阻塞修复 `c477c6a` + docs 同步提交（未改写 T1–T4 历史、未 push/未合并 main；main 已由 sa fast-forward 到 T5 最终 HEAD `526b1d5`，T6/T7 分支未合并 main）。
- T5 已落实本报告 §6 的 T5 前置：`/content-api/*` camelCase-only serialization + 契约测试；`review.completed`/`preflight.completed` 事件必带 `versionId`+`contentHash`（当前/指定版本）并复用 P2 版本绑定；确认门版本变化/digest/过期/重放/取消/预览/预检错误码与 stub 适配器流程；18 个 `content_*` 工具。
- 测试数更新：T5 新增 16 条 + 评审修复新增 6 条 + OBS-05 契约补强 1 条，全量 **118/118**（unit 91 + contract 7 + integration 16 + security 4）；嵌入 Node 24.22.3 118/118；`probe:dsh` 全 true（dist 未变 `620352b3…`）；independence 45 files 0 违规；secret-scan 45 files 0 hits；suite guard `existsBefore/After:false, unchanged:true`；OBS-02 真宿主冒烟见 `/tmp/pcw-t5-smoke/host.log`；OBS-05 契约测试补强提交 `3a125bb`（禁用 stripSnakeKeys 时契约测试本体红 `/tmp/pcw-t5-obs05-negative.log`）。评审修复：新增 `POST /publications/:id/gate-a-challenge`（工具 pending 取 Gate A token、重签作废旧 token、当前版本/预览校验）、preflight 强制评估/事件携带 site-vitepress 结果防部分预检绕过、拒绝非当前 versionId 请求；详见 `docs/t5-report.md` §2/§4/§6/§8。

## T6 后续状态（2026-12-17）

- T6 在 T5 最终 HEAD `526b1d5` 之上完成并单独提交：`src/client/api.js`、6 视图、PreflightList/ConfirmDialog/JobLog/ChannelSettings、`dist/client.js` 重建；真实 DSH+Chrome 面板访问 `/state` 通过；全量 **125/125**（unit 94 + contract 9 + integration 18 + security 4），Node24 125/125，probe 全 true（dist sha `f2e7b26b…`），independence 56/0、secret-scan 56/0；负控与证据见 `docs/t6-report.md`。

## T7 后续状态（2026-12-17）

- T7 在 T6 `a72846b` 之上完成并单独提交：语雀只读连接器 `src/host/sources/yuque.js`、真实 source 接线、importer 收口与 fixtures；mock fetch 错误矩阵/token/refresh 集成/真实 topic-pool 11 与 legacy 8 只读导入/负控通过；全量 **130/130**（unit 97 + contract 9 + integration 20 + security 4），Node24 130/130，probe 全 true，independence 57/0，secret-scan 57/0；报告 `docs/t7-report.md`。

## T6 评审修复后续（2026-12-17）

- T6 修复 commit（见交付消息）补齐 `/state`、`/articles/:id` publications 装饰字段（gateAChallengeAvailable/gateBChallengeAvailable/latestJobId）、PublishRun 取消显式 id、Dashboard 传 articleId+publicationId；T7 树不变。
- 修复后全量 **131/131**（unit 97 + contract 9 + integration 21 + security 4），Node24 131/131，dist sha `9b4225ab…`（61633 B），probe 全 true，independence 57/0，secret-scan 57/0；浏览器端到端 `/tmp/pcw-t6-ui-smoke/host.log`；负控 `/tmp/pcw-t6fix-negative-controls.log`；详见 `docs/t6-report.md` §5。

## T8 后续状态（2026-12-17）

- T8 公众号本地基线纯函数（design tokens/renderer/HTML gate/preflight/CLI/fixtures）已完成并提交；首个 T8 commit `48b8094` 为 OBS-07 t1–t4 报告同步补丁；T8 实现 commit 见交付消息；T7 树未变；T9 未开始（等 T8 评审+QA+CEO 放行）。
- 最新全量：`npm test` **149/149**（unit 113 + contract 11 + integration 21 + security 4），Node24 149/149，probe 全 true（dist 仍 `9b4225ab…`），independence 62/0，secret-scan 62/0；负控 `/tmp/pcw-t8-negative-controls.log`；CLI 正/负退出码 0/1（`/tmp/pcw-t8-final-cli-positive.log`、`/tmp/pcw-t8-final-cli-bad.log`）；详见 `docs/t8-report.md`。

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
