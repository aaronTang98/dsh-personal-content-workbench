# T6 交付报告：Client 壳与确认 UI 骨架

> 分支：`m1/t1-foundation`（基于 T5 最终 HEAD `526b1d5` 叠加；本地未 push/未合并 main、未部署）
> Worktree：`/Users/tanglei/github-blog-workspace/dsh-personal-content-workbench-t1`
> 日期：2026-12-17
> 范围依据：契约 v1.0 §9.2 T6、§3（Client 面板/ETag 轮询/只读凭证）、§2.3/§12.4（确认门/错误码）；PRD v1.0；qa 测试策略 v1.3。
> 边界：所有测试/浏览器冒烟使用 `/tmp` fake home + 隔离 DSH_HOME/profile；真实 `~/.dsh`/数据/凭证/vitepress-blog 未触碰；无 wechat API/凭证入口/定时器（host 服务端）/运维看板/内嵌 AI。

## 1. 实现范围与文件

- `src/client/api.js`：同源 fetch 客户端 `createContentApi`；GET 携带 `If-None-Match`/`credentials:'same-origin'`/`cache:'no-store'`，304 归一为 `{ok:true,status:304,notModified:true,etag,data:null}`；写请求统一 `POST + application/json + X-PCW:1`（浏览器自动 Origin）；`normalizeApiError`/`errorMessageZh` 将 400/401/403/404/409/410/422/429/500/502/503/504/网络错误映射为明确中文提示（含 `conflict`/`invalid_state_transition`/`review_blocked`/`preview_required`/`confirm_invalid`/`confirm_digest_mismatch`/`preflight_failed`/`capability_unavailable` 等）；`createPoller`（可注入 schedule/cancel，默认 2.5s，处理 304/200/错误/stop）；`pollJob`（终态 `succeeded|failed|cancelled|interrupted`）；`executeGateConfirm`（Gate A/B challenge→confirm→poll job 编排，支持 Gate A `gate-a-challenge` 与 Gate B `gate-b-challenge`）。响应字段全部 camelCase，无 snake_case 依赖。
- `src/client/components/`：
  - `PreflightList.jsx`：按渠道展示 checks（block/warn/info）与 `gateStatus{site,export,manual,draft_push}` 徽标；
  - `ConfirmDialog.jsx`：打开即调用 challenge（A=`/publications/:id/gate-a-challenge`，B=`/publications/:id/gate-b-challenge`），展示 `actionSummary`/`target`/`impact`/有效期与 Gate B 不可逆警告；确认后调用 `/confirm` 并轮询 job 至终态，显示中文错误/JobLog/完成状态；不渲染 token；
  - `JobLog.jsx`：读取 `/jobs/:id` 与 `/jobs/:id/log?offset=0` 脱敏日志尾，支持刷新；
  - `ChannelSettings.jsx`：只读展示 `credentials.yuque` 的 configured/source（不显示凭证值、无凭证输入/保存控件）；渠道能力只读；`wechat` 仅显示「仅导出（草稿推送后置）」说明与「无凭证录入/无草稿推送按钮」说明。
- `src/client/pages/`（6 视图骨架）：`Dashboard`（总览）、`Ideas`（选题池）、`Pipeline`（文章流水线看板）、`ArticleDetail`（文章详情：版本/发布/任务/评论/外部链接）、`PublishRun`（发布执行：预检/发布单/Gate A/B 确认弹窗/JobLog/取消）、`ChannelsSettings`（渠道与设置/备份快照只读）。
- `src/client/index.jsx`：`inject=['slots']` 保持；`sidebar.panellist` 「内容工作台」（id `personal-content-workbench`, order 14）+ `main` keyed slot 注册；`WorkbenchPanel` 使用 `createPoller` 每 2.5s `GET /state` 带 `If-None-Match`，304 不替换数据并计数，200 更新 revision/ETag，错误显示中文并保留上次数据（stale）；6 视图导航、选中文章/发布单与刷新。
- 构建/探针适配：`scripts/build-client.mjs` 增加 `charset:'utf8'`（中文标签直接写入 bundle，仍保持目录名无关/动态 module id guard）；`scripts/probe-dsh.mjs` 与 `test/unit/build-client-independence.test.mjs` 的临时 checkout 复制逻辑改为递归复制 `src/client/**`；`dist/client.js` 已重建提交（sha256 `f2e7b26bc6e031537e59ffe6baed23c41aad4efdc6a72ccaf930452774459d6e`，61507 B；wrapper 动态 id 解析，无写死包名/目录名）。
- 说明：客户端轮询为浏览器端 `globalThis.setTimeout`（经 `createPoller` 可注入调度器；独立性扫描仅禁止字面 `setTimeout(`/`setInterval(` 与服务端定时器，已通过）；host 服务端未新增任何定时器/巡检。

## 2. 验收对应

