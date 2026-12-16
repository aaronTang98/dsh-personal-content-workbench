# T5 交付报告：Host API 骨架 + 信任栅栏 + content_* 工具

> 分支：`m1/t1-foundation`（基于 `b45fb9d` 叠加；未改写已有 T1–T4 提交；本地未 push/未合并 main）
> Worktree：`/Users/tanglei/github-blog-workspace/dsh-personal-content-workbench-t1`
> T5 实现/测试提交：`e7d887d`；评审阻塞修复/回归测试提交：`c477c6a`；OBS-05 契约测试补强提交：`3a125bb`；文档同步提交：`43f8197`、`883f724` + 本 docs 更新提交（仅文档，SHA 见交付消息）。
> 日期：2026-12-17
> 范围依据：契约 v1.0 §9.2 T5、§3.1/§3.2、§2.6/§2.7、§6、§12.4、§13.2/§13.3；PRD v1.0；qa 测试策略 v1.3。
> 边界：所有测试/探针使用 `/tmp` fake home + 临时 `dataDir`/blog fixtures；真实 `~/.dsh/personal-content-workbench` 前后不存在；真实 profile/凭证/vitepress-blog 未改；未调用语雀/微信外部写接口；未执行真实 deploy。

## 1. 范围与文件清单

实现严格落在 T5 范围及支撑接线内：
- `src/host/http.js`：`createContentApiHandler` 重写——信任栅栏（handler 四项自检 + 可选 `connection.admit` 经 `services.getConnection`）、JSON 解析/大小上限、统一成功/错误封套、`GET /state` ETag/304、成功响应带 `ETag: W/"<revision>"`、camelCase-only 深度序列化、artifact 原文件响应。
- `src/host/routes/index.js`：§3.2 路由表全部注册与 handlers（state/articles/versions/ideas/import/articles import-legacy/CRUD/status/yuque refresh/preflight/prepare/review/comments/links/tasks/channels config/health/credentials/backups/jobs/jobs log/artifacts file/backup export/restore/jobs retry-prepare），以及 `runPreflightForArticle`、`makePrepareHandler` 等与工具共用 helper。
- `src/host/routes/publications.js`：`POST /publications/request`、`/:id/confirm`、`/:id/gate-a-challenge`、`/:id/gate-b-challenge`、`/:id/cancel`、`/mark-published`、`/:id/verify`、`GET /publications/:id`；Gate A/B token/digest/版本绑定/预览要求/幂等/失败/超时/取消；`requestPendingPublicationTool` 供工具创建无 token pending。
- `src/host/routes/helpers.js`：`stripSnakeKeys`（响应 camelCase-only；仅保留契约明确要求的 `gateStatus.draft_push` 键）、actor/渠道/适配器解析、预检归一、凭证 presence、版本摘要/详情、设置/备份列表。
- `src/host/tools.js`：`createContentTools(services)` 输出契约 18 个 `content_*` 工具；`registerContentTools` 保持注册/回滚/dispose；统一 `tool.invoked` 审计、参数摘要脱敏截断（≤200 字符/层）、错误归一与事件记录。
- `src/host/domain/tasks.js`、`src/host/domain/comments.js`：T5 路由/工具共用的本地任务（仅 `revise|content`，无 `ops`）与评论服务（article/task/publication，事件 `task.*`/`comment.created`）。
- `src/host/domain/importer.js`：topic-pool.md Markdown 表格解析与 legacy `ai/*.md` frontmatter 元数据导入基线（T7 接真实语雀/完善导入契约的起点）；路径限制在 `blogRepoDir` 内，坏路径/空文件/越界 4xx 不写库；按 title / `yuque_doc_id` 去重；不修改博客文件。
- `src/host/channels/shared.js` + `site-vitepress/adapter.js`、`wechat/adapter.js`、`manual-export/adapter.js`、`channels/index.js`：T5 默认 stub 适配器（只做本地纯检查/无外写 stub；T7/T8/T9/T10 替换真实实现），支持注入覆盖 `deps.adapters`（保留 `services.adapters === deps.adapters` 的 T1 注入契约，缺失时按 `services.defaultAdapters` 回退）。
- `src/host/app.js`：接入 `defaultAdapters`、`tasks`、`comments`、`yuqueSource`（可选 `deps.yuqueSource`，T7 接真实语雀；未注入时 refresh 返回明确 `external_auth`）；`queue.enqueue` 新增可选 `hooks`（`onSucceeded/onFailed/onCancelled`），用于确认门 job 结算时同步 publication/article 状态（含超时/失败，不自动重试）。
- `src/host/domain/events.js`：按契约 §6 审计要求将 `tool.invoked` 纳入白名单；`src/host/trust.js`：`sendJson` 支持附加响应头（ETag），四项栅栏逻辑不变。
- 仅更新 T1 占位断言：`test/unit/tool-schema.test.mjs` 与 `test/unit/scope-guards.test.mjs` 原断言“`createContentTools` 返回空数组/注册 0 工具”为 T1 占位，T5 改为 18 个工具（符合 T5 验收）。
- 未修改 `src/host/index.js`（保持唯一 DSH 适配层）；无微信 API 客户端/access_token/upload/draft/freepublish 代码；无 `/wechat*` 路由、无 `content_wechat_*` 工具、无微信凭证入口；无 `ctx.schedule`、无服务端定时巡检、无运维看板、无内嵌 AI。

