# T13 交付报告：E2E 演练支持、备份/恢复复查、安全扫描、打包与文档、AC 证据矩阵（M7，Phase 1 最后任务）

> 分支 `m1/t1-foundation`，基于 T12 最终 `b83ffc5` 新增 T13 commit；main 仍 `b83ffc5`；未 push/未合并；未执行真实 deploy/push/真实语雀写；真实 `vitepress-blog` 与 `~/.dsh` 零触碰；测试全部 `/tmp` fake home + 临时仓库副本 + suite-guard；T13 之后进入 Phase 1 最终验收（qa 准出 + owner 确认）。

## 1. E2E 演练支持（可复跑）
- `test/integration/t13-e2e.test.mjs`（`npm run test:e2e`）：临时 dataDir + 临时 git blogRepoDir fixture + 注入 fetch/exec + mock yuqueSource（可修改正文）；覆盖完整链路：
  选题导入（`/ideas/import` topic-pool）→ 创建文章关联 `yuqueDocId`/idea → `refresh` 版本/hash → 状态 idea→outline→drafting → `/preflight` advance（公众号 export/manual true）→ 站点临时 clone 预览（真实配置仓库 `git status` 空/HEAD 不变）→ `/publications/request` → Gate A confirm + `site.sync_build` → Gate B challenge/confirm + fake deploy → `published` + `deploySha` → `/verify`（注入 fetch 200）→ 公众号 prepare/封面/导出/copyPage（`phoneWidth=375`）→ 手工 `jianshu` 导出包 + `mark-published` manual_done → 修改 mock 正文 refresh 新版本 → 旧 site published/jianshu manual_done 均 stale + 文章 needs_revision + revise 任务含 `fromVersionId=旧版本`/`relatedVersionId=新版本`/`channelIds` 含 jianshu+site-vitepress → Orca 53 字标题只读 fixture（`test/fixtures/e2e/orca-article.md`）预检 `export/manual=true`、`draft_push=false` 仅标题告警；真实仓库仅 Gate A 在临时 fixture 写入，真实环境未触；无 cdn 外网 fetch。
- `test/fixtures/e2e/orca-article.md`：只读 Orca 文章样例（53 字标题 + 本地图），用于 E2E 与公众号 53 字基线。
- `package.json` 的 `"test:e2e"` 已改为 `node scripts/run-tests.mjs --glob test/integration/t13-e2e.test.mjs --glob test/integration/t13-backup-e2e.test.mjs`（复用 suite-guard 真实验证真实 `~/.dsh/personal-content-workbench` 前后不变，覆盖 E2E 演练 + 备份恢复 E2E）。

## 2. 备份/恢复验证
- `test/integration/t13-backup-e2e.test.mjs`：HTTP `/backup/export`：写入已注册密钥回显 DB setting → 导出 fail-closed 500 `secret_leak`（不写快照）；清除后导出成功：`pcw-snapshot/v1`、无密钥 token、`jobs` 不导出、`confirm_tokens` 按契约导出但恢复丢弃；修改 settings/article → `/backup/restore {snapshotId, confirm:true}` → 数据恢复、pre-restore 快照生成、jobs 清空、confirm_tokens=0、`snapshot.restored` 事件、保留 ≤10 份。既有 T4/T5 备份测试保持（`backup-restore.test`、`snapshot.test`、`snapshot-cli.test`）。
- 现有实现无缺口；负控（去掉 serializeSnapshot `assertNoSecrets` 守卫→导出不再 secret_leak，本测试红）证明守卫有效。

## 3. 安全扫描/加固复查
- `npm run test:secret-scan`：70 files 0 hits；`npm run check:independence`：70 files 0 违规（无其它 DSH 插件 require/spawn、无微信 API/凭证入口/定时器/运维看板/内嵌 AI/docx）；`npm run check:wechat-html` 正例保持；T13 未发现新缺口。
- 关键边界既有测试保持：路径 jail/symlink（T9）、远程 redirect/下载上限（T9）、预览 repo HEAD/dirty 绑定（T10）、yuque.token fail-closed（T10）、job 日志 stdout/stderr 捕获+redactText+findings 脱敏（T10）、工具与 HTTP 门禁同构/共享 helper（T11/T12 BUG-10）、manual health 只读（T12）、AI 提示词/会话降级（T12）。
- 真实 token 只读核对方法写入 README 安全/配置节（不打印/不写日志/不入快照；本任务未读取真实 token 值）。

