# dsh-personal-content-workbench

个人内容选题与发布工作台（DSH 插件，Phase 1）。一个单 bundle（Host + Client）的工作台：选题池 → 文章版本/审校/预检 → 站点发布（临时预览、Gate A、Gate B、verify）→ 公众号本地导出/复制页 → 简书/通用手工导出与回填 → stale/修订闭环 → `content_*` Agent 工具。

## 安装

- 运行环境：Node.js >= 24（嵌入 DSH 的 Node 24 可用）、DSH >= 0.3.0-rc.2 < 0.4.0-0。
- 依赖（仅白名单运行时依赖）：`markdown-it`、`@resvg/resvg-js`、`sharp`；开发依赖 `esbuild`。
- 作为 DSH 插件安装：`npm pack` 生成 tarball 后在 DSH 中加载；bundle 入口见 `cordis.patch.yml`，Client 模块导出 `./dist/client.js`。安装前在仓库执行 `npm ci` 并确保 `dist/client.js` 已构建。

## 本地开发

```bash
npm ci
npm run build:client     # 生成 dist/client.js（源码变化后必须重建，构建为目录名无关确定性产物）
npm run probe:dsh        # 隔离宿主契约探针
```

模块入口：`src/host/index.js`（Host 插件），`src/client/index.jsx`（Client 面板插件，构建到 `dist/client.js`）。测试与开发数据一律放 `/tmp` 或 fake HOME，真实 `~/.dsh/personal-content-workbench` 不用于开发测试。

## 测试

```bash
npm test                    # 四层测试 + suite-guard（unit/contract/integration/security）
npm run test:unit
npm run test:contract
npm run test:integration
npm run test:security
npm run test:e2e            # T13 E2E 演练 + 备份恢复 E2E（经 scripts/run-tests.mjs suite-guard 保护真实目录；选题→修订→站点/公众号/手工闭环）
npm run smoke:ui            # T13 + UI v2 真实浏览器 smoke（隔离 DSH+Chrome CDP；证据 /tmp/pcw-t13-smoke 与 docs/ui-v2/ 98 张截图+报告）
npm run probe:meta          # 插件 locale/meta/detail/icon/files/engines 契约探针（Node createRequire 实际解析 locale/zh|en.json、icon、client、patch exports）
npm run probe:dsh-lossless  # AC-BUG-02：调用本机 DSH rc.3 app.asar 实际 lossless 校验器验证旧红/修复绿
npm run check:ui-evidence   # 校验 docs/ui-v2 98 张截图矩阵/manifest/报告/脱敏
npm run test:e2e            # 经 suite-guard 的 E2E 演练 + 备份恢复 E2E
npm run probe:dsh-lossless  # AC-BUG-02 实际 DSH rc.3 lossless 校验器探针
npm run check:independence  # 独立性扫描（不依赖其它 DSH 插件/微信 API/凭证入口/定时器）
npm run test:secret-scan    # 密钥扫描（0 命中）
npm run check:wechat-html -- test/fixtures/wechat/article-positive.html
npm run probe:dsh
```

所有测试使用 `mkdtemp(/tmp)` 数据目录、临时 git fixture 仓库、注入 fetch/exec；`scripts/run-tests.mjs` 的 suite-guard 在测试前后观察真实生产数据目录，若被创建/改动即失败。

## UI v2 展示层与插件元数据