## 2. 路由清单（§3.2；均挂载于 `/content-api`）

| 方法 | 路径 | T5 实现要点 |
|---|---|---|
| GET | `/ping` | 保留 T1 行为（200 `pong` 封套；非 GET 405） |
| GET | `/state` | `ETag: W/"<revision>"`；`If-None-Match` 命中 → 304 空 body 仍带 ETag；`revision/ideas/articles(含 channelBadges)/tasks/channels/credentials.yuque/jobs{active,recent}/settings/backups/serverTime`；唯一状态/渠道/凭证 presence 入口 |
| GET | `/articles/:id`、`/articles/:id/versions`、`/articles/:id/versions/:versionId` | 详情含版本摘要/publications/tasks/comments/externalLinks/checklists；单版本含 `canonical`（解析 canonical JSON）+ hash/meta/manifest |
| GET | `/publications/:id` | publication DTO + jobs + latestJobId + Gate A/B challenge 可用性 |
| GET | `/jobs/:id`、`/jobs/:id/log?offset=&limit=` | job DTO；日志尾读 `{offset,nextOffset,truncated,text}`（默认 64KB/最大 256KB；无日志返回空尾） |
| GET | `/artifacts/:id/file` | 复用 `artifacts.resolveFile` 白名单/路径/符号链接校验，原文件 raw bytes + MIME + `no-store` |
| GET | `/channels/:id/health?remote=1`、`/backups` | 渠道本地健康检查（adapter.healthCheck，传入 remote 标志；stub 不触网）；`{backups:[{id,reason,createdAt,bytes,...}]}` |
| POST | `/ideas`、`/ideas/:id`、`/ideas/import` | 选题 CRUD/导入；导入结果 `{imported, skipped:[...], createdArticleIds}`；坏/空/越界路径 4xx 不写库；重复导入不覆盖用户编辑 |
| POST | `/articles/import-legacy`、`/articles`、`/articles/:id` | legacy 元数据导入（无版本/不导正文）；创建文章状态映射由 T2 服务保证（直接创建默认 outline）；更新接受 `channelTitleOverrides` 请求别名，响应仅 `channelOverrides`；wechat 标题空/纯空白/超 32 码点 400 `bad_request` `details.field='channelOverrides.wechat.title'` |
| POST | `/articles/:id/status`、`/articles/:id/yuque/refresh` | 状态迁移走 T2 状态机；refresh 通过注入 `yuqueSource.fetchDocument`，版本变更时作废 stale publication 的令牌；返回 changed/rollback/version/staleCount/stalePublicationIds/reviseTaskId/articleStatus/article |
| POST | `/articles/:id/preflight`、`/articles/:id/prepare`、`/articles/:id/review` | 纯检查：无版本 200 + `meta.version.missing` block 全部 gate；`results[].checks/gateStatus{site,export,manual,draft_push}`；写 `preflight.completed`（含 versionId+contentHash+扁平 checks+results）；**默认 gate 完整性**：仅含 `site-vitepress` 结果且其 site gate 无 blocker 的 preflight 事件可作为 ready 依据，partial（渠道子集/空）事件被 `evaluateReview` 跳过且不能清除既有 site blocker；`advance:true` 必须评估 `site-vitepress`（`channelIds` 未含时服务端并入 results/事件；空 `channelIds` 返回 400 `bad_request`；无版本不推进），仅 site gate 通过且状态在 drafting/in_review/needs_revision 时迁 ready，drafting→ready 写单条 `article.status_changed(from=drafting,to=ready)`；prepare 先按目标 gate 校验，blocker → 422 `preflight_failed` 带 `details.checks` 不产 job/artifact，job 类型 site.preview_build/wechat.prepare/manual-export.prepare；review 只记录结论并写 `review.completed`（当前/指定版本 versionId+contentHash，不绕过 preflight blockers） |
| POST | `/articles/:id/comments`、`/articles/:id/links`、`/links/:id/delete` | 评论/外部链接本地写 + 事件（link 校验 http(s) URL） |
| POST | `/tasks`、`/tasks/:id`、`/tasks/:id/comments` | 仅 `revise|content`（`ops` 400 bad_request）；checklist/状态/阻塞/到期/ifRevision 乐观锁（不匹配 409 `conflict` + current）；任务评论 |
| POST | `/channels/:id/config`、`/credentials` | config 按 adapter configSchema 白名单校验、拒绝密钥类字段、写 `channel.configured`；凭证仅接受 `{key:'yuque.token',value}`，其它 key 400 `unknown_credential_key`（不回显值、不落日志/事件/响应）；无 GET credentials |
| POST | `/publications/request` | 仅 `site-vitepress`；要求当前版本（显式 `versionId` 必须是当前版本，否则 409 `preview_required`）+ 站点预览（succeeded `site.preview_build` 且 payload/result 匹配 versionId 或 contentHash）否则 409 `preview_required`；先跑 site preflight，blocker 422 `preflight_failed`；`idempotency_key=articleId:contentHash:channelId`；active/成功状态 409 `conflict`（details.publication）；failed/not_applicable 复用重置 attempt_no+1 并重签 Gate A；返回 `{publication, gateA:{gate:'A',token,digest,expiresAt,actionSummary,target}}` |
| POST | `/publications/:id/confirm` | `{gate:'A'|'B',token}`；服务端重算 digest（Gate A 无 evidence；Gate B 绑定 `buildEvidenceHash(contentHash,commitBefore,commitAfter,changedFiles,artifactPaths)`）；先校验/消费 token 再状态检查（重放/过期/作废/跨记录 410 `confirm_invalid`，版本变/digest 不符 409 `confirm_digest_mismatch` 且不消费）；Gate A 确认写 `gate_a_confirm_by/gate_a_confirmed_at`、状态仍 pending、入队 `site.sync_build`；Gate B 写 `gate_b_confirm_by/gate_b_confirmed_at/confirm_by/confirmed_at`、状态 queued、文章 ready→publishing、入队 `site.deploy`；返回 `{publication,job}` |
| POST | `/publications/:id/gate-a-challenge` | 为既有 `pending` 且未确认 Gate A 的发布记录签发（或重签）Gate A token（工具 `content_request_publish` 创建的 pending 由 UI 经此取 token；`request` 对活动记录仍 409 conflict）；要求 `status='pending'` 且 `gate_a_confirm_by` 为空（否则 409 `invalid_state_transition`）、当前版本仍等于 `publication.version_id`（否则 409 `confirm_digest_mismatch` 并作废旧 A token）、站点预览仍有效（否则 409 `preview_required`）；重签先作废旧未用 A token；返回 `{gate:'A',token,digest,expiresAt,actionSummary,target}` 并写 `publication.gate_a_challenge_issued`（事件不含明文 token）；`gateAChallengeAvailable` 与该端点实际可用性一致 |
| POST | `/publications/:id/gate-b-challenge` | 需 Gate A 已确认且阶段结果存在；重新 challenge 先作废旧 Gate B 未用 token，再签发新 token；返回 `{gate:'B',token,digest,expiresAt,actionSummary,impact,buildEvidenceHash}`，事件不记明文 token |
| POST | `/publications/:id/cancel` | 仅 pending/failed；置 `not_applicable`、作废所有令牌、事件 `publication.cancelled`；返回 `{publication}` |
| POST | `/publications/mark-published` | 仅 wechat/jianshu/generic（site → 409 `capability_unavailable`）；显式 `versionId` 必须是当前版本（否则 400 `bad_request` `details.field='versionId'`）；URL 空/非法 → 400 `bad_request` `details.field='url'`；manual gate blocker → 422 `preflight_failed`；合法写入/更新 publication 为 `manual_done`（`confirm_by/confirmed_at/manual_published_by/published_at/target_url`），文章非 published/needs_revision/archived 时转 published 并写 `article.status_changed`，事件 `publication.manual_done`；同 key 同 URL 重复回填幂等（不写库/不改 revision/不重复事件）；返回 `{publication}` |
| POST | `/publications/:id/verify` | 用注入 `services.fetch` GET target_url（不触真实网络除注入；可配置超时）记录 `verify_http_status/verify_at`，写 `publication.verified`；失败/异常记 0 且不改 publication 状态；返回 `{publication}` |
| POST | `/backup/export`、`/backup/restore` | export 写 snapshots/ 并返回 `{snapshotId,path,bytes,revision}`、事件 `snapshot.exported`；restore 必须 `confirm:true`（否则 400 `confirm_required`），走 T1 快照恢复（pre-restore + 丢弃 confirm_tokens/清空 jobs/`snapshot.restored`） |
| POST | `/jobs/:id/retry-prepare` | 复用队列白名单（`site.deploy` 等不可逆 job → 409 `not_retryable`）；prepare 类重建 adapter.prepare handler 后重试 |