## 4. 打包/文档
- `README.md`：安装/本地开发/测试脚本/配置（PCW_DATA_DIR、凭证方式、站点/公众号/手工渠道）/数据目录/备份恢复（CLI+HTTP）/安全边界/已知限制与后置项（M5 微信草稿/API 后置、真实 deploy 逐次确认、真实语雀测试 doc 需授权、真实浏览器 E2E 后置）/真实 L4 演练 runbook（真实语雀测试 doc `blog:false/status:draft` 创建/修改/清理步骤 + 真实 deploy 步骤，均标注 owner 逐次确认，不在本任务执行）。
- `docs/acceptance-matrix.md`：PRD AC-1..AC-12 矩阵（实现/自动化测试命令/证据/真实外部步骤 owner 确认；AC-6 后置）；含 Phase 1 后置与 T13 后 QA Chrome smoke 观察。
- `test/contract/t13-package-contract.test.mjs`：校验 package.json name/type/main/exports（./client/./icon/./cordis.patch.yml/./package.json）、dsh.bundle.patch/客户端 inject、engines.node>=24、运行时依赖仅白名单 `markdown-it`/`@resvg/resvg-js`/`sharp`、test:e2e 脚本、dist/client.js/icon.svg/cordis.patch.yml/README/docs/acceptance-matrix/LICENSE 存在、README 章节关键词、AC-1..AC-12 全部映射且 AC-6 后置、微信/手工 adapter/复制页无禁用表面。
- `npm pack --dry-run --json --cache /tmp/pcw-t13-npm-cache`（默认 npm cache 因本机权限不可写，改用 /tmp cache）：exit 0，**191 files**（含 `docs/t13-report.md` 落盘后重跑；当前未设 `files` 白名单，包含 test/ 文件，已确认无 node_modules/.env/secrets/tmp/logs/db/密钥数据），包含 dist/client.js、icon.svg、cordis.patch.yml、README.md、docs/acceptance-matrix.md、docs/t1..t13、LICENSE、src/host/index.js、package.json；证据 `/tmp/pcw-t13-pack.json`（以最终 HEAD 重跑为准）。

## 5. 测试/负控/全量
- 新增 T13 测试 3 条（integration 2：E2E 演练、备份恢复 E2E；contract 1：打包/文档契约）。
- 负控 `/tmp/pcw-t13-negative-controls.log` 3 项均红后还原绿（T13 3/3）：① 去掉 `serializeSnapshot` `assertNoSecrets` 守卫 → 备份测试红（导出不再 fail-closed secret_leak）；② E2E 去掉 site deploy 执行步骤 → E2E 红（fake deploy 断言失败）；③ package.json 去掉 `./client` export → 打包契约红；还原后 3/3 绿。
- 全量（干净新 HEAD）：`npm test` **176/176**（unit124+contract15+integration33+security4；suite-guard false/false/unchanged；`/tmp/pcw-t13-npmtest.log`）；嵌入 Node24 **176/176**（`/tmp/pcw-t13-node24.log`）；`npm run probe:dsh` 全 true+distMatchesBuild（dist 不变 `f28ae653…`/88214 B；`/tmp/pcw-t13-probe.log`）；independence/secret-scan 70/0（`/tmp/pcw-t13-indep.json`、`/tmp/pcw-t13-secret.log`）；T5/T7/T9/T10/T11/T12 回归保持；边界：真实 `~/.dsh/personal-content-workbench` 不存在、真实 `vitepress-blog` clean/HEAD 未变、main 仍 `b83ffc5`、未 push、未执行真实 deploy/push/真实语雀写；worktree 干净。

