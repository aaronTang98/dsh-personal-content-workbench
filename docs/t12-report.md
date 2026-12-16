# T12 交付报告：content_* 工具全量接线 + UI AI 辅助/会话入口 + 修订任务看板

> 分支 `m1/t1-foundation`，基于 T11 commit 新增 T12 commit；未 push/未合并 main；T13 冻结。
> 依据：契约 §9.2 T12、§6（18 个 content_* 工具）、§3.2/§3.3、§2.3/§2.4/§2.7、§11/§12、PRD AC-7/AC-8/AC-10。

## 实现
- **工具**：`src/host/tools.js` 已全量接线 18 个 `content_*` 工具（list/create/update ideas，list/get article，get_version，create article，refresh_yuque，preflight，prepare_channel，import_topic_pool，request_publish，list/update tasks，add_comment，list_channels，get_job，get_job_log）；`content_request_publish` 只建 pending/不签发不返回 token，wechat/手工渠道仅返回人工指引；无 confirm/deploy/mark-published/凭证写/恢复/删除工具；所有工具经 `tool.invoked` 审计（actor=agent:<tool>、argsSummary 脱敏截断、ok/code），与 HTTP/UI 共用领域服务/状态机；预检阻断/无效迁移由领域错误拒绝。
- **Client API**：`src/client/api.js` 增加 `addArticleLink`/`deleteLink`/`createTask`/`updateTask`（同源请求 + 既有信任头/错误归一化）。
- **AI 辅助入口**：`src/client/components/AiAssistEntry.jsx`：`buildAiAssistPrompt` 依据文章/版本/修订任务/受影响渠道生成提示词，含约束“AI 不能确认 Gate A/B、不能 deploy/回填/写凭证、不得绕过预检/审校、不输出密钥”；按钮「打开 DSH 会话」派发 `dsh:open-session` 事件，不可用时降级「复制提示词」/显示只读提示词；不内嵌 AI 生成、无外部 AI SDK、无 iframe/密钥输入、无网络调用。
- **修订任务看板/文章修订提示**：`ArticleDetail.jsx` 展示「修订提示」（needs_revision/sourceUpdated/revise 任务：受影响渠道清单、旧版本→新版本）、「修订任务与内容任务」看板（类型/状态/负责人/阻塞原因/渠道/版本、状态下拉+「流转任务状态」调用 updateTask with ifRevision）、「外部链接」面板（kind/label/url 校验、添加/删除，事件由服务端产生）。
- **手工渠道 UI**：`PublishRun.jsx` 对 jianshu/generic 增加「生成手工导出包」（prepare job 轮询显示 exportDir/files/imageCount 与 copy-checklist 指引）；对非 site 渠道增加「发布后回填链接（manual_done）」表单（URL/备注 -> markPublished，显示回填结果）；wechat 仅导出/复制页边界保持，无凭证输入/无草稿推送。
- **dist**：重建 `dist/client.js`（88214 B，sha256 `f28ae653e9335f8f2d15e42a19c92f134333dae5197ee6b4f86ed0d0e6777de3`）；probe 全 true、distMatchesBuild/dirNameIndependent true。
- 测试：`test/contract/t12-client-contract.test.mjs`（1 条：UI 标签/AI 提示词/修订看板/链接/手工导出/回填存在；无 iframe/dangerouslySetInnerHTML/WebSocket/SSE/密码输入/微信 API/凭证/嵌入式 AI SDK；dist 同步标签；工具精确 18 个且无 confirm/deploy/凭证/删除等禁用工具）。负控见 T11/T12 日志（T12 静态契约可抓 iframe/禁用工具/缺标签）。
- 验证（T12 最终 commit）：npm test 173/173（unit124+contract14+integration31+security4；suite-guard false/false/unchanged；/tmp/pcw-t11t12-npmtest.log）；Node24 173/173（/tmp/pcw-t11t12-node24.log）；probe 全 true（/tmp/pcw-t11t12-probe.log）；independence/secret-scan 70/0；T5/T7/T9/T10 回归保持；真实 vitepress-blog/真实环境零触碰；无微信公众号 API/凭证入口/定时器/运维看板/docx；T11/T10 main 仍 `aae494d` 未动（T11/T12 未合并/未 push）。

## T12 评审修复（2026-12-17；最终以本节为准；修复 commit 见交付消息）

- 提示词契约要素已补齐（18 个 `content_*` 工具说明+“发布需人工确认”+不可 confirm/deploy/回填/写凭证/绕门禁）；会话入口调用可验证 `hostBridge.openSession` 或自动降级复制/只读提示词（移除 dispatchEvent 假判定）；manual health 只读；新增 `test/unit/t12-ai-assist.test.mjs`；dist 重建 sha256 `f28ae653e9335f8f2d15e42a19c92f134333dae5197ee6b4f86ed0d0e6777de3`/88214 B；最终全量 173/173（unit124+contract14+integration31+security4；/tmp/pcw-t11t12fix-npmtest.log）、Node24 173/173、probe 全 true、independence/secret-scan 70/0；负控 `/tmp/pcw-t11t12fix-negative-controls.log` 3 项红还原绿；真实环境零触碰。详见 docs/t11-report.md 的 T11/T12 评审修复节。

## T12 QA 复验缺陷修复（BUG-20261217-10，2026-12-17；最终以本节为准）

- `content_prepare_channel` manual-export 渠道与 HTTP 一致 resolveAssets 预检（远程 404 抛 `preflight_failed` 无 job/export）；`content_request_publish` site 复用 `previewMatchesCurrentRepo`（repo 漂移抛 `preview_required` 无 pending publication/token）；新增 `test/integration/t12-tools-gates.test.mjs`；负控 `/tmp/pcw-t12-bug10-negative-controls.log` 2 项红还原绿；全量 173/173（unit124+contract14+integration31+security4；/tmp/pcw-t12bug10-npmtest.log）、Node24 173/173、probe 全 true（dist 不变 f28ae653…/88214 B）、independence/secret-scan 70/0；详见 docs/t11-report.md BUG-10 修复节。

- 共享 helper 落实：`routes/helpers.js` 导出 `preparePreflightOptionsForChannel(channel, options)`，HTTP `/prepare` 与 `content_prepare_channel` 共用（wechat/jianshu/generic/manual-export 均 resolveAssets:true）；`previewMatchesCurrentRepo` 在 publications.js 同模块供 HTTP request/challenge/Gate A confirm 与 `requestPendingPublicationTool` 共用；审计其它工具（preflight/import_topic_pool/refresh_yuque 等）均调用同一领域/路由 helper，无同类绕过。