- 目标宿主：DSH 0.3.0-rc.3（`engines.dsh: >=0.3.0-rc.3 <0.4.0-0`）；以当前 rc.3 验收，不做 rc.2 兼容/手写 style 注入。
- 展示层：`src/client/ui.css` 经 `scripts/build-client.mjs` 内联进单文件 `dist/client.js`，通过 DSH 原生 `window.__ModuleLoader__.load({ meta() { stylesheets ... } })` 注入；只消费真实 `--dsw-*` token（亮/暗自动切换），无全局 reset/无外部资源/无新增依赖；6 个视图与公众号复制页使用统一组件原语（`components/Button.jsx`、`IconButton.jsx`、`ui.jsx`），`style={{` 为 0、业务文件裸 `<button>` 为 0，raw HTML 仅限复制页既有唯一例外。
- 状态与危险操作：骨架屏 loading、空态引导、错误重试、stale 保留旧数据、Toast/行内成功反馈、busy 禁用防重复；Gate A/B 与取消发布/删除链接均有确认弹窗（焦点陷阱、Esc、焦点归还、取消不发请求）；skip link 为插件内首个可聚焦 `<a href="#pcw-main-content" data-pcw-skip-link>` 指向 `<main id="pcw-main-content" tabindex="-1">`；面板唯一 h1=内容工作台、视图 h2、分组 h3；主题验证走隔离 profile `ui-theme` 设置 preference=system + 系统配色 emulation 由 DSH ThemeRuntime 真实解析，不手动注入 class/token；主界面可见文本扫描禁裸内部枚举/工具名。
- 插件元数据：`locale/zh.json`、`locale/en.json` 含 `meta.title/description/detail`；用户向详情文档为 `detail/DETAIL.zh.md`、`detail/DETAIL.md`；`package.json` 导出 `./locale/*.json` 与 `./icon`、顶层 `icon`，并设置精确 `files` 白名单：`package.json`、`src/**`、`dist/client.js`、`locale/zh.json`、`locale/en.json`、`detail/DETAIL.zh.md`、`detail/DETAIL.md`、`icon.svg`、`cordis.patch.yml`、`README.md`、`LICENSE`、`scripts/snapshot-export.mjs`、`scripts/snapshot-restore.mjs`。包内**不含** `test/**`、开发/验收脚本（`build-client`/`probe-*`/`smoke-ui`/`run-tests`/`check-*`/`secret-scan`）、`docs/**`（含内部报告与 `docs/ui-v2/**`）、`node_modules`、日志/临时/密钥文件。
- 用户命令与开发命令边界：tarball 中用户可用命令为 `npm run snapshot:export` / `npm run snapshot:restore`；`build:client`、`probe:dsh`、`probe:meta`、`smoke:ui`、`test:*`、`check:*` 等开发/验收命令仅在源码仓库运行（对应脚本/测试不随包分发）。
- 真实浏览器证据：`npm run smoke:ui` 在隔离 DSH + headless Chrome CDP 中运行 T13 既有 19 步并生成 UI v2 证据：`docs/ui-v2/screenshots/` 98 张真实浏览器 PNG、`docs/ui-v2/manifest.json`（顶层 `{generatedAt,commit,baseline,fixture,items}`，items 按 file 排序 98 项，含 view/state/theme/viewport{width,height}/viewportName/assertions/bytes/width/height/sha256）、`docs/ui-v2/reports/{contrast,dom-aria,keyboard,overflow,pack-list,metadata-probe,dsh-lossless-probe}.json`、`docs/ui-v2/negative-controls.md`、`docs/ui-v2/negative-controls.json`、`docs/ui-v2/determinism-probe.json`、`docs/ui-v2/evidence.md`；可用 `npm run check:ui-evidence` 机器校验 98 张矩阵/尺寸/哈希/新 manifest schema/desensitization/R9 扫描/完整 keyboard/dialog/contrast；证据不进入 npm 包。
- 未执行的 L4 外部能力仍按 runbook 由 owner 逐次授权：真实 deploy/push、真实语雀测试 doc、真实公众号草稿/API（暂未提供）、真实外部 CDN/浏览器扩展等。P1-01..04 与 AC-RESP-03 全部未实现（P1 非阻塞，不保留半成品）：P1-01 选题池/流水线搜索与状态筛选未实现（已移除）；P1-02 发布执行页内文章选择器未实现；P1-03 快捷导入/新建/删除入口未实现；P1-04 面板内英文 UI 未实现；AC-RESP-03 768×900 中视口未实现；流水线窄屏状态筛选条属 P0 AC-RESP-01，不计入 P1-01。
- 证据 commit 口径：`manifest.json.commit`=codeCommit（生成证据时的实现/证据生成提交）；`docs/ui-v2/evidence.md`、`docs/ui-v2-report.md`、`docs/acceptance-matrix.md` 同时记录 codeCommit 与 finalHead（最终交付 HEAD；若为仅 docs/manifest/evidence 元数据提交则说明其相对 codeCommit 仅元数据/说明变更，代码树/dist/src/98 截图相同）。
- 插件元数据 OBS-UI2-03（PRD v0.4.4）：隔离 DSH 插件页/详情实际渲染来自 locale/detail 的 title/description/detail/icon；无 locale/metadata 缺失/损坏时的包名/README fallback（metadata-probe.json 持久化 rendered{zh,en}（hasZh/hasEn/hasPkg/hasReadme）与 verdict；实测 hasZh/hasEn/hasPkg=true、hasReadme=false）；DSH 宿主详情页标准包标识行 `dsh-personal-content-workbench`（hasPkg=true）不在插件可控范围，允许出现不判失败；若 hasPkg=false、标题/描述显示包名或 README 被渲染仍判失败。

