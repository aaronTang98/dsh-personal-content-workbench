# T12 交付报告：content_* 工具全量接线 + UI AI 辅助/会话入口 + 修订任务看板

> 分支 `m1/t1-foundation`，基于 T11 commit 新增 T12 commit；未 push/未合并 main；T13 冻结。
> 依据：契约 §9.2 T12、§6（18 个 content_* 工具）、§3.2/§3.3、§2.3/§2.4/§2.7、§11/§12、PRD AC-7/AC-8/AC-10。

## 实现
- **工具**：`src/host/tools.js` 已全量接线 18 个 `content_*` 工具（list/create/update ideas，list/get article，get_version，create article，refresh_yuque，preflight，prepare_channel，import_topic_pool，request_publish，list/update tasks，add_comment，list_channels，get_job，get_job_log）；`content_request_publish` 只建 pending/不签发不返回 token，wechat/手工渠道仅返回人工指引；无 confirm/deploy/mark-published/凭证写/恢复/删除工具；所有工具经 `tool.invoked` 审计（actor=agent:<tool>、argsSummary 脱敏截断、ok/code），与 HTTP/UI 共用领域服务/状态机；预检阻断/无效迁移由领域错误拒绝。
- **Client API**：`src/client/api.js` 增加 `addArticleLink`/`deleteLink`/`createTask`/`updateTask`（同源请求 + 既有信任头/错误归一化）。
- **AI 辅助入口**：`src/client/components/AiAssistEntry.jsx`：`buildAiAssistPrompt` 依据文章/版本/修订任务/受影响渠道生成提示词，含约束“AI 不能确认 Gate A/B、不能 deploy/回填/写凭证、不得绕过预检/审校、不输出密钥”；按钮「打开 DSH 会话」派发 `dsh:open-session` 事件，不可用时降级「复制提示词」/显示只读提示词；不内嵌 AI 生成、无外部 AI SDK、无 iframe/密钥输入、无网络调用。
- **修订任务看板/文章修订提示**：`ArticleDetail.jsx` 展示「修订提示」（needs_revision/sourceUpdated/revise 任务：受影响渠道清单、旧版本→新版本）、「修订任务与内容任务」看板（类型/状态/负责人/阻塞原因/渠道/版本、状态下拉+「流转任务状态」调用 updateTask with ifRevision）、「外部链接」面板（kind/label/url 校验、添加/删除，事件由服务端产生）。
- **手工渠道 UI**：`PublishRun.jsx` 对 jianshu/generic 增加「生成手工导出包」（prepare job 轮询显示 exportDir/files/imageCount 与 copy-checklist 指引）；对非 site 渠道增加「发布后回填链接（manual_done）」表单（URL/备注 -> markPublished，显示回填结果）；wechat 仅导出/复制页边界保持，无凭证输入/无草稿推送。
- **dist**：重建 `dist/client.js`（88996 B，sha256 `405e4d6674213159e1bd4dd4432d56632a023b7a9d10799c2b306ed18e34c0d8`）；probe 全 true、distMatchesBuild/dirNameIndependent true。
- 测试：`test/contract/t12-client-contract.test.mjs`（1 条：UI 标签/AI 提示词/修订看板/链接/手工导出/回填存在；无 iframe/dangerouslySetInnerHTML/WebSocket/SSE/密码输入/微信 API/凭证/嵌入式 AI SDK；dist 同步标签；工具精确 18 个且无 confirm/deploy/凭证/删除等禁用工具）。负控见 T11/T12 日志（T12 静态契约可抓 iframe/禁用工具/缺标签）。
- 验证（T12 最终 commit）：npm test 176/176（unit124+contract15+integration33+security4；suite-guard false/false/unchanged；/tmp/pcw-t11t12-npmtest.log）；Node24 176/176（/tmp/pcw-t11t12-node24.log）；probe 全 true（/tmp/pcw-t11t12-probe.log）；independence/secret-scan 70/0；T5/T7/T9/T10 回归保持；真实 vitepress-blog/真实环境零触碰；无微信公众号 API/凭证入口/定时器/运维看板/docx；T11/T10 main 仍 `aae494d` 未动（T11/T12 未合并/未 push）。