## 6. 真实 L4 演练与后置
- 真实 L4 演练步骤（真实语雀专用测试 doc 创建/修改/清理、真实 Gate A 实跑 + 真实 deploy/push）已写入 README runbook，**本任务未实际执行**，均由 owner 在验收阶段逐次确认；Phase 1 验收止于本地 build/临时 fixture + owner 确认窗口。
- 保留观察：无真实浏览器 UI click/表单 E2E（静态契约+纯函数单测+构建检查+HTTP/CLI 探针覆盖；建议 QA Chrome smoke 或后续里程碑补）；Phase 1 最终验收由 qa 准出意见 + owner 确认。

## 7. 真实浏览器 smoke/E2E（隔离 DSH + Chrome CDP；CEO 补充要求，最终 HEAD 见交付消息）

- 新增 `scripts/smoke-ui.mjs`（`npm run smoke:ui`，`--` 无参数；隔离根默认 `/tmp/pcw-t13-smoke`，可用 `PCW_SMOKE_ROOT` 覆盖）：隔离 `DSH_HOME`/profile `t13probe`（link 本 worktree，独立 `dataDir`/`blogRepoDir`/无真实凭证 legacy 文件）+ 临时种子（createWorkbench 建文章/版本/修订任务/外部链接/site preview job/pending publications）+ headless Chrome CDP（独立 `/tmp` user-data-dir；Chrome 本身使用真实 HOME 避免 fake HOME 导致 Chromium 导航挂起；DSH 使用 fake HOME/DSH_HOME）；启动前后对比真实 `~/.dsh/personal-content-workbench` 不存在、真实 profile 元数据未变，禁止泄露 token/cookie（host.log 脱敏）。
- 覆盖并通过的真实浏览器步骤（19 steps）：侧栏点击「内容工作台」→ `[data-pcw-panel="main"]` + 6 个视图导航（dashboard/ideas/pipeline/article/publish/channels 逐一点击渲染）；文章详情（needs_revision → 修订提示：受影响渠道 jianshu/site-vitepress、旧版本→新版本、修订任务看板、已有外部链接）；外部链接表单新增（`浏览器新增链接`）→ 列表出现 → 删除；修订任务看板「流转任务状态」→ todo→doing（并显示「任务已更新为 doing」）；AI 辅助：无 bridge 点「打开 DSH 会话」→ 显示只读提示词、状态「未检测到可用的 DSH 会话接口，已显示只读提示词…」不宣称已打开；提示词含 18 个 content_* 工具、`发布需人工确认`、不能确认 Gate A/B；注入 `window.__PCW_HOST_BRIDGE__={openSession}` 后点击 → 调用 bridge、状态「已通过宿主接口请求打开 DSH 会话」且收到 prompt；发布执行页选择 jianshu →「生成手工导出包」→ 导出目录 `exports/jianshu/2026-12-16-t13-ui-1`/文件显示 → 填 URL「回填发布链接」→ `已回填：https://www.jianshu.com/p/t13-browser（manual_done）`；选择 wechat →「生成公众号导出包」→ WechatCopyPage 显示 375 预览（标题/正文）、点击「复制富文本」「复制 Markdown」均产生复制提示；文章2 发布执行页出现「Gate A 确认」、文章3 出现「Gate B 确认」入口；全程无 token/cookie/iframe/密码输入。
- 浏览器 smoke 发现并修复的 T12 UI 缺陷（已随 T13 修复并重建 dist）：① ArticleDetail 任务看板状态枚举误用 `in_progress`（服务端 TASK_STATUSES 为 `todo/doing/blocked/review/done`），导致流转 400；改为正确枚举与 `todo→doing→review→done` 流转；② WechatCopyPage 剪贴板写入被浏览器拒绝时 `copyRichHtml/fallbackCopy` 未捕获 reject 导致无提示；改为 catch + `execCommand('copy')` 回退 + 必定显示复制/回退/手动复制提示。
- 证据：`/tmp/pcw-t13-smoke/host.log`、`/tmp/pcw-t13-smoke/browser-result.json`（ok=true，19 steps，6 screenshots；realEnv before/after prodExists=false、profile meta 未变）、`/tmp/pcw-t13-smoke/screenshots/{01-dashboard,02-article-detail,03-ai-assist,04-manual-export-mark,05-wechat-copy-page,06-publish-gates}.png`；负控 `/tmp/pcw-t13-smoke/evidence/negative-control.log`：把 `openAiAssistSession` 无 bridge 改为宣称已打开并重建 dist → smoke 红（`AI unavailable fallback wrong: 已通过宿主接口请求打开 DSH 会话`，exit1），还原源码/重建 dist 后绿色 smoke exit0。
- dist 重建：`dist/client.js` sha256 `405e4d6674213159e1bd4dd4432d56632a023b7a9d10799c2b306ed18e34c0d8` / 88996 B；`probe:dsh` distMatchesBuild/dirNameIndependent true。
- 验证（干净新 HEAD）：npm test **176/176**（unit124+contract15+integration33+security4；suite-guard false/false/unchanged；`/tmp/pcw-t13-npmtest2.log`）；Node24 176/176（`/tmp/pcw-t13-node24b.log`）；probe 全 true（`/tmp/pcw-t13-probe2.log`）；independence/secret-scan 70/0；真实环境零触碰；README 已补 `npm run smoke:ui` 与已知限制/证据说明；T13 原 3 项负控 + 浏览器负控保持。