## 配置

非密钥配置存 `channels.config_json` / 插件配置；密钥不入库/不入快照/不写日志/不导出。环境变量：

- `PCW_DATA_DIR`：数据目录（默认 `~/.dsh/personal-content-workbench/`；测试下生产目录被拒绝，除非显式 `PCW_ALLOW_PROD_DATA=1`）。
- `PCW_SMOKE_ROOT` / `PCW_SMOKE_EVIDENCE_DIR`：隔离真实浏览器 smoke 运行根（默认 `/tmp/pcw-t13-smoke`）与证据输出目录（默认 `docs/ui-v2`）；smoke 期间所有 DSH_HOME/profile/dataDir/blogRepoDir/Chrome user-data-dir 均在隔离根内，不触真实环境。
- `PCW_ALLOW_PROD_DATA=1`：仅显式允许测试/脚本使用生产目录（默认禁止）。
- 语雀凭证：仅通过 `POST /content-api/credentials {key:"yuque.token", value}` 或既有本机凭证来源写入 `secrets.json`（权限 0600，目录 0700）；不在 UI 渲染密钥输入，不随快照导出。真实 token 只读核对方法：使用既有凭证读取本地请求，不打印/不写日志。
- 站点渠道主要配置：`blogRepoDir`（必填，站点仓库；预览用临时 local clone，真实配置仓库只在 Gate A 写入）、`siteBaseUrl`、`pagesRepoUrl`（只读 `git ls-remote` 解析 deploy SHA）、`nodePath`/`npmPath`/`deployCommand`、`previewTimeoutMs`/`deployTimeoutMs`；所有路径解析在 `blogRepoDir` 内。默认不执行真实 deploy。
- 公众号渠道：仅本地基线（1 主题 + 1 封面模板；无微信 API/token/草稿推送/凭证入口）；`capabilities.canDraft=false`、`secretKeys=[]`。
- 手工渠道：`jianshu`/`generic`（adapter `manual-export`），导出包无外部平台登录/Cookie/API。

## 数据目录

```
<dataDir>/
├─ workbench.db        # SQLite（WAL）
├─ snapshots/          # pcw-snapshot/v1 JSON，保留最近 10 份
├─ exports/            # 公众号 / 手工渠道导出包
├─ artifacts/          # 站点预览摘要等
├─ cache/              # 图片缓存（<sha256>.<ext>）
├─ logs/               # job 日志（脱敏）
├─ tmp/                # 站点预览临时 clone（结束清理）
├─ secrets.json        # 本地凭证（0600，仅 file 后端；不入快照）
└─ backups/            # 备份导出（如使用）
```

