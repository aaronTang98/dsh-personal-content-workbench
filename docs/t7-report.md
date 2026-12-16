# T7 交付报告：语雀只读连接器 + 导入器 + refresh 接线

> 分支：`m1/t1-foundation`（基于 T6 `a72846b` 之上叠加；本地未 push/未合并 main、未部署）
> Worktree：`/Users/tanglei/github-blog-workspace/dsh-personal-content-workbench-t1`
> 日期：2026-12-17
> 范围依据：契约 v1.0 §9.2 T7、§4.2（只读连接器）、§2.4（refresh/导入）、§2.6（token 解析/脱敏）、§2.7/§12.4；PRD v1.0；qa 测试策略 v1.3。
> 边界：所有测试使用 `/tmp` fake home + 临时 dataDir；真实 `vitepress-blog` 仅只读（前后文件 hash+mtime 逐项不变）；真实 `~/.dsh`/profile/凭证未触碰；未调用语雀写接口（所有 mock fetch 断言仅 GET）；未执行可选 L4 真实语雀请求。

## 1. 实现范围与文件

- `src/host/sources/yuque.js`（新增）：
  - `createYuqueSource({config, credentials, secretsRegistry, fetchImpl, timeoutMs})` → `{baseUrl, repo, timeoutMs, resolveToken, fetchDocument}`；
  - 只读 GET `<yuqueBaseUrl>/api/v2/repos/<repo>/docs/<docIdOrSlug>`，头 `X-Auth-Token`、`Accept: application/json`、固定 `User-Agent: dsh-personal-content-workbench/0.1`；支持 `config.yuque.baseUrl`（默认 `https://www.yuque.com`）、`repo`（默认 `baitangcoffee/blog`）、`timeoutMs`（默认 30000；`globalThis.setTimeout` + `AbortController`，无服务器常驻定时器）；无任何 POST/PUT 写方法。
  - 文档目标解析：`yuqueDocId` → `yuqueUrl` 末段 slug → `article.slug`；缺失报 `bad_request`；支持顶层 JSON 或 `{data:...}`；解析 `id/slug/title/body/updated_at/word_count/url/book.namespace` 与 `meta`（`parseGateMeta(body)`）；空/空白正文 → 422 `unsupported_document`（不伪造版本）。
  - 错误映射：401/403 → 502 `external_auth`；404 → 404 `not_found`；429 → 429 `busy`（带 retry-after 提示）；5xx/非 JSON/空响应/无效响应 → 502 `external_http`；超时/Abort → 504 `external_timeout`；所有错误消息/redact 不含 token（fetch 异常消息经 `redactText(registry)`）。
  - token 解析顺序：`credentials.get('yuque.token')`（CredentialStore 默认 file/legacy 回退）→ 若未配置且 `yuque.legacyTokenFile` 有效则只读 legacy 文件（不复制/不写回）→ 缺失 409 `credential_missing`；解析到的值注册进 `secretsRegistry` 供统一脱敏；读取 legacy 不写盘。
- `src/host/app.js`：默认 `services.yuqueSource = deps.yuqueSource ?? createYuqueSource({config: merged, credentials, secretsRegistry, fetchImpl})`，`deps.yuqueSource` 仍可注入覆盖；T5 路由/工具沿用同一 source。
- `src/host/routes/index.js` / `src/host/tools.js`：refresh 路由与 `content_refresh_yuque` 工具通过统一 source 接线（无业务代码分叉）；`content_import_topic_pool` 复用 importer。
- `src/host/domain/importer.js`：
  - topic-pool.md 真实 Markdown 表格解析（选题/栏目/核心角度/素材-切入点/视觉设计/状态，忽略使用方式/备注），按 title 去重；published 行提取 URL/`doc_id` 创建 published article + external link + canonical_url；若已有同 doc_id/title article（如 legacy 先导入）则关联/补 external link 而不重复创建；坏路径/空文件/越界路径 4xx 不写库；不修改源文件。
  - legacy `ai/*.md` frontmatter 导入：只导元数据（不导正文/不建版本/不改博客文件），按 `yuque_doc_id`/title 幂等；跳过 `index.md` 与非文章；缺失 `yuque_id`（真实 `2026-12-13-memory-checkpoint.md`）时从只读 `docs/topic-pool.md` 的 published 行按 canonical URL/slug/date 回填 `yuque_doc_id`/`yuque_url`（#6 → 295170330），保证 #2/#6/#9 元数据与后续去重一致；canonical_url 优先 frontmatter `canonical_url/url`，否则 `siteBaseUrl + /ai/<date>-<slug>.html`。
