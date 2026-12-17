# UI v2 重构与 live bug 修复交付报告（dev）

> 分支：`ui/v2`；基线：main `a62a57f`（T13）；live bug 提交：`5e78ce9`（修复）+ `4e1c3f4`（清理误重复测试）；UI v2 收口提交 `ab5f1ad`（证据元数据刷新提交见最终 HEAD）（worktree `dsh-personal-content-workbench-ui2`）。未 push、未合并 main、未真实 deploy、未执行真实语雀/微信写。
> 证据：`docs/ui-v2/`（98 张真实 Chrome 截图 + `manifest.json` + `reports/` 6 份 + `evidence.md`）；负控日志 `/tmp/pcw-ui-v2-negative-controls.log` 与 `/tmp/pcw-t13-smoke/evidence/negative-control*`；各命令日志 `/tmp/pcw-ui2-v-*.log`、`/tmp/pcw-ui2-pack.json`。

## 1. 交付范围与测试结果

- **Live bug（P0 AC-BUG-01/02）**：`src/host/tools.js` 的 `content_list_channels` 非微信渠道不再写 `note`（省略 key），微信渠道保留「仅导出（草稿推送后置）」；未改 schema/路由/DB/其它 host 逻辑。`test/integration/t5-tools.test.mjs` 增加 `assertDshLossless` + JSON 往返断言，并包装该测试中调用的全部 18 工具输出做 lossless 扫描；`test/helpers/dsh-lossless.mjs` + `test/unit/dsh-lossless.test.mjs` 校验器拒绝 own undefined/NaN/∞/function/symbol/bigint/cycle/稀疏数组/非普通对象；旧代码 `note: undefined` 负控红（`/tmp/pcw-ui2-livebug-negative-control.log`）。
- **Client v2**：`src/client/ui.css`（DSH `meta().stylesheets` 注入）+ `ui.jsx` 组件层 + `ui-helpers.js` + `components/Button.jsx`/`IconButton.jsx`；6 视图 + 公众号复制页重排；`style={{` = 0、业务文件 `<button>` = 0（仅 Button/IconButton 原语允许）、raw HTML 仅 `WechatCopyPage` 既有例外；状态/空态/错误重试/stale/Toast/busy/确认弹窗（Gate A/B、取消发布、删除链接）/键盘焦点/skip link/窄宽响应式；亮/暗只消费真实 `--dsw-*` token。
- **插件元数据/文档/打包**：`locale/zh.json`、`locale/en.json`、`detail/DETAIL.zh.md`、`detail/DETAIL.md`（用户向八节，无内部包名/路由/测试命令/内部编号）；`package.json` 增 `./locale/*.json` 导出、顶层 `icon`、`engines.dsh: >=0.3.0-rc.3 <0.4.0-0`、精确 `files` 白名单（86 files / 220,976 B / unpacked 885,884 B；不含 test/docs/开发脚本/secrets/tmp/logs/db）；`probe:meta` 与 `check:ui-evidence` 脚本。
- **最终验证（退出码均 0）**：
  - `npm test` **184/184**（unit 126 + contract 20 + integration 34 + security 4；suite-guard `{ok:true,existsBefore:true,existsAfter:true,unchanged:true}`；`/tmp/pcw-ui2-v-npmtest.log`）
  - 嵌入 Node 24 全量 **184/184**（`/tmp/pcw-ui2-v-node24.log`）
  - `npm run test:e2e` **2/2**（suite-guard glob-1/glob-2 均 exit 0/ok/unchanged；`/tmp/pcw-ui2-v-e2e.log`）
  - `npm run build:client` ×2 sha256 **`da040df7ec156e820289c98d39608c3337c488326b11c240c042c20b699ff9d6`** 一致；`dist/client.js` 单文件由源码构建
  - `npm run probe:dsh` 全 true（buildRepeatable/distMatchesBuild/dirNameIndependent/dynamicIdGuard/metaCss/localeExport/localeMeta/iconField/filesWhitelist；`/tmp/pcw-ui2-v-probe.log`）
  - `npm run probe:meta` `ok:true`；`reports/metadata-probe.json`
  - `check:independence` 75 files 0 违规；`test:secret-scan` 75 files 0 命中
  - `npm pack --dry-run --json` exit 0：**86 files / 220,976 B / unpacked 885,884 B**；必需项全在、禁止项全无；`test/integration/ui-v2-pack.test.mjs` 解包校验 exports/locale/detail/icon
  - `npm run smoke:ui` 绿（T13 19 步 + UI v2 证据阶段；`/tmp/pcw-ui2-smoke-final4.log`），`npm run check:ui-evidence` `ok:true`（98 图/尺寸/哈希/报告/脱敏 0 问题）