不存在：`GET /channels`（404）、`GET /credentials`（路径仅 POST，GET 为 405 `method_not_allowed`，无数据/无凭证值）、`GET/POST /channels/wechat/credentials`（404）、`/wechat/*`（404）、`/schedules`（404）。

## 3. 18 个 `content_*` 工具（契约 §6）

`content_list_ideas`、`content_create_idea`、`content_update_idea`、`content_list_articles`、`content_get_article`、`content_get_version`、`content_create_article`、`content_refresh_yuque`、`content_preflight`、`content_prepare_channel`、`content_import_topic_pool`、`content_request_publish`、`content_list_tasks`、`content_update_task`、`content_add_comment`、`content_list_channels`、`content_get_job`、`content_get_job_log`（恰好 18 个）。

- 工具与 HTTP 路由共用 domain 服务/helper：preflight advance 同规则、prepare 同 gate 422、request_publish 同预检/预览要求、refresh 同版本/stale/回滚服务。
- `content_request_publish`：site 渠道仅做门禁校验 + 创建 `publications` `pending`（**不签发/不返回任何 confirm token**），返回 `{ok:true, publicationId, publication, preflight, nextStep:'请在工作台结果页确认 Gate A'}`；wechat/手工渠道不创建 publication，仅返回 prepare + 人工回填指引；blocked 抛 `preflight_failed` 并写事件。
- 无 `content_confirm_*`、`content_deploy`、`content_publish_*`、`content_mark_published`、`content_wechat_draft*`、`content_set_credential`、`content_restore_backup`、`content_delete_*`；工具从不调用 `adapter.publish`。
- 每次调用（含参数非法/404/409/422 被拒）写 `events`：`action='tool.invoked'`、`entity_type='tool'`、`entity_id=<toolName>`、`actor={type:'agent',id:<toolName>}`、payload `{tool,argsSummary,ok,code?}`；`argsSummary` 递归脱敏并截断（字符串 ≤200 字符，层数/数组/键数有限），不写正文全文/密钥/token；违反白名单/脱敏失败不绕过统一 events 服务。
- 工具返回 `{ok:true, ...data}`；失败抛出归一化 AppError（DSH 转 isError），并已记录 `ok:false + code` 审计事件。