- `test/fixtures/yuque/`：`doc-v1.json`、`doc-v2.json`、`doc-empty-body.json`、`doc-default-top-level.json`、`error-401.json`（语雀 doc JSON/错误样例）。
- `test/helpers/t5-fixtures.mjs`：新增 `useRealYuqueSource` 选项供 T7 使用默认 source + mock fetch（不改变 T5 默认 stub 行为）。

## 2. 验收对应

- **mock fetch**：`test/unit/yuque-source.test.mjs` 断言 200 字段/gate meta/顶层 JSON 回退；URL 精确；方法仅 GET；头 `X-Auth-Token/Accept/User-Agent` 正确；fetch 注入生效；401/403/404/429/500/503/非 JSON/空响应/空正文/fetch 异常(含哨兵)/超时全部按错误码映射且消息无哨兵、只 GET。
- **token**：解析顺序（credential store 优先于 legacy file；legacy 只读且内容不变；都缺失 409 `credential_missing` 且不触网）；token 注册到 secrets registry；测试扫描 mock headers 有 token、但错误/state/events/SQLite 文件均无哨兵。
- **refresh 集成**（`test/integration/t7-yuque-refresh-import.test.mjs` 真实 HTTP host + mock fetch）：创建 v1（changed true、`version.created`/`article.yuque_refreshed` payload 带 versionId+contentHash）→ 同 hash/不同 updated_at 不变（version null、事件 changed:false 带版本双字段）→ manual_done 发布后 v2 → staleCount 1 / publication.stale / revise.created / 文章 needs_revision → 文档回滚到 v1 历史 hash → changed false/rollback true/version null/不建版本/current 保持 v2/`version.rollback_detected(matched_version_id=v1)` → 401/403/404/429/503/非 JSON/空响应/空正文/超时错误矩阵均保留现有版本与 current、写 `article.yuque_refresh_failed`、无哨兵 → `content_refresh_yuque` 工具走同一 source 并写 `tool.invoked`（agent actor）。所有 mock fetch 断言 method GET 且 URL 仅 `/api/v2/repos/baitangcoffee/blog/docs/295429587`；无 POST/PUT 写语雀。
- **导入**（真实 `vitepress-blog/docs/topic-pool.md` 与 `ai/*.md` 只读）：
  - 首次 topic-pool：`imported=11, skipped=[]`, `createdArticleIds=3`；字段 title/column/angle/sourceRefs/visualNote/status 正确；#9 `published` 且 canonical_url=`https://aaronTang98.github.io/ai/2026-12-16-orca-vs-multica.html`、external link 存在、无版本；
  - 用户编辑 idea 后重复导入：`imported=0, skipped=11` 全部 `already_exists`，编辑保留；
  - legacy：独立 host 首次 `imported=8, skipped=[]`（含 #2 `294405402`/slug `agent-tool-contract`、#6 `295170330`/slug `memory-checkpoint`、#9 `295429587`/slug `orca-vs-multica`，canonical URL 均含 date+slug），无任何 `article_versions`；重复 `imported=0, skipped=8` all `already_exists`；先 topic-pool 后 legacy：`imported + skipped = 8`、doc_id/文章不重复、`index.md` 跳过、无版本；`content_import_topic_pool` 工具幂等（0/11 skipped）且不覆盖编辑；
  - 坏路径/空文件/越界：topic-pool `../outside`、绝对越界、空文件、缺失文件；legacy `../outside`、`/etc/passwd`、缺失目录 均 4xx 且不写库；
  - 真实文件只读：测试前后 topic-pool.md 与全部 `ai/*.md` 的 sha256/mtime 逐项一致；未写真实仓库。

## 3. 负控（`/tmp/pcw-t7-negative-controls.log`，均红后还原）