## 备份与恢复

```bash
npm run snapshot:export -- --data-dir <dir> --out <file> [--allow-prod]
npm run snapshot:restore -- --data-dir <dir> --in <file> --yes [--allow-prod]
```

- 快照格式 `pcw-snapshot/v1`：格式/校验和、schema 版本、revision、核心业务表（ideas/articles/versions/publications/tasks/comments/events/artifacts/entity_links/settings 等）；`jobs` 不入快照；`confirm_tokens` 导出但恢复时全部丢弃；密钥（`secrets.json`）/job 日志正文/缓存/产物文件不打包。
- 恢复前自动写 `pre-restore` 快照；恢复单事务清表导入、`revision+1`、清空 jobs（中断任务处理）与 confirm_tokens、写 `snapshot.restored` 事件；不触外部写、不重放作业。保留最近 10 份快照。
- CLI 对生产默认目录拒绝写入，需显式 `--allow-prod` 且恢复需 `--yes`；HTTP `POST /content-api/backup/export` 与 `POST /backup/restore {snapshotId, confirm:true}`。

## 安全边界

- 信任栅栏：Host 路由校验来源/`X-PCW`/CSRF 与本地 Host；无 Cookie/鉴权绕过；测试含 401/403/404 负例。
- 语雀仅只读 GET；不写语雀/微信/站点外部接口；站点 deploy 仅经 Gate B 确认后执行配置命令（验收用注入 fake exec，不执行真实 deploy/push）。
- 站点预览在临时 `git clone --local` 副本执行（真实配置仓库零变更，副本清理）；预览记录真实仓库 HEAD/dirty/status，repo 漂移时 request/challenge/confirm 均 `409 preview_required`；Gate A 配置仓库执行 `sync_yuque --doc <id> --strict --review --write --force --build`；`yuque_sync:false`/`blog:false/status:draft` 预检阻断；子进程最小 env（sync `PATH/HOME/+YUQUE_TOKEN`，git/npm/deploy 仅 `PATH/HOME` 不带 token），失败/超时不自动重试，deploy 超时 `outcomeUnknown`。
- 公众号/手工导出：图片四来源解析、sharp 压缩 ≤1MB、`<sha256>.<ext>` 缓存、路径 jail（仅允许 blogRepoDir/blogRepoDir/public/image_store；realpath 防 symlink 逃逸）；远程 fetch `redirect:'manual'` 拒绝 3xx/redirected、Content-Length+流式 20MB 上限；导出不含 docx/密钥；复制页默认原题，短标题仅显式保存后切换；53 字标题基线导出成功仅告警。
- Job 日志捕获 stdout/stderr 并经 `redactText` 脱敏；审校 findings 递归脱敏；job result/artifact/events/DB/错误不落明文 token；日志尾读有 offset/大小上限。
- 18 个 `content_*` 工具与 HTTP/UI 共用领域/路由 helper（含 `preparePreflightOptionsForChannel`、`previewMatchesCurrentRepo`）；无 confirm/deploy/mark-published/凭证写/恢复/删除工具；`content_request_publish` 不签发/不返回 token。
- 无微信 API/凭证入口/草稿推送、无定时器/巡检、无运维任务看板（tasks 仅 revise|content）、无内嵌 AI 生成（AI 辅助仅准备提示词并可降级复制；宿主会话接口不可用时不声称打开）、无 docx、无 `.docx`/外部写脚本。

## 已知限制与后置项

