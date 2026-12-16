# T2 领域核心 — 实现报告

- 最终分支状态（T2–T4 + T1 修复 + P2 修复后，OBS-04）：`m1/t1-foundation`；历史 `afb0487`→`8797f79`→T2 `ea4a56f`→T3 `2275f76`→T4 `4be0efb`→T1 修复 `b966d84`→P2 修复 `a761f49`→OBS-04 文档小修（最终 HEAD 见交付消息）。最终全量 `npm test` exit 0：unit **89/89** + contract 1/1 + integration 1/1 + security 4/4 = **95**；Node24.22.3 unit 89/89；`secret-scan` 34 files 0 hits；`probe:dsh` 全 true（dist sha256 `620352b3…`，`dirNameIndependent:true`）；详见 `docs/t2-t4-final-report.md`。

- 分支：`m1/t1-foundation`（基于 T1 `8797f79`；本地提交，不 push/不合并）
- 范围：`src/host/shared/{statuses,errors,events}.js`、`domain/{hash,dto,links,ideas,articles,versions}.js`；不接 HTTP/适配器/渲染。
- 事件：T2 服务通过注入的 `events`（`emit`/`record` 或函数）写事件；T3 落库 events 服务并接入 createWorkbench。

## 交付
- `shared/statuses.js`：文章状态迁移表（契约 §2.3 全部合法边，其它 409 `invalid_state_transition`）、选题→文章状态映射（idea/writing/ready/published；dropped 拒绝）、发布/任务状态常量。
- `domain/hash.js`：正文 CRLF/CR→LF + 去尾部空行；`parseGateMeta`（`---` frontmatter 与 ```` ```yaml ```` 同规则）；`buildCanonical/serializeCanonical` 固定键序 `v/title/body/meta(blog/status/topic/date/slug/description)`；`computeContentHash=sha256(utf8(canonical_json))`；`extractImageUrls`/`countWords`/`canonicalJson`。
- `domain/links.js`：`normalizeExternalLinks` 校验数组/kind/label/http(s) URL/重复；`entity_links` 表 + `external_links_json` 双向同步；`link.added`/`link.removed` 事件；支持 idea/article/task 实体。
- `domain/ideas.js`：CRUD、字段（column/angle/source_refs/visual_note/source_row/external_links）、状态校验、软删除、`idea.created`/`idea.updated`。
- `domain/articles.js`：直接创建默认 outline（可显式 idea|outline）；由选题映射状态与 `canonical_url`（取 source_refs/链接）；`channelOverrides`（兼容 `channelTitleOverrides` 请求别名）及 wechat 短标题 1–32 码点校验；`ifRevision` 乐观锁（409 `conflict` + `current`）；`sourceUpdated` 派生；状态迁移/`review_blocked`（可注入 `reviewProvider`，默认读最近 `review.completed`/`preflight.completed` 事件）；事件 `article.created/updated/status_changed`。
- `domain/versions.js`：`createVersion`（空正文/缺正文 `unsupported_document` 不落库；version_no 递增；canonical/content hash/word_count/image_manifest/gate_meta 落库；current/source_hash 更新）；`refresh`（失败→`article.yuque_refresh_failed` 且不覆盖 current/旧版本/last_synced_at；同 hash→`changed:false,version:null` 仅更新时间 + `article.yuque_refreshed changed:false`；回滚历史 hash→不建版本/不标 stale/不建任务、只写 `version.rollback_detected`（payload 含 `matched_version_id`）；新 hash→新版本 + 同事务将旧版本 `published|draft_pushed|manual_done` → stale（其余不动）+ 唯一 `revise` 任务（`idempotency_key='revise:'+articleId+':'+newVersionId`、channel_ids/checklist 每渠道一项、title `修订：<title>（vN）`）+ ready/published→needs_revision + 事件 `version.created`/`publication.stale`/`revise.created` + `article.yuque_refreshed changed:true`）；`ensureReviseTaskForVersion` 幂等；并发 duplicate refresh 只 1 版本/1 任务。

## 测试与负控
- 新增单测：`hash.test.mjs`、`state-machine.test.mjs`、`versions.test.mjs`、`refresh.test.mjs`、`stale-revise.test.mjs`、`links-ideas.test.mjs`（20 条）。
- 红证：实现前运行 6 个测试文件全部失败（`/tmp/pcw-t2-red.log`，0 pass / 9 fail import/suite 级；实现过程中 1 条状态机用例因未注入 reviewProvider 失败后修正）。
- 绿：`npm test` 全绿（unit 60 + contract 1 + integration 1 + security 4 = 66）；`check:independence` 0 违规。
- 变异负控（`/tmp/pcw-t2-negative-controls.log`，每次变异后已还原）：
  1. stale 条件去掉 `manual_done` → stale/revise 用例红；
  2. stale 条件加入 `failed` → stale/revise 用例红；
  3. 禁用 revise 幂等检查并改成新 key → 重复/幂等用例红；
  4. 禁用回滚分支（改成建新版本）→ refresh/stale 回滚用例红。
- 额外内置负控：非法迁移不落库且不写事件；ready 缺版本/审校 blocker 拒绝（含 findings）；空正文/失败 refresh 不覆盖 current 与 last_synced_at；回滚只写 1 条 rollback 事件；DB `tasks.idempotency_key` 唯一索引兜底。

## 说明/偏差
- DTO 裁定（sa/CEO 定稿）：`articleToDto`/`versionToDto` 等内部 DTO 可保留 snake_case 别名；但 `/content-api/*` 响应必须仅输出 camelCase（T5 路由/序列化负责剥离 snake 别名并加契约测试，T5 不得直接返回双字段 DTO；请求别名仅接受契约明确列出的如 `channelTitleOverrides`）。详见 `docs/t2-t4-final-report.md`。
- 回滚到历史 hash 时返回 `version:null, changed:false, rollback:true`（与 QA AC-2 一致）；不变 refresh 返回 `version:null`。
- 本地 `createVersion` 不触发 stale/revise（stale 仅按契约 refresh 算法触发）。
- ready 默认 review provider 读取 events 表最近 `review.completed`/`preflight.completed`；P2 修复后强制校验该事件必须属于当前版本（`payload.versionId === currentVersion.id` 或 `payload.contentHash === currentVersion.contentHash`；缺失按 `review.missing`、不匹配按 `review.stale_version` 阻断，若两者同时存在须一致）；T5 写这两类事件必须同时带 `versionId` 与 `contentHash`（登记在 `docs/t2-t4-final-report.md`）。P2 回归：`test/unit/review-version.test.mjs`。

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