## 4. DTO / 事件 / 序列化

- **camelCase-only**：`stripSnakeKeys` 在 HTTP 成功 data、错误 details 与工具输出上递归移除所有含 `_` 的键（剥离 T2–T4 内部 DTO 的 `content_hash`/`adapter_id`/`source_updated`/`channel_title_overrides` 等 snake 别名），仅保留契约明确要求的 `gateStatus.draft_push`。请求仅接受契约明确列出的别名（如 `channelTitleOverrides`），响应不返回别名。契约测试 `test/contract/t5-contract.test.mjs` + 集成测试断言覆盖 state/article/versions/refresh/preflight/publication/tools 响应。
- **版本绑定与默认 gate 完整性事件**：`POST /articles/:id/review` 写 `review.completed` payload 必带 `{articleId,versionId,contentHash,conclusion,note,checklist,actor}`；`POST /articles/:id/preflight` / 工具 `content_preflight` 写 `preflight.completed` payload 必带 `{articleId,versionId,contentHash,checks(扁平),results}`；无版本时 versionId/contentHash 为 null。T2 `evaluateReview` 的版本绑定门禁直接复用：v1 pass/preflight 不阻止 v2 的 stale_version 阻断，v2 重新审校/预检后可 ready。**默认 site gate 完整性（评审修复 c477c6a）**：`evaluateReview` 按时间倒序寻找最新可用事件——`preflight.completed` 必须含 `results[]` 的 `channelId='site-vitepress'` 结果才可用；partial 预检事件（wechat-only/空 channelIds）被跳过，因此不能作为 ready 依据，也不能清除既有 site blocker；若该 site 结果 `gateStatus.site=false` 或含 site blocker 则继续阻断；`review.completed` pass 仍按既有 T2 语义（版本绑定校验通过后）作为最新可用事件放行；partial preflight 事件仅被跳过，不改变其它可用事件的判定。
- **事件白名单**：所有 T5 动作均在 §2.7 白名单内（含 `channel.configured`/`credential.updated`/`snapshot.exported`/`tool.invoked` 等）；token 明文不落 DB/events/jobs/publications/日志（集成测试整库 dump 扫描 Gate A/B token 0 命中）。
- **写后 revision**：T5 业务写（ideas/articles/versions/tasks/comments/links/channel config/credentials/review/preflight 事件/backup export/restore/publication request/confirm/gate-a-challenge/gate-b-challenge/cancel/mark-published/verify 及确认门 job hooks）均经 `db.transaction` 提交，成功响应封套带新 `revision` 与 `ETag: W/"<revision>"`；`GET /state` 命中 `If-None-Match` 返回 304 空 body + ETag。
- **确认门**：默认 `confirmTtlMs=600000`；token 32B base64url 明文只回一次，DB 仅 sha256；Gate A token digest 绑定 `{publicationId,articleId,versionId,contentHash,channelId,adapterId,gate:'A',options}`；Gate B 额外绑定 `buildEvidenceHash`；`options` 存 publication.meta_json 并参与重算；错误/过期/重放/跨记录/取消/版本变化均按错误码拒绝；重新 Gate A/B challenge 各自作废旧未用 token；`POST /publications/:id/gate-a-challenge` 支持 Agent/工具创建的 pending 由 UI 获取 Gate A token（重签先作废旧 A token、校验当前版本与站点预览、写 `publication.gate_a_challenge_issued`）。

## 5. Stub 适配器与明确不做的部分

- 默认 stub 适配器仅满足 T5 本地预检/流程接线，无外部写、无真实克隆/渲染/封面/部署：
  - `site-vitepress`：preflight 检查空标题/空正文/`meta.blog:false`/`status:draft|internal`/`yuque_sync:false`；prepare 返回空 artifacts summary（不建真实临时 clone）；Gate A 支持可选 `adapter.gateA`/`syncBuild`（stub 缺省返回成功证据）；Gate B `publish()` 为本地 stub（无真实 git/npm/deploy），测试通过注入 stub 控制成功/失败/超时。T10 替换真实站点执行器/preview/Gate A/deploy/verify。
  - `wechat`：tier 静态 `export`，`capabilities {canDraft:false,canPublish:false,canUpdate:false,draftPushImplemented:false}`，`secretKeys:[]`；preflight 基线空标题/空正文阻断全部 gate，标题 >32 码点仅阻断 `draft_push` 并给 `detail.suggestedShortTitle`（前 32 码点），info `wechat.draft.capability`；`publish()` 抛 `capability_unavailable`；prepare 返回 stub summary。T8/T9 补真实渲染/封面/完整基线检查/导出产物。
  - `manual-export`：preflight 空标题/正文；prepare stub；`publish()` 抛 `capability_unavailable`。