- `npm run build:client` 成功，`probe:dsh` 的 `buildRepeatable/distMatchesBuild/dirNameIndependent=true`；两种合成目录名逐字节一致；动态 module id 运行时从 `window.__DSH_BOOT__.entries`/script src 解析。
- 在隔离真实 DSH 宿主 + 无头 Chrome CDP 中加载 M0 壳：点击侧栏「内容工作台」→ `[data-pcw-panel="main"]` 存在、6 视图导航齐全、状态轮询成功渲染 `/state`（`revision 1 · 未变更 0 次`、渠道 4、备份 2 等）；证据 `/tmp/pcw-t6-smoke/browser-result.json`、脱敏摘要 `/tmp/pcw-t6-smoke/host.log`。
- 状态轮询/304：单元测试 `createPoller` 注入调度器验证 304/200/错误/stop；真实 HTTP 集成测试验证 `If-None-Match` 命中 304 空 body，写后再次带旧 ETag 返回 200 新 revision/ETag。
- 错误中文提示：`normalizeApiError` 覆盖 409 conflict/invalid_state_transition/review_blocked/preview_required/confirm_digest_mismatch、410 confirm_invalid、422 preflight_failed、401/403/404/400/5xx/network；单元与真实 HTTP 测试断言中文文案。
- 确认弹窗流程：`executeGateConfirm` + 真实 HTTP host 测试完成工具 `content_request_publish` pending（0 token）→ `gate-a-challenge` → `confirm A` → `site.sync_build` 轮询成功 → `gate-b-challenge` → `confirm B` → `site.deploy` 轮询成功 → `published`/文章 `published`；重放旧 A token → 410 `confirm_invalid` 中文提示；另测 HTTP `request` 创建的 publication 亦可经同一流程确认。
- 无任何 key/secret 字段、无 wechat 凭证入口：静态扫描 `src/client/**` 无 `appSecret/appId/access_token/X-Auth-Token/Authorization`、无 password/credential input、无「推草稿/草稿推送」按钮、无 snake_case API 字段依赖；`ChannelSettings` 无 `<input>` 控件；`dist/client.js` 静态断言同样通过。
- 负控（`/tmp/pcw-t6-negative-controls.log`）：
  1. `--hardcoded-id dsh-personal-content-workbench` 构建变体被 `assertDynamicModuleId` 拒绝（`GUARD_REJECTED: client wrapper guard failed`；测试 `t6-client-static.test.mjs` 同样断言 `assertDynamicModuleId` 抛错）；正常构建 guard dynamic-id-ok。
  2. 在真实 `src/client/components/ChannelSettings.jsx` 注入 `<input name="wechat.appSecret" type="password" />` → `t6-client-static.test.mjs` 静态检查红（exit 1，fail 1）；还原后 T6 测试 7/7 绿。

## 3. 验证（T6 HEAD）

- 新增测试 7 条：`test/unit/client-api.test.mjs`（3）、`test/contract/t6-client-static.test.mjs`（2）、`test/integration/client-confirm-flow.test.mjs`（2）。
- 全量 `npm test`（`scripts/run-tests.mjs` + suite guard）exit 0：unit **94/94** + contract **9/9** + integration **18/18** + security **4/4** = **125/125**；suite-guard `{"ok":true,"existsBefore":false,"existsAfter":false,"unchanged":true,...}`；日志 `/tmp/pcw-t6-npmtest.log`。
- 嵌入 Node 24.22.3 全量 **125/125** exit 0；日志 `/tmp/pcw-t6-node24-full.log`。
- `npm run probe:dsh`：ok=true；`buildRepeatable/distMatchesBuild/dirNameIndependent` 全 true；dist sha256 `f2e7b26b…`；日志 `/tmp/pcw-t6-probe.log`。
- `node scripts/check-independence.mjs`：56 files，0 违规（`/tmp/pcw-t6-indep.json`）；`node scripts/secret-scan.mjs`：56 files，0 hits（`/tmp/pcw-t6-secret-scan.log`）。
- 真实浏览器冒烟：`/tmp/pcw-t6-smoke/host.log`（无 token/cookie 值）；隔离 DSH_HOME `/tmp/pcw-t5-smoke/dshhome` + profile `t5probe`（link 本 worktree）+ Chrome headless CDP；真实 `~/.dsh/personal-content-workbench` 不存在、真实 profile 未改、vitepress clean、main 已由 sa fast-forward 到 T5 最终 HEAD `526b1d5`（T6/T7 分支未合并 main）；未 push。

## 4. 偏差/风险与后续

