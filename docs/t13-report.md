# T13 交付报告：E2E 演练支持、备份/恢复复查、安全扫描、打包与文档、AC 证据矩阵（M7，Phase 1 最后任务）

> 分支 `m1/t1-foundation`，基于 T12 最终 `b83ffc5` 新增 T13 commit；main 仍 `b83ffc5`；未 push/未合并；未执行真实 deploy/push/真实语雀写；真实 `vitepress-blog` 与 `~/.dsh` 零触碰；测试全部 `/tmp` fake home + 临时仓库副本 + suite-guard；T13 之后进入 Phase 1 最终验收（qa 准出 + owner 确认）。

## 1. E2E 演练支持（可复跑）
- `test/integration/t13-e2e.test.mjs`（`npm run test:e2e`）：临时 dataDir + 临时 git blogRepoDir fixture + 注入 fetch/exec + mock yuqueSource（可修改正文）；覆盖完整链路：
  选题导入（`/ideas/import` topic-pool）→ 创建文章关联 `yuqueDocId`/idea → `refresh` 版本/hash → 状态 idea→outline→drafting → `/preflight` advance（公众号 export/manual true）→ 站点临时 clone 预览（真实配置仓库 `git status` 空/HEAD 不变）→ `/publications/request` → Gate A confirm + `site.sync_build` → Gate B challenge/confirm + fake deploy → `published` + `deploySha` → `/verify`（注入 fetch 200）→ 公众号 prepare/封面/导出/copyPage（`phoneWidth=375`）→ 手工 `jianshu` 导出包 + `mark-published` manual_done → 修改 mock 正文 refresh 新版本 → 旧 site published/jianshu manual_done 均 stale + 文章 needs_revision + revise 任务含 `fromVersionId=旧版本`/`relatedVersionId=新版本`/`channelIds` 含 jianshu+site-vitepress → Orca 53 字标题只读 fixture（`test/fixtures/e2e/orca-article.md`）预检 `export/manual=true`、`draft_push=false` 仅标题告警；真实仓库仅 Gate A 在临时 fixture 写入，真实环境未触；无 cdn 外网 fetch。
- `test/fixtures/e2e/orca-article.md`：只读 Orca 文章样例（53 字标题 + 本地图），用于 E2E 与公众号 53 字基线。
- `package.json` 新增 `"test:e2e": "node --test test/integration/t13-e2e.test.mjs"`。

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
- `npm pack --dry-run --json --cache /tmp/pcw-t13-npm-cache`（默认 npm cache 因本机权限不可写，改用 /tmp cache）：exit 0，189 files，包含 dist/client.js、icon.svg、cordis.patch.yml、README.md、docs/acceptance-matrix.md、docs/t1..t13、LICENSE、src/host/index.js、package.json；证据 `/tmp/pcw-t13-pack.json`。

## 5. 测试/负控/全量
- 新增 T13 测试 3 条（integration 2：E2E 演练、备份恢复 E2E；contract 1：打包/文档契约）。
- 负控 `/tmp/pcw-t13-negative-controls.log` 3 项均红后还原绿（T13 3/3）：① 去掉 `serializeSnapshot` `assertNoSecrets` 守卫 → 备份测试红（导出不再 fail-closed secret_leak）；② E2E 去掉 site deploy 执行步骤 → E2E 红（fake deploy 断言失败）；③ package.json 去掉 `./client` export → 打包契约红；还原后 3/3 绿。
- 全量（干净新 HEAD）：`npm test` **176/176**（unit124+contract15+integration33+security4；suite-guard false/false/unchanged；`/tmp/pcw-t13-npmtest.log`）；嵌入 Node24 **176/176**（`/tmp/pcw-t13-node24.log`）；`npm run probe:dsh` 全 true+distMatchesBuild（dist 不变 `f28ae653…`/88214 B；`/tmp/pcw-t13-probe.log`）；independence/secret-scan 70/0（`/tmp/pcw-t13-indep.json`、`/tmp/pcw-t13-secret.log`）；T5/T7/T9/T10/T11/T12 回归保持；边界：真实 `~/.dsh/personal-content-workbench` 不存在、真实 `vitepress-blog` clean/HEAD 未变、main 仍 `b83ffc5`、未 push、未执行真实 deploy/push/真实语雀写；worktree 干净。

## 6. 真实 L4 演练与后置
- 真实 L4 演练步骤（真实语雀专用测试 doc 创建/修改/清理、真实 Gate A 实跑 + 真实 deploy/push）已写入 README runbook，**本任务未实际执行**，均由 owner 在验收阶段逐次确认；Phase 1 验收止于本地 build/临时 fixture + owner 确认窗口。
- 保留观察：无真实浏览器 UI click/表单 E2E（静态契约+纯函数单测+构建检查+HTTP/CLI 探针覆盖；建议 QA Chrome smoke 或后续里程碑补）；Phase 1 最终验收由 qa 准出意见 + owner 确认。