- 真实语雀连接器/token 解析/mock fetch 错误矩阵/refresh 真实 source 接线属 T7；本报告范围内 refresh/import 用 `deps.yuqueSource` stub 与本地 fixtures 验证路由/工具/版本绑定；另用真实 `vitepress-blog/docs/topic-pool.md` 的 `/tmp` 副本做只读导入探针：首次 `imported=11, skipped=[]`（#9 published 带 canonical_url），重复 `imported=0, skipped=11`（`already_exists`），未改真实仓库（探针日志见交付消息/复跑命令可复现，未写入真实目录）。

## 6. 测试与验证（最终 HEAD = `3a125bb`（`c477c6a` 修复 + OBS-05 契约测试）+ docs 提交）

- **TDD 红证**：先写 `test/contract/t5-contract.test.mjs`，实现前 4 条中 3 条失败（工具 18 缺失/`/state` 404/wechat 凭证路由未接线），红证 `/tmp/pcw-t5-red.log`；实现后转绿。
- **初版新增测试**（16 条）：
  - `test/contract/t5-contract.test.mjs`（5）：18 工具清单/schema/禁止工具；`/state` camelCase+ETag/304/写后 revision；wechat 路由/凭证入口缺失与白名单；无微信 API 客户端静态扫描；`content_request_publish` 无 token/仅 pending 契约。
  - `test/integration/t5-routes.test.mjs`（5）：ETag/304/栅栏负控（缺失/坏 Origin/跨站/缺 X-PCW/非 JSON/坏 Host/非法 JSON/未知路由/405/失败不写审计）；topic-pool 与 legacy 导入/去重/路径限制；文章 CRUD/别名/校验/状态/版本/review+preflight 版本绑定/advance；comments/links/tasks/channels config/health/credentials/backups/artifacts/jobs retry 白名单；prepare gate 422、wechat 53 字基线 vs draft_push 分级、无版本 preflight、blocked preflight 不放行 ready。
  - `test/integration/t5-publications.test.mjs`（3）：完整 Gate A/B stub 确认流、预览要求、预检阻断、幂等冲突、错/缺/跨记录 token、digest mismatch 不消费、重放、过期、取消作废/复用、re-challenge 旧 token 作废、版本变化 409、Gate A 失败、Gate B 失败/超时 outcomeUnknown/文章回 ready、已发布不可取消、token 明文 0 泄漏、事件序列；mark-published 非法 URL/站点拒绝/manual gate 阻断/幂等/文章 published/事件；verify 注入 fetch/失败路径。
  - `test/integration/t5-tools.test.mjs`（3）：18 工具注册/dispose/禁止工具；所有工具业务行为与 `tool.invoked` 审计（含失败/参数截断脱敏/无 secret）；`content_request_publish` 无 token 无 confirm_tokens、wechat 指引、预览/预检/冲突拒绝、prepare 阻断、任务/渠道/job/评论工具。
- **评审修复回归测试（c477c6a，新增 6 条）**：
  - `test/unit/preflight-site-gate.test.mjs`（2）：partial/legacy `preflight.completed` 无 site-vitepress 结果不能放行 ready 且不能清除既有 site blocker；完整 site clean 才放行；`review.completed` pass 仍合法。
  - `test/integration/t5-preflight-gate.test.mjs`（2）：默认 site 适配器 `blog:false/status:draft` 版本在 `{channelIds:['wechat'],advance:true}` 时并入评估 site-vitepress（结果/事件含 site 结果、`site.meta.draft` blocker）不推进；`{channelIds:[],advance:true}` 返回 400 不推进；完整预检 site 阻断后再 wechat-only 预检仍 `review_blocked`；clean 版本 wechat-only advance 并入 site 通过且只写单条 drafting→ready status_changed；仅 wechat-only 预检事件不能放行 ready；无版本 advance 不推进。
  - `test/integration/t5-gate-a-challenge.test.mjs`（2）：工具 `content_request_publish` 创建 pending（0 token、`gateAChallengeAvailable:true`）→ HTTP `POST /publications/:id/gate-a-challenge` 取 token → 重签作废旧 token（旧 token confirm 410）→ confirm A 成功入队 site.sync_build → 已确认后端点 409/`gateAChallengeAvailable:false`；取消/无预览/版本变化/已确认负例（409 `invalid_state_transition`/`preview_required`/`confirm_digest_mismatch`），事件/整库无 token 明文；request 对活动记录仍 409 conflict；显式非当前 versionId 的 request（409 preview_required）与 mark-published（400 bad_request field=versionId）被拒绝。