## 2. 组件映射与静态硬规则

| 组件/能力 | 实现文件 | 使用点 | 证据 |
|---|---|---|---|
| `Button` / `IconButton` | `src/client/components/Button.jsx` / `IconButton.jsx`（`<button>` 唯一允许位置） | 全部视图、复制页、弹窗、Toast 关闭（IconButton aria-label） | `test/contract/ui-v2-static.test.mjs`、smoke 截图/点击 |
| `Card`/`Section`、`Badge`/`Tag`、`StatusBadge` | `src/client/ui.jsx` | 6 视图、复制页、弹窗分组与状态 | 静态映射测试 + 98 图 |
| `Table` | `ui.jsx` | 选题池宽屏（内部横向滚动） | 静态映射测试、`view-ideas-*` |
| `FormField`/`Input`/`Select`/`Textarea` | `ui.jsx`（别名 `Field`/`TextInput`） | 选题搜索、链接表单、发布渠道/回填表单、AI 只读提示词 | 静态测试、`dom-aria.json`、smoke 表单交互 |
| `Dialog`/`ConfirmDialog`/`ActionDialog` | `components/ConfirmDialog.jsx` | Gate A/B、取消发布、删除链接；焦点陷阱、Esc、归还焦点、遮罩关闭策略 | `keyboard.json`、`confirm-*.png`、`gateA`/`gateB_*`/`cancelPublication`/`deleteLink` smoke 断言 |
| `Toast`/`InlineNotice`/`ErrorBanner`/`ErrorState` | `ui.jsx` + `index.jsx` | 全局成功/失败提示、行内成功/错误、整页错误重试 | `toast-*.png`、`state-error-*`、失败注入 smoke |
| `Skeleton` | `ui.jsx` | 面板首次加载、文章详情加载、JobLog 加载 | `state-loading-*`、`data-pcw-skeleton`/`aria-busy` |
| `EmptyState` | `ui.jsx` | 15 个 `data-pcw-empty` 空态 | 空 fixture smoke + `state-empty-*` |
| `CodeBlock`/`LogViewer` | `ui.jsx` | Gate A 结果/任务日志/确认弹窗原始数据 | 静态映射、JobLog/发布记录截图 |
| `DescriptionList` | `ui.jsx` | 文章元信息、发布记录、确认弹窗 | 静态映射、`view-article-*` |

- **CSS/token 审计**：`ui.css` 无 `@import/@namespace`、无 `prefers-color-scheme`、无 `body[data-ds-dark-theme]` 覆盖、无全局 reset、无无效旧 token；颜色仅白名单（`--pcw-accent: #F59E0B` 品牌点缀 + `.pcw-copy-canvas/.pcw-copy-preview` 固定白底 #fff/#111）；token 白名单见静态测试；`wrapClient` 无 CSS 时向后兼容、有 CSS 时输出 `meta()` stylesheets；`probe:dsh` 合成 checkout 目录无关。
- **对比度**：真实 DSH 亮/暗计算样式 16 项/主题（正文/次级/标题/主次/危险按钮/四类徽标/输入/错误条/警告面板/Toast/链接/skip link）全部达阈值（`reports/contrast.json`）；状态色只用 `color-mix` 与主文本 token 混合保证对比，非颜色单独表意。
- **响应式/无障碍**：360×800、480×900、1440×1000 全视图截图；`overflow.json` 全 0 页面/面板级溢出；skip link 常驻可聚焦、Enter 跳 `main`；弹窗初始焦点/Tab 循环/Esc/归还焦点（`keyboard.json`）；唯一 h1「内容工作台」、视图 h2、卡片 h3、表格 `th scope`、表单 label、dialog `role/aria-modal/aria-labelledby`、`role=status/alert`、`aria-current/aria-pressed/aria-busy`（`dom-aria.json`）。

## 3. P0 AC 证据索引