- 微信公众号：Phase 1 仅本地导出/复制页/人工回填（`manual_done`）；草稿箱/素材上传/群发/API/凭证入口/mock API 为 M5 后置，`canDraft=false`。
- 真实 deploy/push 不自动执行：验收使用注入 fake deploy runner（L3）；真实 `npm run deploy` 与 push 公开仓库需 owner 在 L4 窗口逐次确认。
- 真实语雀外部演练（创建/修改/清理专用测试 doc `blog:false/status:draft`）需 owner 授权与单独窗口确认，本仓库测试不触真实语雀写接口，仅只读 fixture/mock。
- 真实浏览器 UI 覆盖：`npm run smoke:ui` 在隔离 DSH+Chrome CDP 中覆盖 6 视图、文章详情修订提示/任务看板/外部链接确认/AI 辅助提示词与降级、手工导出+回填、WechatCopyPage 复制/预览、Gate A/B 真实确认弹窗与取消/Esc/焦点、亮/暗主题、360/480/1440 视口、loading/empty/error/stale/toast、插件页 zh/en 元数据与详情；UI v2 证据落 `docs/ui-v2/`（98 张真实引擎截图 + manifest + reports + evidence.md）。真实剪贴板持久化/非 headless 浏览器扩展/真实宿主 DSH 会话打开仍需实际环境验证。
- T9 无真实浏览器复制页端到端；封面字体默认系统候选（可用 `wechat.fontPath/fontPaths` 覆盖），缺失时报错。
- 不做自动云备份/自动定时快照/运维看板/多主题/多封面模板/内嵌 AI 生成。

## 真实 L4 演练 runbook（需 owner 逐次确认）

> 以下步骤涉及真实外部写，**不在自动测试/本任务中执行**；每次执行前必须由 owner 明确确认对象、窗口与回滚方式。

### 真实语雀测试 doc 修订演练（K/L）
1. owner 授权后，在语雀新建/指定**专用测试 doc**（必须 `blog:false`、`status:draft` 或 internal，避免进入真实站点）；记录 doc id。
2. 配置真实 `yuque.token`（通过 Host credentials 入口，不写入仓库/命令历史/日志）；确认 `PCW_DATA_DIR` 指向隔离数据目录（或生产目录需 owner 同意）。
3. 在工作台创建/关联文章 → 只读 `content_refresh_yuque` 或 `/articles/:id/yuque/refresh` 拉取版本 → 预检应显示 `site.meta.draft` 阻断，验证不会进入站点发布。
4. 修改测试 doc 正文 → 再次 refresh → 验证新版本/旧版本、stale 与 revise 任务（含受影响渠道）。
5. 清理测试 doc/恢复内容；核对真实 `~/.dsh`/profile/凭证仅发生授权的配置变更；记录证据到验收矩阵。

### 真实 deploy 演练（L4）
1. 确认 owner 已授权当次真实 deploy 与目标仓库/分支；确认 Gate A 已完成并审阅 `gateAResult`（commit/changedFiles/artifactPaths/review）。
2. 使用已配置的 `blogRepoDir`（真实站点仓库）与 `pagesRepoUrl`；在隔离数据目录/副本上先验证 `npm test`、`npm run test:e2e`、`npm run probe:dsh` 全绿；确认真实 `vitepress-blog` 无未提交变更或已由 owner 确认。
3. Gate A：`POST /publications/request`（要求当前版本成功 `site.preview_build` 且真实仓库 HEAD/dirty 与预览一致）→ `gate-a-challenge` → owner/操作者核对摘要后 `POST /confirm {gate:"A", token}` → `site.sync_build` 在真实 `blogRepoDir` 执行 `sync_yuque --doc <id> --strict --review --write --force --build`；关注 job 日志与 `gateAResult`。
4. Gate B：`gate-b-challenge` 核对 `buildEvidenceHash`/摘要 → `confirm {gate:"B", token}` → 执行配置的 `deployCommand`（默认 `npm run deploy`）；仅成功完成后再调用 `POST /publications/:id/verify` 做只读 URL 校验。
5. 如失败/超时不要自动重试；保留 job 日志与 `error`/`outcomeUnknown` 状态，由 owner 决定后续；记录 `target_url`/`deploySha`（`git ls-remote` 只读）与 verify 结果作为证据。