- **OBS-05 契约测试补强（`3a125bb`，仅测试）**：`test/contract/t5-contract.test.mjs` 新增“非空 `/state` 与 article/publication 详情 camelCase-only”用例——先通过真实 HTTP/流程创建 ready article、version、站点预览 job 与 pending publication，再递归断言 `/state`、request 响应、article 详情与 publication 详情无 snake_case 键（保留 `gateStatus.draft_push` 例外）并检查非空 `articles[0].currentVersion/publications`、`jobs.recent`；同时断言 `content_hash/source_updated/adapter_id/channel_title_overrides/gate_a_confirm_by/current_version_id/published_at` 不出现。负控（`/tmp/pcw-t5-obs05-negative.log`）：禁用 `stripSnakeKeys`（helpers.js）→ 契约测试本身红（fail 1，exit 1）；还原后目标测试 12/12 绿。
- **全量**：`npm test`（`scripts/run-tests.mjs` 包装 + suite guard）exit 0：
  - unit **91/91** + contract **7/7** + integration **16/16** + security **4/4** = **118/118**；
  - `[suite-guard] {"ok":true,"realProdPath":"/Users/tanglei/.dsh/personal-content-workbench","existsBefore":false,"existsAfter":false,"unchanged":true,"layers":[unit/contract/integration/security 均 exitCode:0]}`；
  - 日志 `/tmp/pcw-t5-obs05-npmtest.log`。
- **嵌入 Node 24.22.3 全量**：unit+contract+integration+security **118/118** exit 0；日志 `/tmp/pcw-t5-obs05-node24-full.log`。
- **`npm run probe:dsh`**：ok=true；`buildRepeatable/distMatchesBuild/dirNameIndependent/dynamicIdGuard/packageName/bundlePatch/cordisPatchName` 全 true；`dist/client.js` sha256 `620352b3be26a64f906b6c340fc3afa7a100d88a9a6e17626167ad3f47a5b4ea`（T5 未改客户端，与 T1–T4 一致）；日志 `/tmp/pcw-t5-obs05-probe.log`。
- **独立性/密钥**：`node scripts/check-independence.mjs` → 45 files，0 违规（`/tmp/pcw-t5-obs05-indep.json`）；`node scripts/secret-scan.mjs` → 45 files，0 hits（`/tmp/pcw-t5-obs05-secret-scan.log`）。
- **T5 负控（红证 + 还原绿，`/tmp/pcw-t5-negative-controls.log`）**：
  1. 禁用信任栅栏（`http.js` bypass `checkTrustFence` 结果）→ `trust-fence.test.mjs` + `t5-routes.test.mjs` 红（exit 1，fail 3）；
  2. 禁用跨站检查（`trust.js` 忽略 `sec-fetch-site`）→ 同上红（exit 1，fail 3）；
  3. 禁用 confirm 提交前 token/digest 校验（`publications.js` 跳过 `verifyAndConsume`）→ `t5-publications.test.mjs` 红（exit 1，fail 2）；
  4. 让 `content_request_publish` 返回 token（helper 注入 `token`）→ `t5-contract.test.mjs` + `t5-tools.test.mjs` 红（exit 1，fail 2）；
  还原三文件（diff 确认逐字节恢复）后目标测试 **21/21 绿**（exit 0）。
- **T5 评审修复负控（`/tmp/pcw-t5-fix-negative-controls.log`）**：
  1. 禁用 gate-a-challenge 站点预览校验 → `t5-gate-a-challenge.test.mjs` 红（fail 1）；
  2. 禁用 `evaluateReview` 对 preflight `site-vitepress` 结果的要求（接受 partial）→ `preflight-site-gate.test.mjs` + `review-version.test.mjs` 红（fail 2）；
  3. 禁用 advance 的 site-vitepress 合并与 site gate 判定（恢复旧绕过）→ `t5-preflight-gate.test.mjs` 红（fail 2）；
  还原三文件后目标测试 **24/24 绿**（exit 0）。
- **修复 TDD 红证**：先写新回归测试，修复前 `test/unit/preflight-site-gate.test.mjs` 2/2 红、`test/integration/t5-preflight-gate.test.mjs` 2/2 红、`test/integration/t5-gate-a-challenge.test.mjs` 2/2 红（汇总 `/tmp/pcw-t5-fix-red-all.log`）；修复后 24/24 绿。

## 7. OBS-02 隔离真宿主冒烟与 configEditor 双 re-apply 证据