## 8. T13 评审 follow-up（sa/CEO/QA P3 + 浏览器 smoke 收口；最终 HEAD 见交付消息）

- 浏览器 smoke 已随 `87ed9c3` 提交（详见 §7）：隔离 DSH+Chrome CDP 19 steps/6 screenshots/负控；同时修复 T12 UI 缺陷（任务状态枚举、WechatCopyPage 剪贴板提示）并重建 dist `405e4d66…`/88996 B。
- P3 修补（随本 follow-up commit）：`test:e2e` 改为 `node scripts/run-tests.mjs --glob test/integration/t13-e2e.test.mjs --glob test/integration/t13-backup-e2e.test.mjs`（复用 suite-guard 校验真实 prod 目录前后不变，覆盖 E2E + 备份恢复 E2E）；package contract OBS-11 收紧为 `^\|\s*AC-${i}\s*\|` 表格行正则并对 AC-6 行断言“后置”，删 AC-12 行负控红证 `/tmp/pcw-t13-followup-negative-controls.log`；AC-4 文案「修订闭环」修正、AC-11/README 更新真实浏览器 smoke 表述；备份 E2E 补 `secret_leak` 失败后 snapshots 目录文件数不变断言；pack 实际计数按最终 HEAD 重跑为 **191 files**（含 `scripts/smoke-ui.mjs`；5c5597f 时 190；当前未设 `files` 白名单，包含 test/ 91 文件，已确认无 node_modules/.env/secrets/tmp/logs/db/密钥数据）；证据 `/tmp/pcw-t13-pack.json`。
- 验证（最终 HEAD）：`npm test` 176/176（unit124+contract15+integration33+security4；suite-guard false/false/unchanged；/tmp/pcw-t13-followup-npmtest.log）；`npm run test:e2e` 2/2（E2E+备份，suite-guard glob-1/glob-2 true；/tmp/pcw-t13-test-e2e.log）；Node24 176/176（/tmp/pcw-t13-followup-node24.log）；probe 全 true+distMatchesBuild（dist 405e4d66…/88996 B 不变；/tmp/pcw-t13-followup-probe.log）；independence/secret-scan 70/0（/tmp/pcw-t13-followup-indep.json、secret.log）；pack dry-run 191 files；T13 原 3 项负控+浏览器负控+OBS-11 负控保持；真实环境零触碰；main 仍 b83ffc5；未 push/未合并；真实 deploy/push/真实语雀写未执行。

## 9. 浏览器证据脱敏卫生 follow-up（最终）

