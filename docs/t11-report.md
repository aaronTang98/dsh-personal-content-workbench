# T11 交付报告：手工渠道 manual-export + 轻量任务看板 + 外部链接

> 分支 `m1/t1-foundation`，基于 T10 最终 `aae494d` 新增 T11 commit；T12 随后单独 commit；未 push/未合并 main；T13 冻结。
> 依据：契约 §9.2 T11、§4.4、§3.3、§2.3/§2.4/§2.7、PRD AC-7；测试隔离 `/tmp` + fake home；不执行外部写/不写真实环境。

## 实现
- `src/host/channels/manual-export/presets.js`：jianshu/generic 预设（名称/平台提示）。
- `src/host/channels/manual-export/adapter.js`：T5 stub 替换为真实手工导出：
  - `preflight`：contentChecks + 剥离 frontmatter 后正文空检查 + 图片资产门禁（`manual.assets.unresolved`/`manual.image.size` 阻断 export/manual/draft_push；`inspectWechatAssets` 支持本地/reference 图片与 resolveAssets 时远程解析）；不触网写。
  - `prepare`（`manual-export.prepare`）：解析正文/frontmatter meta；`resolveWechatAssets` 解析四来源、sharp 压缩 ≤1MB、失败/404/超大 `preflight_failed` 阻断且不写产物；在 `<exportDir>/<channelId>/.staging-*` 写入 `article.md`（图片重写为 `images/001-<hash8>.<ext>`）、`article.html`（完整 HTML + 本地图片）、`meta.json`（title/summary/slug/date/topic/sourceUrl/externalLinks/versionHash/channelId/preset/generatedAt/images 有序/preflight）、`copy-checklist.md`（标题/摘要/图片顺序清单/平台提示/人工发布步骤/manual_done 回填指引）、`images/` 有序文件；原子替换目标 `<exportDir>/<channelId>/<YYYY-MM-DD>-<slug>/`，旧目录备份换入并清理；写图片缓存；无 docx、无密钥/凭证；返回 artifacts（`manual_export`、`manual_checklist`）与 summary（exportDir/files/imageCount/images/meta）。
  - `publish` 抛 `capability_unavailable`（手工渠道不支持系统发布）；`healthCheck` 只读导出目录；无外部 API/定时器。
- 接线：`makePrepareHandler` 传 `channelId` 给 adapter（使导出目录按 jianshu/generic 区分）；`/prepare` 与 `mark-published` 对 manual-export/wechat 预检传 `resolveAssets:true`；`ARTIFACT_KINDS` 增加 `manual_export`/`manual_checklist`。
- 复用既有 mark-published 回填与任务/链接领域：URL 校验（http/https，空/非法 400 field=url 不写库）、manual gate 阻断 422 不写 publication、`manual_done` + confirm_by/published_at/manual_published_by + 事件 + 文章 published、重复同 key 同 URL 幂等不重复事件、site-vitepress 回填 409 capability_unavailable；tasks 仅 revise|content（ops 400），revise 任务含 fromVersionId/relatedVersionId/channelIds；stale 含 manual_done（刷新新版本标 stale 并生成 revise 任务）；links 规范化/非法 URL 拒绝/link.added+link.removed 事件。
- 测试：`test/integration/t11-manual-export.test.mjs`（1 条综合覆盖导出包/无 docx 无密钥/generic 预设/mark-published 校验幂等事件/文章 published/site 409/tasks ops/links 事件/stale manual_done+revise 任务/坏图 manual gate 422 无 job/export/publication）。
- 负控 `/tmp/pcw-t11-negative-controls.log`：① manual-export 输出 article.docx → T11 测试红；② mark-published 跳过 manual gate → 坏图用例红；③ tasks 接受 ops → 测试红；还原 T11+T12 测试 2/2 绿。
- 验证（T11 commit）：npm test 170/170（unit123+contract13+integration33+security4）；Node24 170/170；T5/T7/T9/T10 回归保持；真实环境零触碰。

## T11/T12 评审修复（2026-12-17；最终以本节为准；修复 commit 见交付消息）

- T11 healthCheck 只读化：`manual-export` `healthCheck` 不再 `mkdirSync`，改为 exists/stat/access 检查：导出目录缺失返回 `manual.export_dir.missing`（warn，healthy=true，不创建），非目录/不可读写返回 block；测试断言缺失目录调用后仍不存在。
- T12 AI 辅助提示词：新增纯模块 `src/client/aiAssistPrompt.js`，`buildAiAssistPrompt` 明确列出 18 个 `content_*` 工具（说明以只读/本地准备为主、无 confirm/deploy/凭证/删除/恢复）、写入「发布需人工确认」与“AI 不能确认 Gate A/B、不能 deploy、不能回填 mark-published、不能写凭证、不得绕过预检/审校”，并逐条包含 revise 任务旧版本→新版本与受影响渠道。
- T12 会话打开降级：移除未验证的 `dispatchEvent('dsh:open-session')` 判定；`openAiAssistSession` 仅调用可注入的已验证 `hostBridge.openSession({prompt})`（Promise/返回 ok/false/抛错均处理）；无 bridge/返回 false/抛错时自动复制提示词并显示只读提示词，状态明确写“降级/未检测到接口/打开失败”，绝不宣称已打开；`AiAssistEntry` 支持 `hostBridge` prop/`window.__PCW_HOST_BRIDGE__` 注入。
- 新增 `test/unit/t12-ai-assist.test.mjs`（1 条）：提示词含 18 工具+发布需人工确认+修订任务旧新版本/渠道；bridge 可用调 bridge 不调复制；无 bridge/复制不可用/bridge 返回 false/抛错均降级复制或只读提示词且不宣称 opened。更新 T12 client contract 断言无 dispatchEvent/CustomEvent 且 dist 含新文案；更新 T11 测试 health 只读。
- 负控 `/tmp/pcw-t11t12fix-negative-controls.log` 3 项均红后还原绿：① 提示词去工具/发布需人工确认 → unit 红 fail1；② 无 bridge 宣称 opened → unit 红 fail1；③ manual health 创建目录 → T11 红 fail1。
- 最终验证（干净新 HEAD）：T11 集成 1 + T12 contract 1 + T12 unit 1；全量 npm test **176/176**（unit124+contract15+integration33+security4；suite-guard false/false/unchanged；`/tmp/pcw-t11t12fix-npmtest.log`）；Node24 **176/176**（`/tmp/pcw-t11t12fix-node24.log`）；probe 全 true+distMatchesBuild/dirNameIndependent（dist `f28ae653e9335f8f2d15e42a19c92f134333dae5197ee6b4f86ed0d0e6777de3`/88214 B；`/tmp/pcw-t11t12fix-probe.log`）；independence/secret-scan 实际 **70/0**（新文件 `aiAssistPrompt.js`+`t12-ai-assist.test.mjs`；`/tmp/pcw-t11t12fix-indep.json`、`/tmp/pcw-t11t12fix-secret.log`）；T11 3 项负控保持；真实环境零触碰；T13 冻结。
- 观察：UI 为静态契约+构建检查+纯逻辑 helper 单测，无真实浏览器 click/表单 E2E（按 sa P3 留 T13 E2E 说明）。