- 证据文件：`/tmp/pcw-t5-smoke/host.log`（脱敏摘要；无 cookie/token；原始日志脱敏为 `/tmp/pcw-t5-smoke/host-raw.redacted.log`；复跑脚本 `/tmp/pcw-t5-smoke/run-smoke.sh`，观察插件位于 `/tmp/pcw-t5-smoke/observer`，仅用于隔离冒烟，不在产品 `src/` 中）。
- 隔离环境：`DSH_HOME=/tmp/pcw-t5-smoke/dshhome`、profile `t5probe`（`link:` 指向 T5 worktree，plugin config 的 dataDir/legacyTokenFile/blogRepoDir 全在 `/tmp/pcw-t5-smoke`）；host 以 `dsh --profile t5probe --port 0 --no-open` 启动，真实 profile/凭证/数据未触碰。
- host.log 摘要（脱敏）：
  - `GET /content-api/ping` 带登录 cookie：200 `ok=true`；
  - `GET /content-api/ping` 无 cookie：401 `code=unauthorized`；
  - 坏 `Host: evil.example`：403（DSH 层纯文本 `forbidden`）；跨站 `Origin: http://evil.example` POST `/ideas`：403（DSH 层纯文本）；
  - `GET /content-api/does-not-exist`：404 `code=not_found`；
  - 本地写标记 `POST /content-api/ideas`：200 `ok=true`；`GET /content-api/state`：200 `ETag W/"1"`；
  - `facts-before/after`：插件 entry 恰 1 个（`personal-content-workbench`，observer 另 1 个）、`contentTools=18`；
  - **configEditor 连续两次编辑**（写隔离 profile `cordis.patch.yml`，切换隔离 `dataDir: data → data2 → data`）：两次均 `ok=true, fileChanged=true, fileContainsMarker=true`；每次编辑后 `GET /content-api/ping` 200、`GET /content-api/state` 200；`dataDir` 切换后 `/state` 观测到 `revision=1 ideas=1 → revision=0 ideas=0 → revision=1 ideas=1`，证明真实宿主两次 re-apply 生效；两次编辑后插件 entry 仍 1、contentTools 仍 18、原始日志 duplicate/route-error 模式 0 命中；
  - 边界：`realProdExists before=false after=false`；真实 `~/.dsh/profiles/desktop/cordis.patch.yml` 元数据 `mtime:size` 前后一致（`1797445655:2154`）；无 `/tmp/pcw-test-*` 残留（测试 host 均清理）。

## 8. 偏差/契约说明与待后续任务项

1. **默认 stub 适配器范围**：T5 只保证本地预检/路由/确认门流程与 stub 注入契约；真实站点临时 clone/构建/deploy/远端 health（T10）、微信渲染/封面/导出与完整基线检查（T8/T9）、语雀只读连接器/token 解析/mock 错误矩阵/导入器最终接线（T7）按任务 DAG 后置；默认 `wechat` preflight 目前覆盖基线标题/正文与标题长度 API 限制，未实现资产/封面/渲染检查；默认 `site` 未真实执行 clone/build；默认 `manual-export.publish`/`wechat.publish` 抛 `capability_unavailable`。
2. **refresh/import 的 T5 基线**：`POST /articles/import-legacy` 当前从 `ai/*.md` frontmatter 导入全部有 title 且未 `publish:false` 的文章元数据（含 slug/yuque_doc_id/canonical_url，canonical_url 优先 frontmatter `canonical_url/url`，否则由配置 `siteBaseUrl + /ai/<date>-<slug>.html` 生成；`articles` 表无 date/topic 列故不落库 date/topic 字段）；topic-pool 导入按真实 Markdown 表格解析并让 published 行创建 published article+external link；T7 可按最终语雀/导入契约补齐/调整（真实 topic-pool 副本已验证 11/0 与重复 11 skipped、#9 canonical_url 正确）。
3. **`POST /publications/:id/verify` 响应形状**：契约仅规定“只读验证”动作；实现返回 `{publication}`（同 cancel/mark-published 风格），记录 `verifyHttpStatus/verifyAt` 并写 `publication.verified`；外部请求走注入 `services.fetch`，T5 测试不触真实网络。
4. **`GET /credentials`**：不存在 GET 处理器；路由层对已存在路径的未支持方法统一 405 `method_not_allowed`（与 POST `/ping` 405 一致），无任何凭证数据返回；`/channels/wechat/credentials` 与 `/wechat/*` 均为 404。
5. **preflight advance 与默认 site 门禁完整性（评审修复 c477c6a）**：drafting→ready 为契约 §2.3 特例（不是状态机通用边），路由写单条 `article.status_changed(from=drafting,to=ready,reason='preflight.advance')`；`advance:true` 始终评估/并入 `site-vitepress`（空 `channelIds` 400；无版本不推进），只有 site-vitepress `gateStatus.site=true` 且状态在 drafting/in_review/needs_revision 才推进；`preflight.completed` 事件只有携带 `site-vitepress` 结果时才可作为 ready 依据，partial/legacy 事件被 `evaluateReview` 跳过且不能清除既有 site blocker（回归测试覆盖 a–d 场景）。
6. **`tool.invoked`**：契约 §6 审计段明确要求 `tool.invoked` 加入 §2.7 白名单；实现已加入并将所有工具调用（含失败/被拒）写入该 action；此前误以为 §2.7 遗漏的缺口询问已按 §6 原文撤销，无契约改动。
7. **mark-published 文章状态**：手动回填成功时若文章状态非 `published/needs_revision/archived`，按契约直接置 `published` 并写 `article.status_changed`（因为状态机无 ready→published 通用边）；event payload `reason:'manual_published'`；若已是 published/needs_revision 不改文章状态。
8. **OBS-05（QA P3 测试盲区，已在 `3a125bb` 关闭）**：T5 契约测试原来只断言空库 `/state`，禁用 `stripSnakeKeys` 时契约层仍绿；已改为通过真实流程创建 article/version/preview/publication 后断言非空 state 与详情响应递归 camelCase-only，并用禁用 `stripSnakeKeys` 变异负控证明契约测试本身能红（`/tmp/pcw-t5-obs05-negative.log`）。
9. **评审修复项（c477c6a）**：① 新增 `POST /publications/:id/gate-a-challenge` 补齐 Agent/工具创建 pending 的 Gate A 确认链（重签作废旧 token、校验当前版本/预览、事件无明文 token、`gateAChallengeAvailable` 与实际一致）；② 修复 preflight `advance`/site 门禁被 channelIds 子集/空集绕过的问题与 `evaluateReview` 默认 gate 完整性；③ P3：request/mark-published 显式非当前 versionId 分别以 409 `preview_required` / 400 `bad_request(field=versionId)` 拒绝（工具 helper 同步校验）；详见 §6 回归测试与负控。
10. **未实现/禁止项**：无 `/wechat*` 路由/凭证/工具、无微信 API 客户端文件（静态扫描通过）、无定时器/定时巡检/`ctx.schedule`、无运维看板/`ops` 任务、无备份恢复/删除/凭证写工具、无内嵌 AI、无外部写调用；真实 `deploy` 路径由 T10 用 `deps.exec`/临时 clone 验证，本 T5 未执行真实部署。