- 修复 `scripts/smoke-ui.mjs` 证据目录卫生问题（sa 复核发现 dsh-raw.log 曾保留明文 DSH 认证 token）：DSh 原始输出在 finally 中原位脱敏覆盖 `dsh-raw.log` 并写 `host-raw.redacted.log`；随后递归扫描隔离证据目录所有文本文件（`.log/.json/.jsonl/.txt/.md/.yml/.yaml/.html/.redacted`，跳过 chrome-profile/screenshots 二进制/node_modules），检测 `token=`（非 `[REDACTED]`）/`dsh-auth-` 明文；发现泄漏即 `result.ok=false`、写入 `error`、`evidenceLeakScan` 统计并 exit1。
- 负控：临时改回保留 raw 明文 → smoke 红（exit1，`evidenceLeakScan files=28 leaks=1 files=dsh-raw.log`，`error=evidence leak: dsh-raw.log`），还原后绿色 smoke（exit0，`evidenceLeakScan files=28 leaks=0`，browser-result ok=true/19 steps/6 screenshots）；脱敏负控日志 `/tmp/pcw-t13-smoke/evidence/negative-control-raw-token.redacted.log`，桥负控 `/tmp/pcw-t13-smoke/evidence/negative-control-bridge.log`；证据目录全目录 grep 无明文 token/cookie；`/tmp/pcw-t13-smoke/dsh-raw.log` 已为脱敏覆盖内容。
- 最终验证（干净 HEAD）：npm test 176/176（unit124+contract15+integration33+security4；suite-guard false/false/unchanged；/tmp/pcw-t13-smoke-final-npmtest.log）；npm run test:e2e 2/2（suite-guard glob-1/glob-2 ok unchanged；/tmp/pcw-t13-smoke-final-e2e.log）；Node24 176/176；probe 全 true+distMatchesBuild（dist 405e4d66…/88996 B 不变）；independence/secret-scan 70/0；npm pack dry-run 191 files（最终 HEAD 重跑，bytes/证据 `/tmp/pcw-t13-pack.json`）；真实环境零触碰；main 仍 b83ffc5；未 push/未合并。

### 9.1 证据留存与最终验证

- `scripts/smoke-ui.mjs` 启动前读取既有 `evidence/` 下文件（脱敏后暂存），`rmSync(ROOT)` 后回写；清理结束后将最终 `host.log`/`browser-result.json` 复制到 `evidence/`，并对包含负控日志的整个隔离根再次递归扫描（`evidenceLeakScanFinal`）；命中明文则 `result.ok=false`/exit1。
- 最终证据留存（重跑 `npm run smoke:ui` 后仍在）：`/tmp/pcw-t13-smoke/host.log`、`/tmp/pcw-t13-smoke/browser-result.json`（ok=true/19 steps/6 screenshots/evidenceLeakScan files=33 leaks=0）、`/tmp/pcw-t13-smoke/screenshots/01..06.png`、`/tmp/pcw-t13-smoke/evidence/negative-control.log`（桥不可用假 opened 负控 + raw 明文 token 保留→evidenceLeakScan leaks=1 负控的真实红→绿记录；另保留拆分文件 `negative-control-bridge.log`、`negative-control-raw-token.redacted.log`）、`evidence/host.log`、`evidence/browser-result.json`；`dsh-raw.log` 已脱敏覆盖；全目录 grep 无明文 token/cookie。
- 最终验证（干净 HEAD）：npm test 176/176（unit124+contract15+integration33+security4；suite-guard false/false/unchanged；/tmp/pcw-t13-final-npmtest.log）；test:e2e 2/2（suite-guard glob-1/glob-2 ok unchanged；/tmp/pcw-t13-final-e2e.log）；Node24 176/176（/tmp/pcw-t13-final-node24.log）；probe 全 true+distMatchesBuild（dist 405e4d66…/88996 B；/tmp/pcw-t13-final-probe.log）；independence/secret-scan 70/0；npm pack dry-run 191 files（最终 HEAD 重跑 /tmp/pcw-t13-pack.json）；真实环境零触碰；main 仍 b83ffc5；未 push/未合并。