## T12 评审修复（2026-12-17；最终以本节为准；修复 commit 见交付消息）

- 提示词契约要素已补齐（18 个 `content_*` 工具说明+“发布需人工确认”+不可 confirm/deploy/回填/写凭证/绕门禁）；会话入口调用可验证 `hostBridge.openSession` 或自动降级复制/只读提示词（移除 dispatchEvent 假判定）；manual health 只读；新增 `test/unit/t12-ai-assist.test.mjs`；dist 重建 sha256 `405e4d6674213159e1bd4dd4432d56632a023b7a9d10799c2b306ed18e34c0d8`/88996 B；最终全量 176/176（unit124+contract15+integration33+security4；/tmp/pcw-t11t12fix-npmtest.log）、Node24 176/176、probe 全 true、independence/secret-scan 70/0；负控 `/tmp/pcw-t11t12fix-negative-controls.log` 3 项红还原绿；真实环境零触碰。详见 docs/t11-report.md 的 T11/T12 评审修复节。

## T12 QA 复验缺陷修复（BUG-20261217-10，2026-12-17；最终以本节为准）

- `content_prepare_channel` manual-export 渠道与 HTTP 一致 resolveAssets 预检（远程 404 抛 `preflight_failed` 无 job/export）；`content_request_publish` site 复用 `previewMatchesCurrentRepo`（repo 漂移抛 `preview_required` 无 pending publication/token）；新增 `test/integration/t12-tools-gates.test.mjs`；负控 `/tmp/pcw-t12-bug10-negative-controls.log` 2 项红还原绿；全量 176/176（unit124+contract15+integration33+security4；/tmp/pcw-t12bug10-npmtest.log）、Node24 176/176、probe 全 true（dist 不变 405e4d66…/88996 B）、independence/secret-scan 70/0；详见 docs/t11-report.md BUG-10 修复节。

- 共享 helper 落实：`routes/helpers.js` 导出 `preparePreflightOptionsForChannel(channel, options)`，HTTP `/prepare` 与 `content_prepare_channel` 共用（wechat/jianshu/generic/manual-export 均 resolveAssets:true）；`previewMatchesCurrentRepo` 在 publications.js 同模块供 HTTP request/challenge/Gate A confirm 与 `requestPendingPublicationTool` 共用；审计其它工具（preflight/import_topic_pool/refresh_yuque 等）均调用同一领域/路由 helper，无同类绕过。

## 18 个 content_* 工具 vs HTTP/UI 门禁/选项同构审计（2026-12-17；BUG-20261217-10 收口；最终 HEAD 见交付消息）

共享 helper：`routes/helpers.js#preparePreflightOptionsForChannel(channel, options)` 供 HTTP `/prepare`（routes/index.js）与 `content_prepare_channel`（tools.js）共用；`routes/publications.js#previewMatchesCurrentRepo` 同一实现供 HTTP `/publications/request`、`gate-a-challenge`、Gate A `confirm` 与 `requestPendingPublicationTool` 共用；`hasRecentSitePreview` 仅保留给 UI 可用性字段/旧 stub 兼容，不再用于工具/HTTP 的 repo 绑定判定。