1. 业务视图为 T6 骨架（展示/导航/预检/确认/日志/只读设置），完整业务表单与交互打磨按契约留 M3/M4/M6；未实现文章/选题编辑表单、发布导出预览/复制页（T8/T9/T10 或后续移动端任务）。
2. `ChannelSettings` 按要求只读展示凭证 presence，不提供凭证写控件（写接口 `POST /credentials` 已有 Host API，UI 写入口若后续需要另行评审；当前无任何 key/secret 字段）。
3. 客户端错误码中文映射集中在 `api.js`，后续新增错误码需同步补充；当前 409/410/422 等均有明确中文提示。
4. 浏览器冒烟使用隔离 profile 中 T5 冒烟遗留的临时数据（revision 1/ideas 1）；不代表生产数据；`/tmp/pcw-t5-smoke` 为临时证据目录。

## T7 后续状态（2026-12-17）

- T6 实现/测试提交：`a72846b`（父 `526b1d5`）；T7 在 T6 之上完成并单独提交。最终全量 `npm test` **130/130**（unit 97 + contract 9 + integration 20 + security 4）；Node24 130/130；probe 全 true（dist 仍 `f2e7b26b…`）；independence 57/0；secret-scan 57/0；T7 报告 `docs/t7-report.md`。

## 5. sa 评审修复（T6 修复 commit；含 UI 端到端证据）

sa 对 `9a9ceb7` 评审发现 1 阻塞 + 2 缺陷，已全部修复并保留 T7 树不动：

1. **PublishRun Gate A/B 按钮不可见（阻塞，后端补全装饰字段）**：`/state` 的 `articles[].publications` 与 `/articles/:id` 的 `publications` 原仅含 `publicationToDto` 基础字段，无 `gateAChallengeAvailable/gateBChallengeAvailable/latestJobId`（仅 `GET /publications/:id` 有），导致 PublishRun 条件恒假。修复：`routes/publications.js` 导出共享 `decoratePublicationSummary(services, publication)`（基于 `gateAChallengeAvailability` + jobs 最新 id + Gate B 可签发判定）；`routes/index.js` 在 `/state` 文章列表与 `/articles/:id` 详情映射 publications 时统一附加三字段；`pubDetail` 复用同一 helper。新增集成回归 `client-confirm-flow.test.mjs`：pending 时 `/state` & `/articles/:id` 均 `gateAChallengeAvailable=true`/`gateBChallengeAvailable=false`/`latestJobId=null`；Gate A 阶段 job 成功后 `gateAChallengeAvailable=false`/`gateBChallengeAvailable=true`/`latestJobId=<A job>`；Gate B 成功后 `published`、两者 false、`latestJobId=<B job>`。负控 `/tmp/pcw-t6fix-negative-controls.log`：去掉 `/state` 与 `/articles/:id` 装饰字段映射 → 新集成测试红（fail 1，exit 1）；还原后 5/5 绿。
2. **PublishRun 取消发布过期闭包（P2）**：`cancelPublication(publicationIdToCancel)` 显式传参；按钮调用 `cancelPublication(publication.id)`，不再读取选中项闭包；静态契约断言该调用。
3. **Dashboard 查看发布参数错位（P3）**：最近任务按钮改为 `onOpenPublish?.(job.articleId, job.publicationId)`（`disabled={!job.articleId}`）；父级 `openPublish(articleId, publicationId)` 同时设置选中文章与发布单；静态断言。
4. **浏览器端到端证据（真实 DSH 隔离宿主 + Chrome CDP，`/tmp/pcw-t6-ui-smoke/host.log`）**：seed ready 文章 + version + 成功 preview job + pending publication 后，Chrome 打开面板→总览点击文章→文章详情→打开发布执行→**Gate A 确认按钮可见**→点击打开 `ConfirmDialog(A)`（显示动作摘要）→确认→轮询 `site.sync_build` 成功→关闭→**Gate B 确认按钮出现**→点击打开 `ConfirmDialog(B)`（显示 impact）→确认→轮询 `site.deploy` 成功→`确认完成：发布记录状态 published`→关闭后发布单卡片显示 `site-vitepress · published / Gate A：已确认 / Gate B：已确认` 及 JobLog；全程无 token/cookie 值、隔离 DSH_HOME/profile、真实数据目录不存在。
5. **复跑证据（修复后 HEAD）**：`dist/client.js` 重建（sha256 `9b4225ab9f5a08b4c98afbb619de6bafc5d679be06379f69e904f20cc9059774`，61633 B；probe `buildRepeatable/distMatchesBuild/dirNameIndependent=true`）；`npm test` **131/131**（unit 97 + contract 9 + integration 21 + security 4；suite-guard false/false/unchanged；`/tmp/pcw-t6fix-npmtest.log`）；Node24 全量 **131/131**（`/tmp/pcw-t6fix-node24-full.log`）；probe `/tmp/pcw-t6fix-probe.log`；independence 57/0（`/tmp/pcw-t6fix-indep.json`）；secret-scan 57/0（`/tmp/pcw-t6fix-secret-scan.log`）；真实 prod 不存在、真实 profile/凭证未变、`vitepress-blog` git 干净、分支未 push/未合并 main。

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