- **AC-BUG-01/02**：见 §1 live bug；旧代码红/修复绿、18 工具 lossless 扫描、校验器单测。
- **AC-UI-01..07**：`ui-v2-static.test.mjs`、`probe:dsh`、`view-*`/`toast-*`/`confirm-*` 截图、`contrast.json`。
- **AC-STATE-01..07**：`state-loading-*`（CDP 延迟 `/state` 与 `/articles/:id`）、15 空态（`state-empty-*` + `data-pcw-empty` 断言）、`state-error-dashboard`（500→重试恢复）、`state-stale-dashboard`（旧数据/焦点保留）、`state-error-publish-action`（行内错误保留表单）、Gate A/B/取消/删除弹窗取消 0 请求、9 类成功反馈、busyRef/disabled/`data-pcw-busy`、长内容 `state-long-content-*` + `overflow.json`。
- **AC-A11Y-01..03**：`keyboard.json`、`dom-aria.json`、`contrast.json`。
- **AC-RESP-01..02 / AC-THEME-01**：98 张截图（核心 42 + 状态/交互 42 + 元数据/图标 14）+ `manifest.json` + `check:ui-evidence`；AC-RESP-03 按 PRD 冻结为 backlog。
- **AC-META-01..05**：`locale/*.json`/`detail/DETAIL*.md`/`package.json`/`icon.svg` 契约测试 + `probe:meta` + 真实隔离 DSH 插件页/详情 zh/en 亮暗截图（`meta-*`）+ pack 解包测试。
- **AC-TEST-01..03 / AC-DOC-01 / AC-PROC-01**：全量命令输出 + 新测试/负控 + README/矩阵/报告 + 本地分支/真实环境说明。

## 4. 负控记录（红→还原绿；日志 `/tmp/pcw-ui-v2-negative-controls.log`）

- 旧 `note: undefined` → `t5-tools` 红（`root.channels[0].note must not be undefined`）；修复后绿。
- 业务文件注入 `style={{ color: '#fff' }}` → UI 静态测试红；还原绿。
- 业务文件注入 `<button>` → 原语 allowlist 测试红；还原绿。
- `ui.css` 注入不存在的 `--dsw-alias-bg-primary` → token 审计红；还原绿。
- ConfirmDialog 去掉 `aria-modal="true"` → 静态语义测试红；还原绿。
- `ui.jsx` 去掉 `data-pcw-retry` → 状态钩子测试红；还原绿。
- `package.json` 删除 `./locale/*.json` 导出 → 包契约红；还原绿。
- `locale/zh.json` 指向缺失 detail → 包契约红；还原绿。
- `files` 加入 `test/**` → pack 白名单/禁止项测试红；还原绿。
- 移除 OBS-13 cookie 脱敏 → 脱敏单测红；还原绿。
- 证据副本删除 `toast-success-wide-dark.png` / 删除全部 dark 截图 → `check:ui-evidence` 红；原证据绿。
- 保留 T13 原 3 项负控 + 桥负控 + raw-token 负控 + OBS-11 负控 + 备份写快照负控（`/tmp/pcw-t13-smoke/evidence/negative-control*.log`）。

## 5. 偏差、P1 backlog 与边界

- **真实环境事实**：本机真实 `~/.dsh/personal-content-workbench` 在 UI v2 任务开始前（13:06）已由外部存在，真实桌面 profile `cordis.patch.yml` 12:56 已存在；本任务未创建/修改/删除任何真实数据/凭证/profile/vitepress-blog。smoke 前后真实 prod 存在性与 profile 元数据一致（`browser-result.json` realEnv before/after），suite-guard `existsBefore/After:true,unchanged:true`；原“必须不存在”的旧测试断言改为“元数据前后不变”以适配已存在的外部真实环境，未放宽隔离/不回退安全断言。
- **未执行（L4 外部，owner 逐次授权）**：真实 deploy/push、真实语雀测试 doc 创建/修改/清理、真实公众号草稿箱/API/凭证（M5 后置）、真实外部 CDN/浏览器扩展/非 headless 跨浏览器操作。
- **P1 backlog（PRD 冻结本轮不做，不阻塞）**：P1-02 发布执行页内文章选择器未实现；P1-03 快捷导入/新建入口未实现；P1-04 面板英文 UI 未实现；AC-RESP-03 768×900 中视口未实现。P1-01 选题池搜索/状态筛选与流水线窄屏筛选已作为轻量展示层增强实现，但按 PRD 冻结不作为 P1 验收项。A 其他轻量增强：长内容/空态/键盘/对比度/元数据实际页面均已纳入 P0 证据。
- **已知限制/说明**：插件页截图中的包名行是 DSH 插件页标准展示信息，标题/描述/详情正文均来自我们的 locale/detail（非 fallback；`meta_zh/meta_en` 记录 `hasZh/hasEn` 与无 README fallback）；真实桌面宿主可能预置提示弹窗，smoke 对隔离实例的模态做关闭后截图；`docs/ui-v2/**` 与内部 docs 不入 npm 包。
- **QA 独立复跑入口**：`npm test`、Node24、`npm run test:e2e`、`npm run build:client`（×2 比对 sha 与 committed dist）、`npm run probe:dsh`、`npm run probe:meta`、`npm run check:independence`、`npm run test:secret-scan`、`npm pack --dry-run --json`、`PCW_SMOKE_ROOT=/tmp/qa-ui-v2-smoke npm run smoke:ui`、`npm run check:ui-evidence`。
