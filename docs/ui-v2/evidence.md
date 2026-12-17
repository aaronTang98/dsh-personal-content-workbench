# UI v2 实现与证据记录

> 生成方式：隔离 DSH 0.3.0-rc.3 + headless Chrome CDP（真实浏览器渲染，非 mock）；由 `PCW_SMOKE_ROOT=... npm run smoke:ui` 生成/更新。

- 分支/基线：`ui/v2`；**codeCommit=`fde1ec5d51708430081d6b6b3de747c0bc383d1d`**（`manifest.commit` 同值；证据生成时的实现/证据生成提交；live bug 基线 `a62a57f`）；**evidenceCommit=`811c25c9e2afa6ca1e8465b39ce2e4594542774b`**（证据元数据提交；相对 codeCommit 实际 diff=`docs/ui-v2/**`：9 张 PNG（confirm-gate-a-wide-dark/light、confirm-gate-b-narrow360-dark、confirm-gate-b-wide-dark/light、meta-detail-zh-wide-dark/light、toast-success-wide-dark/light）+ `docs/ui-v2/{evidence.md,manifest.json,determinism-probe.json,negative-controls.md,negative-controls.json}` + `reports/{metadata-probe,pack-list}.json`；代码树/src/dist/package/README/detail/locale 与 codeCommit 相同；98 截图/manifest 以 evidenceCommit 为准）；**finalHead = ui/v2 HEAD**（docs-only 口径提交，仅改 `docs/ui-v2-report.md`、`docs/acceptance-matrix.md`、`docs/ui-v2/evidence.md`；实际 SHA 由交付消息给出，QA 以 `git rev-parse ui/v2` 核对；相对 evidenceCommit 代码树/src/dist/package/98 截图相同、pack 字节不变；自引用不可写入自身 SHA 已明确说明）
- 生成命令：`PCW_SMOKE_ROOT=/tmp/pcw-t13-smoke PCW_SMOKE_EVIDENCE_DIR=docs/ui-v2 npm run smoke:ui`
- Fixture：固定时钟 seed（`2026-12-18T00:00:00Z`）+ 证据采集前冻结隔离 DB created/updated 时间戳与快照 created_at；标注 `outcome_unknown=1` 的长内容发布记录用于覆盖「结果不明」运行时状态；插件页详情宿主的本地代码来源路径在截图前脱敏为 `<workbench>`/`<workbench-path>`（避免真实路径/克隆路径导致截图差异与泄漏）；3 篇 T13 文章（修订/发布 Gate A/Gate B）+ 1 篇长内容文章（长标题/长 URL/长 hash/长错误/长评论）+ 评论/外部链接/任务/发布记录；状态注入仅通过 CDP Fetch 拦截 `/content-api/*`（不新增接口）；JobLog 折叠展示（不进入核心截图可见文本）。复跑确定性实测见 `determinism-probe.json`（以最终 HEAD 两轮实际比对记录为准）：允许动态差异集合为 Gate A/B 弹窗摘要有效期（宿主实时 TTL 6 张）与 toast-success 过渡帧（2 张）；宿主插件详情页代码来源路径已脱敏，避免克隆路径造成差异；QA 复验按该允许集合：集合内允许 sha 差异但须尺寸/bytes/有效 PNG/状态/DOM 断言一致，集合外差异或额外随机值进入可见文本即退回；不宣称完全字节确定。
- 截图质量：核心 7 视图（含 wechat-copy）截图前统一滚动到视图顶部/关闭残留 Toast，保留 DSH 侧栏与面板 header/nav；`view-wechat-copy-wide-light` 可见 header/nav + 复制页预览；长内容状态按长标题/长 URL/长错误布局截图；备份列表用「快照 N」+ title 原始 id，避免原始枚举/时间戳进入可见文本。
- 主题/对比度：隔离 profile `cordis.patch.yml` 配置 `ui-theme` preference=system；CDP `Emulation.setEmulatedMedia` 模拟系统 prefers-color-scheme（light/dark）由 DSH ThemeRuntime 真实解析并应用 `body[data-ds-dark-theme]` 与 token（无 body class/colorScheme 手动注入）；contrast 采样前断言 body attr 与主题一致、采样过程中不 reload 重置；`reports/contrast.json` 记录 themeEvidence（dark/pref/切换方式）、darkLightDifferingCount=16/16、primaryButtonDark 真值（暗色 fg/layers/ratio≥4.5）、16 项×亮暗全过；主按钮改 `--dsw-alias-label-primary-foreground`（旧 `--dsw-alias-label-on-color` 负控红）。CSS 仅消费真实 `--dsw-*` token。
- 语言：插件页 zh/en 通过隔离 Chrome 的 navigator 语言（en-US/en）在新页面加载时切换（隔离 profile 无持久 locale 偏好），分别截图插件页与详情页。
- 视口：wide=1440×1000、narrow360=360×800、narrow480=480×900；图标 24/32/48px 从真实插件页图标等比裁剪（manifest 记录实际尺寸/sha256）。
- 截图矩阵：98 张（核心视图 42 + 状态/交互 42 + 元数据/图标 14）；逐文件映射见 `manifest.json`（顶层 {generatedAt,commit,baseline,fixture,items}，items 按 file 排序 98 项，含 view/state/theme/viewport{width,height}/viewportName/assertions/bytes/width/height/sha256 + fixture/smokeStep），机器可读证据见 `reports/`。
- R7/AC-BUG-02：`npm run probe:dsh-lossless`（exit 0）通过 Electron Node 加载本机 DSH 0.3.0-rc.3 app.asar 的 `@deepseek-ai/dsh-util-values` `snapshotJsonValue/isJsonValue` 与 `@deepseek-ai/dsh-tools` `validateJsonSchemaValue`（记录版本/模块绝对路径/命令/exitCode 0）：旧 baseline `note: undefined` snapshotDefined=false/isJsonValue=false/validateViolations=["output" must be a lossless JSON object]；修复后真实 `content_list_channels` 输出 snapshot 有值/isJsonValue=true/violations=[]；输出见 `reports/dsh-lossless-probe.json`；自写 `test/helpers/dsh-lossless.mjs` 仅作 18 工具全扫/回归补充，不冒充 DSH 校验器。
- R3：src/client 字面 style 双花括号计数 0、无任何动态 style 属性调用点（动态白名单使用集合为空，报告即空表；未引入 cssVars helper 调用，sa 已接受 style=0 严于 PRD ≤5），静态测试断言 + 注入视觉 style 负控红。
- R9 可见文案：共享扫描器 `scripts/r9-visible-scan.mjs`（deny 裸枚举/snake/工具名 + URL/技术区 allowlist）被 evidence DOM 扫描与 `test/unit/r9-visible-scan.test.mjs` 共用；运行时扫描 6 视图 + 微信复制页 + 手工渠道发布页 + loading/空态×7/错误×2/stale/Toast×2/长内容×2（含 outcomeUnknown 结果不明）+ Gate A/B/取消发布/删除链接弹窗；ChannelSettings/ChannelsSettings 来源与配置字段、页头调试信息均在 channels/视图扫描内（来源中文/配置字段中文映射另有 helper 单测）；共享扫描器单测负控注入 manual_done/wechat.prepare/site-vitepress/outcome_unknown/stale 必红，`dom-aria.json.r9VisibleTextScan.hits=[]`，排除 URL/属性/pre/code/textarea/AI prompt/复制页用户 HTML，扫描与负控（注入 `manual_done`/`wechat.prepare`/`site-vitepress`/`outcome_unknown`/`stale` 必红，合法例外不误杀）。已修残留：outcome_unknown→结果不明；PublishRun manual_done 标题/副标题→手工完成；ChannelSettings source/configKeys→中文/字段名；IDEA_STATUS 补 writing 删 drafting（未知→未知状态）；ChannelsSettings CLI/接口→用户命令；页头数据版本/未变更计数→title 属性；Dashboard 重复需修订徽标→单徽标/源已更新；job.type/job.status/JobLog/ConfirmDialog/版本/来源/备份等中文化原始值保留 data/title/value；JobLog 折叠。detail A1–A10 + B 建议已按 product-lead 审阅改完（删 P1-01 搜索承诺、平台发布归属、--allow-prod、not_applicable/已过期/结果不明、暂未提供、当前版本中文等），detail 静态禁词扫描通过并交 product-lead 复核。
- 组件映射（如实）：Button/IconButton → components/Button.jsx、IconButton.jsx（全部视图/弹窗/Toast 关闭，业务 0 裸 button）；Card/Badge/Toast/InlineNotice/Skeleton/EmptyState/ErrorBanner/CodeBlock/LogViewer/DescriptionList/Table/Field/TextInput/Select/Textarea/ConfirmDialog/ActionDialog 均在 ui.jsx 或 components 中实现并被页面/组件直接 import 使用（Table→Ideas；DescriptionList→ArticleDetail/PublishRun/ChannelsSettings；CodeBlock/LogViewer→PublishRun/JobLog；ConfirmDialog/ActionDialog→Gate A/B、取消发布、删除链接；Field/TextInput/Select→外部链接表单、发布渠道/回填表单、AI 只读提示词）；Section/Tag/FormField/Input/ErrorState 为 ui.jsx 兼容别名导出（页面实际使用底层 Card/Badge/Field/TextInput/ErrorBanner 等），未直接 import；静态契约 + smoke 截图覆盖。
- 自动化命令（本地已验证，退出码均 0）：`npm test` 186/186（unit 128 + contract 20 + integration 34 + security 4；suite-guard unchanged）、嵌入 Node 24 全量 186/186、`npm run test:e2e` 2/2、`npm run build:client`×2 sha256 `8e38f0da4d1b521fc01934c3c63e284e7a615dd605550ea4171ac38200380c8e` 一致、`npm run probe:dsh` 全 true、`npm run probe:meta` ok（Node `createRequire.resolve` 实际解析 `./locale/zh.json`、`./locale/en.json`、`./icon`、`./client`、`./cordis.patch.yml`，exportsResolveOk=true；pack 测试解包同样解析）、`npm run probe:dsh-lossless` ok、`npm run check:independence` / `npm run test:secret-scan` 75/0、`npm pack --dry-run --json` 86 files / 222926 B、`npm run smoke:ui` 绿 + `npm run check:ui-evidence` ok。
- 隔离与真实环境零触碰：smoke 使用 `PCW_SMOKE_ROOT` 下 fake HOME/DSH_HOME/profile t13probe（link 本 worktree，cordis.patch.yml 含 ui-theme preference=system）、临时 dataDir/blogRepoDir、Chrome user-data-dir；运行前后校验真实 `~/.dsh/personal-content-workbench`、真实 profile 元数据与真实 `vitepress-blog` 保持不变（真实环境预存内容不被创建/修改/删除）；未 push、未 deploy、未执行真实语雀写。
- 负控（入库 `docs/ui-v2/negative-controls.md`，命令/红→绿退出码摘要；原始日志 `/tmp/pcw-ui-v2-negative-controls.log` 与 T13 `/tmp/pcw-t13-smoke/evidence/negative-control*`）：live bug 旧 note:undefined 红→绿；注入视觉 style/裸 button/无效 token 静态红→绿；aria-modal 首处 true→false 按组件精确断言红→绿（BUG-19）；retry 钩子缺失红→绿；locale export/detail icon/files test 违反 pack 红→绿；缺 OBS-13 cookie/api_key 脱敏单测红→绿；缺 skip-link 静态红→绿；detail 禁词注入红→绿；R9 扫描 deny 模式禁用单测红→绿；证据缺图/仅 light 校验红→原证据绿；T13 原有负控保留。
- OBS-20261217-13（P3）：smoke 证据脱敏/扫描覆盖 `token=`/`dsh-auth-`/`cookie=`/`secret=`/`api_key=`/`access_token=`/`Bearer`/`Authorization`，`test/unit/smoke-redact.test.mjs` 正负例 + 负控（见负控日志/入库文档）。
- OBS-UI2-03（PRD v0.4.4/AC-META-03）：隔离 DSH 插件页/详情 zh/en 实际渲染来自插件 `locale/zh.json`、`locale/en.json` 与 `detail/DETAIL*.md` 的 meta.title/description/detail/icon；无 locale/metadata 缺失或损坏时的包名/源码 README fallback（`metadata-probe.json` 记录 hasZh/hasEn/hasPkg 与无 README fallback；`meta.*` 实测 hasPkg=true、hasReadme=false、无 metadata 诊断/错误）；DSH 插件详情页宿主外壳标准包名标识行 `dsh-personal-content-workbench`（hasPkg=true）不在插件可控范围，允许出现、不据此判失败；若 hasPkg=false、标题/描述显示包名或 README 被渲染仍判失败；真实隔离 DSH 截图 `meta-*` 齐全。
- 结构报告：`reports/keyboard.json` 15 条真实 CDP 键盘 trace（skip link 聚焦/Enter→main；focus-visible outline；6 导航 Tab/Enter；文章打开发布主按钮 Enter；表单输入 Tab/Enter 添加链接；复制页复制富文本 Enter；Gate A/B/取消发布/删除链接弹窗初始焦点、Tab 陷阱、Esc、焦点归还；取消/删除 0 请求）；`reports/dom-aria.json` 6 视图+复制页 h1/h2/landmark/aria-current/label/th scope/按钮 type/唯一 h1/first-focusable-skip-link + 4 类弹窗 role=dialog/aria-modal/labelledby/describedby/初始焦点 + live region（role=status/alert、aria-busy loading、aria-pressed、aria-current）+ R9 扫描；`reports/overflow.json` 全 0 溢出。
- P1-01..04 与 AC-RESP-03 全部未实现（P1 非阻塞，不保留半成品，验收矩阵/README/报告统一口径）：P1-01 选题池/流水线搜索与状态筛选未实现（已移除搜索/筛选代码与文案）；P1-02 发布执行页内文章选择器未实现；P1-03 快捷导入/新建/删除入口未实现；P1-04 面板内英文 UI 未实现；AC-RESP-03 768×900 中视口未实现。流水线窄屏状态筛选条属 P0 响应式 AC-RESP-01，不计入 P1-01。
- 可能偏差/已知限制：真实 deploy/push、真实语雀测试 doc、真实 L4 外部步骤未执行（需 owner 逐次授权）；插件页/详情截图基于隔离 DSH 实例；contrast 报告采样代表性元素并对禁用态按 WCAG 豁免；8 张动态截图差异原因见 determinism-probe.json；真实 prod 目录在任务前已由外部预存（13:06），本任务前后未改。