## T11/T12 QA 复验缺陷修复：BUG-20261217-10（2026-12-17；最终以本节为准；修复 commit 见交付消息）

QA 对 `0e99e1a` 复验发现 T12 工具层两处未复用 HTTP/领域门禁接线，已修复：
- (a) `content_prepare_channel`（tools.js）：manual-export 渠道（wechat/jianshu/generic/manual-export）与 HTTP `/prepare` 一致合并 `resolveAssets:true`；远程 404 图片在工具预检即抛 `preflight_failed`（含 `manual.assets.unresolved`），不再 enqueue `manual-export.prepare` job、无导出/产物。
- (b) `content_request_publish`（publications.js `requestPendingPublicationTool`）：site 渠道改用 `previewMatchesCurrentRepo` 校验预览与真实仓库 HEAD/dirty/status；预览后真实仓库新增 untracked/变更时工具抛 `preview_required`，不创建 pending publication/confirm token；恢复一致后工具正常返回 pending，结果不含 token/gateA（HTTP Gate A challenge/confirm 门禁保持）。
- 新增集成测试 `test/integration/t12-tools-gates.test.mjs`（1 条：manual 远程 404 工具/HTTP 均 422 无 job/export；site repo dirty 工具/HTTP 均 preview_required 无 publication/token；恢复后 tool pending 无 token）。负控 `/tmp/pcw-t12-bug10-negative-controls.log`：① 工具 manual 缺 resolveAssets → 工具测试红 fail1；② request 工具缺 repo 状态绑定 → 工具测试红 fail1；还原后 1/1 绿。
- 全量（干净新 HEAD）：`npm test` **176/176**（unit124+contract15+integration33+security4；suite-guard false/false/unchanged；`/tmp/pcw-t12bug10-npmtest.log`）；Node24 **176/176**（`/tmp/pcw-t12bug10-node24.log`）；probe 全 true+distMatchesBuild（dist 不变 `f28ae653…`/88214 B）；independence/secret-scan 70/0；T11 原 3 项 + T11/T12 评审 3 项负控保持；真实环境零触碰；main 仍 `aae494d`；未 push/未合并；T13 冻结。

- 共享 helper 落实：`routes/helpers.js` 导出 `preparePreflightOptionsForChannel(channel, options)`，HTTP `/prepare` 与 `content_prepare_channel` 共用（wechat/jianshu/generic/manual-export 均 resolveAssets:true）；`previewMatchesCurrentRepo` 在 publications.js 同模块供 HTTP request/challenge/Gate A confirm 与 `requestPendingPublicationTool` 共用；审计其它工具（preflight/import_topic_pool/refresh_yuque 等）均调用同一领域/路由 helper，无同类绕过。

## T13 后续状态（2026-12-17）

- T13 M7（E2E 演练支持/备份恢复复查/安全扫描/打包文档/AC 证据矩阵）已完成，基于 T11/T12 最终 `b83ffc5` 新增 T13 commit；未 push/未合并 main，真实环境零触碰，未执行真实 deploy/push/真实语雀写。交付：`test/integration/t13-e2e.test.mjs`（`npm run test:e2e`，选题导入→refresh→预检→站点预览/Gate A/Gate B fake deploy/verify→公众号导出→手工导出+回填→修订 stale+revise→Orca 53 字 fixture）、`test/integration/t13-backup-e2e.test.mjs`、`test/contract/t13-package-contract.test.mjs`、`test/fixtures/e2e/orca-article.md`；`README.md` 完整文档+L4 runbook；`docs/acceptance-matrix.md` AC-1..AC-12；`docs/t13-report.md`。
- 最新全量 npm test **176/176**（unit124+contract15+integration33+security4；suite-guard false/false/unchanged；`/tmp/pcw-t13-npmtest.log`）；Node24 176/176；probe 全 true+distMatchesBuild（dist f28ae653…/88214 B 不变）；independence/secret-scan 70/0；T13 负控 `/tmp/pcw-t13-negative-controls.log` 3 项红还原绿；npm pack dry-run 189 files 含 dist/docs/icon/cordis/README（`/tmp/pcw-t13-pack.json`）；T5/T7/T9/T10/T11/T12 回归保持。等 sa 评审 + qa 独立验证 → Phase 1 最终验收（qa 准出 + owner 确认）。