## T6 后续状态（2026-12-17）

- T6 已在 T5 最终 HEAD `526b1d5` 之上完成并单独提交；Client 壳/6 视图/ETag 轮询/ConfirmDialog（Gate A/B + gate-a-challenge）/PreflightList/JobLog/ChannelSettings（只读凭证、wechat 仅导出说明）与 `dist/client.js` 已交付；报告 `docs/t6-report.md`。
- T6 新增 7 条测试；全量 `npm test` **125/125**（unit 94 + contract 9 + integration 18 + security 4）；Node24 全量 125/125；probe 全 true（dist sha `f2e7b26b…`）；independence 56/0；secret-scan 56/0；负控 `/tmp/pcw-t6-negative-controls.log`；隔离真宿主+Chrome 面板冒烟 `/tmp/pcw-t6-smoke/host.log`。

## T7 后续状态（2026-12-17）

- T6（`a72846b`）与 T7 已完成并各自独立提交；T7 交付语雀只读连接器（GET-only/mock fetch 错误矩阵/token 解析顺序/脱敏）、refresh 路由与工具真实 source 接线、真实 topic-pool 11/0 与重复 0/11 skipped、legacy 8/8 元数据无版本、坏路径 4xx 只读验证；最终全量 **131/131**（unit 97 + contract 9 + integration 21 + security 4，含 T6 评审修复回归），Node24 131/131（T6 修复后），probe 全 true，independence 57/0，secret-scan 57/0；详见 `docs/t7-report.md`。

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

- T11 手工渠道 manual-export（jianshu/generic 真实适配器+每渠道导出包 md/html/meta/images/copy-checklist、图片资产门禁、mark-published 回填校验/幂等/事件、任务/链接/stale 回归）与 T12（18 个 content_* 工具全量接线核对、Client AI 辅助入口/修订任务看板/外部链接 UI/手工导出与回填 UI、dist 重建 sha `f28ae653…`/88214 B）已完成，基于 T10 最终 `aae494d` 新增 T11/T12 commits；未 push/未合并 main，T13 冻结。
- 最新全量 npm test **176/176**（unit124+contract15+integration33+security4；`/tmp/pcw-t11t12-npmtest.log`）；Node24 176/176；probe 全 true+distMatchesBuild/dirNameIndependent；independence/secret-scan 70/0；T11 负控 `/tmp/pcw-t11-negative-controls.log` 3 项红还原绿；T5/T7/T9/T10 回归保持；真实环境零触碰；报告 `docs/t11-report.md`、`docs/t12-report.md`。

## T13 后续状态（2026-12-17）

- T13 M7（E2E 演练支持/备份恢复复查/安全扫描/打包文档/AC 证据矩阵）已完成，基于 T11/T12 最终 `b83ffc5` 新增 T13 commit；未 push/未合并 main，真实环境零触碰，未执行真实 deploy/push/真实语雀写。交付：`test/integration/t13-e2e.test.mjs`（`npm run test:e2e`，选题导入→refresh→预检→站点预览/Gate A/Gate B fake deploy/verify→公众号导出→手工导出+回填→修订 stale+revise→Orca 53 字 fixture）、`test/integration/t13-backup-e2e.test.mjs`、`test/contract/t13-package-contract.test.mjs`、`test/fixtures/e2e/orca-article.md`；`README.md` 完整文档+L4 runbook；`docs/acceptance-matrix.md` AC-1..AC-12；`docs/t13-report.md`。
- 最新全量 npm test **176/176**（unit124+contract15+integration33+security4；suite-guard false/false/unchanged；`/tmp/pcw-t13-npmtest.log`）；Node24 176/176；probe 全 true+distMatchesBuild（dist f28ae653…/88214 B 不变）；independence/secret-scan 70/0；T13 负控 `/tmp/pcw-t13-negative-controls.log` 3 项红还原绿；npm pack dry-run 189 files 含 dist/docs/icon/cordis/README（`/tmp/pcw-t13-pack.json`）；T5/T7/T9/T10/T11/T12 回归保持。等 sa 评审 + qa 独立验证 → Phase 1 最终验收（qa 准出 + owner 确认）。