1. 语雀 source 方法 `GET` 改 `POST` → T7 单元/集成测试红（exit 1，fail 3）；还原后绿；
2. 去掉 token 脱敏注册（sentinel 注册被短路）→ 单元测试红（exit 1，fail 3，错误消息泄漏哨兵）；还原后绿；
3. 去掉导入 title 去重键 → 真实导入集成测试红（exit 1，fail 1，重复导入不再 0/11 skipped）；还原后绿。

## 4. 验证（T7 HEAD）

- 新增测试 5 条：`test/unit/yuque-source.test.mjs`（3）、`test/integration/t7-yuque-refresh-import.test.mjs`（2）。
- 全量 `npm test` exit 0：unit **97/97** + contract **9/9** + integration **20/20** + security **4/4** = **130/130**；suite-guard `{"ok":true,"existsBefore":false,"existsAfter":false,"unchanged":true,...}`；日志 `/tmp/pcw-t7-npmtest.log`。
- 嵌入 Node 24.22.3 全量 **130/130** exit 0；日志 `/tmp/pcw-t7-node24-full.log`。
- `npm run probe:dsh`：ok=true；`buildRepeatable/distMatchesBuild/dirNameIndependent` 全 true（dist sha 仍 `f2e7b26b…`，T7 未改 client）；日志 `/tmp/pcw-t7-probe.log`。
- `node scripts/check-independence.mjs`：57 files，0 违规（`/tmp/pcw-t7-indep.json`）；`node scripts/secret-scan.mjs`：57 files，0 hits（`/tmp/pcw-t7-secret-scan.log`）。
- 探针/真实边界：未调用真实语雀 API（L4 只读真实语雀为可选项，本轮未执行；mock fetch 已覆盖全部验收错误矩阵与刷新场景）；真实 `~/.dsh/personal-content-workbench` 不存在、真实 profile/凭证未变、`vitepress-blog` 只读且 git 干净、main 已由 sa fast-forward 到 T5 最终 HEAD `526b1d5`（T6/T7 分支未合并 main）；分支未 push/未合并。

## 5. 偏差/风险与后续

1. L4 只读真实语雀未执行（契约可选项；需要真实 token 且不改仓库/不写语雀；mock fetch 全部场景已覆盖）。
2. `/articles/import-legacy` 仍按 T5/T7 验收导入 `ai/*.md` 中全部 8 篇已发布元数据（非仅 #2/#6/#9 三篇；#2/#6/#9 均包含并可关联），其中 #6 的 doc_id 来自只读 topic-pool published 行回填；legacy 导入不保存本地 `date/topic` 列（articles 表无该列；canonical_url 包含日期与 slug，`yuque_updated_at` 按 frontmatter 保留）。
3. `src/host/sources/yuque.js` 使用 `globalThis.setTimeout` 做单次请求超时保护并在 finally 清理（非定时巡检/无常驻 timer；独立性扫描通过）；fetch 注入覆盖 `deps.fetch`，测试绝不触网。
4. 后续 T8/T9/T10 的真实微信渲染/封面/导出、站点临时 clone/build/deploy、health/verify 远程检查按 DAG 继续；T7 只读连接器不提供任何写接口/写方法。

## 6. T6 评审修复后续（2026-12-17）

- sa 评审发现 T6 发布单装饰字段/取消闭包/Dashboard 传参问题；T6 修复 commit 已单独提交（不改 T7 树）：`/state` 与 `/articles/:id` 的 publications 附 `gateAChallengeAvailable/gateBChallengeAvailable/latestJobId`；PublishRun 显式传 publicationId 取消；Dashboard 传 articleId+publicationId。
- 修复后全量 **131/131**（unit 97 + contract 9 + integration 21 + security 4），Node24 131/131，dist sha `9b4225ab9f5a08b4c98afbb619de6bafc5d679be06379f69e904f20cc9059774`（61633 B），probe 全 true，independence 57/0，secret-scan 57/0；浏览器端到端 `/tmp/pcw-t6-ui-smoke/host.log`、负控 `/tmp/pcw-t6fix-negative-controls.log`；详见 `docs/t6-report.md` §5。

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