| 工具 | 对应 HTTP/UI | 共享领域服务/helper | 选项/错误码 | 副作用（审计/SQLite/job/文件/事件） | 结论 |
|---|---|---|---|---|---|
| content_list_ideas | 面板/state | services.ideas.list | bad_request；只读 | tool.invoked | 同构 |
| content_create_idea | POST /ideas | services.ideas.create | bad_request/not_found；DTO | idea.created + tool.invoked；无外部写 | 同构 |
| content_update_idea | POST /ideas/:id | services.ideas.update | bad_request/not_found；DTO | idea.updated + tool.invoked | 同构 |
| content_list_articles | state/articles 列表 | services.articles.list | 只读过滤/分页 | tool.invoked | 同构 |
| content_get_article | GET /articles/:id | services.articles/versions/tasks/comments/links（articleDetailForTool） | not_found；摘要不含正文全文 | tool.invoked | 同构 |
| content_get_version | GET /articles/:id/versions/:id | versions.get/list + versionDetail 摘要 | not_found；超长正文截断 | tool.invoked | 同构 |
| content_create_article | POST /articles | services.articles.create | bad_request；选题状态映射 | article.created + tool.invoked；本地写 | 同构 |
| content_refresh_yuque | POST /articles/:id/yuque/refresh | services.versions.refresh + yuqueSource | external_auth/external_http；只读语雀（GET） | version.created/rollback_detected/stale + confirm 失效 + tool.invoked；无外部写 | 同构 |
| content_preflight | POST /articles/:id/preflight | runPreflightForArticle → preflightForChannel（含 preparePreflightOptions 同源） | shared domain errors；纯检查/advance | preflight.completed + tool.invoked；不建 job/不写文件 | 同构 |
| content_prepare_channel | POST /articles/:id/prepare | prepareTargetGateFor/preparePreflightOptionsForChannel/prepareJobTypeFor/preflightForChannel/makePrepareHandler/queue | **preflight_failed 在入队前抛且不建 job**（manual-export/wechat 远程404 同 HTTP 422）；bad_request/not_found | 通过门禁才 enqueue site.preview_build/wechat.prepare/manual-export.prepare + tool.invoked ok=true；失败无 job/导出/artifact + tool.invoked ok=false | 已修复并同构（BUG-10a） |
| content_import_topic_pool | POST /ideas/import | domain/importer#importTopicPool | 路径限制 blogRepoDir、bad_request/not_found；去重/不覆盖 | idea.created/imported + tool.invoked；坏路径/空文件不写库 | 同构 |
| content_request_publish | POST /publications/request | requestPendingPublicationTool + preflightForChannel + **previewMatchesCurrentRepo** + idempotency/queue/confirm 失效 helper | site：preflight_failed/preview_required(仓库漂移)/conflict；wechat/manual：仅人工指引 publicationId=null；**不签发/不返回 token** | 成功 site 建 pending publication + publication.requested + tool.invoked；失败/漂移无 publication/无 confirm token/无 requested 事件 + tool.invoked ok=false；与 HTTP 门禁一致（工具不返回 gateA token 为契约差异） | 已修复并同构（BUG-10b） |
| content_list_tasks | state/tasks + GET 文章详情 tasks | services.tasks.list | 过滤/分页；只读 | tool.invoked | 同构 |
| content_update_task | POST /tasks/:id | services.tasks.update + comments.create | bad_request/not_found/conflict(ifRevision)；不自动 re-publish | task.updated/blocked/closed + comment.created + tool.invoked | 同构 |
| content_add_comment | POST /articles/:id/comments、/tasks/:id/comments | services.comments.create | entityType article/task/publication；bad_request/not_found | comment.created + tool.invoked | 同构（publication 评论为工具支持的同服务入口） |
| content_list_channels | GET /channels / state.channels | currentChannels/channelDto/credentialsPresence | 只读；不返回凭证值；wechat note 仅导出 | tool.invoked | 同构 |
| content_get_job | GET /jobs/:id | services.jobs.get | not_found；仅状态/摘要/错误 | tool.invoked | 同构 |
| content_get_job_log | GET /jobs/:id/log | services.logs.readTail（脱敏） | not_found；offset/limit 上限 256KB | tool.invoked；只读尾读/offset | 同构 |