## 最终补充说明

- determinism：两轮连续 smoke 实测 98 张中 90 张字节一致，8 张允许动态清单（confirm-gate-a/b 6 张宿主 TTL + toast-success 2 张过渡帧）见 `determinism-probe.json`；3784188 时 QA 额外观察到 meta-detail-zh-wide-dark/light 差异，原因是宿主插件详情页展示本地源码链接路径随克隆路径变化，现已在截图前脱敏为 `<workbench>`/`<workbench-path>`，两轮复跑 meta-detail-zh/en 已字节一致、允许清单仍为 8 张；不宣称完全字节确定，QA 按 90 字节一致/8 张按文件名+尺寸+有效 PNG+bytes+DOM 断言核对，清单外差异退回。
- R9 运行时扫描覆盖：7 视图（含 wechat-copy）+17 状态（loading×2、empty×7、error×2、stale、toast×2、long-content×2 含 outcome_unknown=1 的「结果不明」发布记录、publish-manual-channel（简书））+4 弹窗；`dom-aria.json.r9VisibleTextScan.scannedStates` 列出实际清单，hits=[]；generic 渠道卡片与 jianshu 同走 `PublishRun` manual-export 分支（同一 `publish-manual-channel` 扫描覆盖；`ChannelSettings` 配置字段/凭证来源中文映射另有 helper 单测）；负控注入 manual_done/wechat.prepare/site-vitepress/outcome_unknown/stale 必红。
- metadata-probe.json：`rendered.zh/en {hasZh,hasEn,hasPkg:true,hasReadme:false,sourcePathMasked:true}` + `verdict{accepted:true,rule,...}`；evidence 机器摘要输出真实元数据对象（非 `"object"`）。
- 实际 pack：`npm pack --dry-run --json` = 86 files / 222,926 B / unpacked 891,607 B（命令环境：Node v26，npm pack --dry-run --json --cache /tmp/pcw-ui2-npm-cache；DETAIL.md 修复后重新实测，与 pack-list.json/报告一致）。