- 审计方法：逐项读取 tools.js 与 routes/index.js/routes/publications.js/domain 服务对照调用链；重点复核 preflight/prepare/request_publish/refresh/import/update_task/add_comment/list_channels/get_job_log；确认除 BUG-10 两处外无工具复制门禁逻辑；工具唯一契约差异为 `content_request_publish` 不返回 confirm token 且 wechat/manual 仅指引（契约 §6）。
- 证据/测试：`test/integration/t12-tools-gates.test.mjs`（失败工具 `tool.invoked ok=false`+code、无 job/导出/publication/confirm_tokens/publication.requested；clean manual 工具 prepare 入队导出成功；clean site 工具 pending 无 token；HTTP 与工具错误码一致）；`/tmp/pcw-t12-bug10-audit-negative-controls.log` 两项独立负控均红后还原绿（共享 helper 去掉 manual resolveAssets → 工具测试红；request 工具回退旧预览判定 → 工具测试红）；全量 `npm test` 176/176（unit124+contract15+integration33+security4；suite-guard false/false/unchanged；`/tmp/pcw-t12-audit-npmtest.log`）；Node24 176/176（`/tmp/pcw-t12-audit-node24.log`）；probe 全 true+distMatchesBuild（dist 不变 405e4d66…/88996 B；`/tmp/pcw-t12-audit-probe.log`）；independence/secret-scan 70/0（`/tmp/pcw-t12-audit-indep.json`、`/tmp/pcw-t12-audit-secret.log`）；T11/T12 原负控保持；真实环境零触碰。

## T13 后续状态（2026-12-17）

- T13 M7（E2E 演练支持/备份恢复复查/安全扫描/打包文档/AC 证据矩阵）已完成，基于 T11/T12 最终 `b83ffc5` 新增 T13 commit；未 push/未合并 main，真实环境零触碰，未执行真实 deploy/push/真实语雀写。交付：`test/integration/t13-e2e.test.mjs`（`npm run test:e2e`，选题导入→refresh→预检→站点预览/Gate A/Gate B fake deploy/verify→公众号导出→手工导出+回填→修订 stale+revise→Orca 53 字 fixture）、`test/integration/t13-backup-e2e.test.mjs`、`test/contract/t13-package-contract.test.mjs`、`test/fixtures/e2e/orca-article.md`；`README.md` 完整文档+L4 runbook；`docs/acceptance-matrix.md` AC-1..AC-12；`docs/t13-report.md`。
- 最新全量 npm test **176/176**（unit124+contract15+integration33+security4；suite-guard false/false/unchanged；`/tmp/pcw-t13-npmtest.log`）；Node24 176/176；probe 全 true+distMatchesBuild（dist 405e4d66…/88996 B 不变）；independence/secret-scan 70/0；T13 负控 `/tmp/pcw-t13-negative-controls.log` 3 项红还原绿；npm pack dry-run 189 files 含 dist/docs/icon/cordis/README（`/tmp/pcw-t13-pack.json`）；T5/T7/T9/T10/T11/T12 回归保持。等 sa 评审 + qa 独立验证 → Phase 1 最终验收（qa 准出 + owner 确认）。

## T13 浏览器 smoke 发现并修复的 T12 UI 缺陷（2026-12-17）

- ArticleDetail 任务看板状态枚举修正：服务端 TASK_STATUSES 为 `todo/doing/blocked/review/done`，此前前端误用 `in_progress` 导致流转 400；现状态选项与 `todo→doing→review→done` 流转正确，真实 Chrome 验证 todo→doing 成功并显示「任务已更新为 doing」。
- WechatCopyPage 复制健壮性：剪贴板写入被浏览器拒绝时 `copyRichHtml/fallbackCopy` 改为捕获 reject + `execCommand` 回退 + 必定显示复制/回退/手动复制提示；真实 Chrome 点击复制富文本/Markdown 均显示提示且预览 375 正常。
- dist 重建 sha256 `405e4d6674213159e1bd4dd4432d56632a023b7a9d10799c2b306ed18e34c0d8` / 88996 B；`npm run smoke:ui` 证据见 `docs/t13-report.md` §7 与 `/tmp/pcw-t13-smoke`。