## 机器校验摘要

```json
{
  "codeCommit": "fde1ec5d51708430081d6b6b3de747c0bc383d1d",
  "finalHead": "ui/v2 HEAD (evidence-metadata commit; actual SHA in delivery message; QA uses git rev-parse ui/v2; diff vs codeCommit: docs/ui-v2/**, docs/ui-v2-report.md, docs/acceptance-matrix.md; src/dist/package.json/files/README/detail/locale identical to codeCommit; pack bytes unchanged)",
  "metadataRendered": {
    "zh": {
      "hasZh": true,
      "hasEn": false,
      "hasPkg": true,
      "hasReadme": false,
      "sourcePathMasked": true
    },
    "en": {
      "hasZh": false,
      "hasEn": true,
      "hasPkg": true,
      "hasReadme": false,
      "sourcePathMasked": true
    }
  },
  "metadataVerdict": {
    "titleFromLocale": true,
    "descriptionFromLocale": true,
    "detailFromLocale": true,
    "iconFromLocale": true,
    "hasPkgHostStandardLineAccepted": true,
    "hasReadmeFallback": false,
    "localeDetailRendered": true,
    "accepted": true,
    "rule": "DSH host standard package identifier line (hasPkg=true) is allowed (OBS-UI2-03/PRD v0.4.4); fail if hasPkg=false, title/description shows package name, or README is rendered"
  },
  "screenshots": 98,
  "pack": 86,
  "packBytes": 222926,
  "checks": {
    "loadingDashboard": true,
    "loadingArticle": true,
    "errorRetryRecovered": true,
    "staleKeepsDataAndFocus": true,
    "gateA": "object",
    "gateB_wide": "object",
    "gateB_narrow360": "object",
    "cancelPublication": "object",
    "deleteLink": "object",
    "longContentNoOverflow": true,
    "meta_zh": {
      "hasZh": true,
      "hasEn": false,
      "hasPkg": true,
      "hasReadme": false,
      "sourcePathMasked": true
    },
    "meta_en": {
      "hasZh": false,
      "hasEn": true,
      "hasPkg": true,
      "hasReadme": false,
      "sourcePathMasked": true
    },
    "overflow": true,
    "contrast": true,
    "keyboard": true,
    "domAria": true,
    "pack": true,
    "metadataProbe": true,
    "dshLosslessProbe": true,
    "screenshotMatrix": true,
    "manifestDimensions": true
  }
}
```
