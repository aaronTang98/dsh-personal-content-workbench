# UI v2 重构与 live bug 修复交付报告（dev，最终合规收口）

> 分支：`ui/v2`；基线 main `a62a57f`；live bug 提交 `5e78ce9`（修复）+ `4e1c3f4`（测试清理）；UI v2 首版 `ab5f1ad`；最终合规收口 `7f60b5a`（证据元数据刷新提交见最终 HEAD）（worktree `dsh-personal-content-workbench-ui2`）。未 push、未合并 main、未真实 deploy、未执行真实语雀/微信写/L4。
> 证据：`docs/ui-v2/`（98 张真实 Chrome PNG + `manifest.json` + `reports/` 7 份 JSON + `evidence.md`）；负控日志 `/tmp/pcw-ui-v2-negative-controls.log` 与 `/tmp/pcw-t13-smoke/evidence/negative-control*`；命令日志 `/tmp/pcw-ui2-w-*.log`、`/tmp/pcw-ui2-pack.json`、`/tmp/pcw-ui2-smoke-final*.log`。

## 1. 最终验证（退出码均 0）

- `npm test` **184/184**（unit 126 + contract 20 + integration 34 + security 4；suite-guard `{ok:true,existsBefore:true,existsAfter:true,unchanged:true}`；`/tmp/pcw-ui2-w-npmtest.log`）
- 嵌入 Node 24 全量 **184/184**（`/tmp/pcw-ui2-w-node24.log`）
- `npm run test:e2e` **2/2**（suite-guard glob-1/glob-2 均 ok/unchanged；`/tmp/pcw-ui2-w-e2e.log`）
- `npm run build:client` ×2 sha256 **`6ab141523af69231acea491a18adff8f8fbaccae43088e366cd094dac13b08dd`** 一致
- `npm run probe:dsh` `ok:true`（buildRepeatable/distMatchesBuild/dirNameIndependent/dynamicIdGuard/metaCss/localeExport/localeMeta/iconField/filesWhitelist 全 true）
- `npm run probe:meta` `ok:true`；`reports/metadata-probe.json`
- `npm run probe:dsh-lossless` `ok:true`（`/tmp/pcw-ui2-w-lossless.log`、`reports/dsh-lossless-probe.json`）：通过 Electron Node 加载本机 DSH **0.3.0-rc.3** app.asar 实际 `@deepseek-ai/dsh-util-values` `snapshotJsonValue/isJsonValue` + `@deepseek-ai/dsh-tools` `validateJsonSchemaValue`：旧 baseline `note: undefined` → snapshot=undefined/isJsonValue=false/validateViolations=["\"output\" must be a lossless JSON object"]；修复后实际 tool 输出 → snapshot 有值/isJsonValue=true/violations=[]，非微信无 note key、微信 note=「仅导出（草稿推送后置）」。
- `check:independence` 75 files 0 违规；`test:secret-scan` 75 files 0 命中
- `npm pack --dry-run --json` exit 0：**86 files / 221,382 B / unpacked 886,713 B**；必需项全在，无 test/docs/开发脚本/node_modules/secrets/tmp/logs/db；`test/integration/ui-v2-pack.test.mjs` 解包解析 exports/locale/detail/icon 通过
- `npm run smoke:ui` 绿（T13 19 步 + UI v2 证据阶段；`/tmp/pcw-ui2-smoke-final9.log`），`npm run check:ui-evidence` `ok:true`（98/98 PNG、仅 PNG、manifest 元数据/尺寸/哈希/排序、reports 7 份、R9 扫描、脱敏 0 问题）

## 2. Live bug（AC-BUG-01/02）

- `src/host/tools.js` 仅一行级修改：`content_list_channels` 非微信渠道省略 `note` key（不再 own `undefined`/null），微信保留字符串；未改 schema/路由/DB/stripSnakeKeys/18 工具语义。
- `test/helpers/dsh-lossless.mjs` + `test/unit/dsh-lossless.test.mjs`：递归校验器先于 JSON.stringify 拒绝 own undefined/NaN/±Infinity/function/symbol/bigint/循环/Date/Map/Set/Buffer 等非普通对象/稀疏数组；`test/integration/t5-tools.test.mjs` 包装全部 18 工具调用输出做 lossless + JSON 往返扫描并断言非微信 `Object.hasOwn(note)===false`、微信 note 中文；旧代码 `note: undefined` 负控红（`/tmp/pcw-ui2-livebug-negative-control.log`）。
- AC-BUG-02 另由 `npm run probe:dsh-lossless` 调用安装 DSH rc.3 实际校验器证明旧红新绿（见 §1）；qa 可独立运行。

## 3. UI v2 实现与 R3–R11 对齐

### R3 静态规则
- `src/client` 字面 `style={{` = **0**，`style={` 动态样式调用点集合 = **空**（无任何视觉/内联样式，也未引入未使用的 helper 调用；报告空表即实际集合）；静态测试 `test/contract/ui-v2-static.test.mjs` 断言 `style={{`=0、无 `style={`、负控注入 `style={{ color: '#fff' }}` 红→还原绿。
- `<button>` 仅允许 `src/client/components/Button.jsx` 与 `IconButton.jsx`（`type`/variant/disabled/loading/aria-busy/aria-label 强制），业务 `pages/**` 与其它组件 0 个 `<button`；静态测试 path allowlist + 负控红。
- `WechatCopyPage.jsx` 既有 `dangerouslySetInnerHTML` 为唯一 raw HTML 例外，其它文件 0；无新增 input/iframe/WebSocket/SSE/外部网络/裸 timer/凭证/微信 API/AI SDK；保留 6 个 pages/PANEL_ID/slot/inject 3 项/动态 id。
- 组件→文件→使用映射：`Button`/`IconButton`（Button.jsx/IconButton.jsx，全部视图/弹窗/Toast 关闭）；`Card`/`Section`/`Badge`/`Tag`/`StatusBadge`/`Table`/`FormField`/`Input`/`Select`/`Textarea`/`Dialog`/`ConfirmDialog`/`ActionDialog`/`Toast`/`InlineNotice`/`Skeleton`/`EmptyState`/`ErrorBanner`/`ErrorState`/`LogViewer`/`CodeBlock`/`DescriptionList`（ui.jsx + ConfirmDialog.jsx；Table 用于选题池，DescriptionList 用于详情/发布/渠道，LogViewer/CodeBlock 用于任务日志与 Gate A 结果，ConfirmDialog/ActionDialog 用于 Gate A/B、取消、删除链接）；均至少一处真实引用（静态映射断言 + smoke 截图）。

### R4 截图与 manifest
- 唯一最终矩阵 **98 张**：核心视图 42（7 id 含 wechat-copy × wide/narrow360/narrow480 × light/dark）、状态/交互 42（wide light/dark：loading 4、empty 14、error/stale 6、confirm 10 含 Gate B narrow360、toast 4、long-content 4）、元数据/图标 14（插件页 zh/en×light/dark、详情 zh/en×light/dark、icon 24/32/48×light/dark）。
- `docs/ui-v2/manifest.json` 顶层 `{generatedAt, commit, baseline, fixture, items}`，items 按 file 排序 98 项，每项含 `file/view/state/theme/viewport{width,height}/viewportName/assertions/bytes/width/height/sha256`（附 fixture/smokeStep）；`docs/ui-v2/screenshots/` 只放 98 张 PNG；`reports/{contrast,dom-aria,keyboard,overflow,pack-list,metadata-probe,dsh-lossless-probe}.json` + `evidence.md`；`docs/ui-v2/**` 不入 pack；缺/多/旧/非 PNG/尺寸或 sha 不符由 `check:ui-evidence` 红。

### R5 状态/危险操作与注入边界
- 钩子：`data-pcw-panel/nav/view/state-phase/skeleton/empty(+empty-action)/error/error-code/error-state/stale-banner/retry/busy/disabled/toast/toast-kind/toast-close/success/confirm-dialog/confirm-kind/gate-dialog-status/summary/target/impact/warning/error/submit/close/done/action/task/task-status/task-update/link-delete/publication-cancel/copy-*/ai-*/table-scroll/skip-link` 与 `aria-current/busy/modal/labelledby/role=status|alert/aria-pressed`。
- 注入仅在 `scripts/smoke-ui.mjs`/证据模块内用 Chrome CDP Fetch 拦截现有 `/content-api/*`（延迟/500/stale/错误/恢复）与隔离 fixture；未改 host/路由/查询/header/NODE_ENV/DB/安全边界。
- 验证：loading 骨架不闪空态（延迟 `/state` 与 `/articles/:id`）；15 个 `data-pcw-empty` 空态；首次 500 全页错误+重试恢复；stale 保留数据与焦点；操作 500 行内错误保留表单；Gate A/B 真实弹窗（摘要/目标/影响/有效期/Gate B 警告/初始焦点/Tab 循环/Esc/归还焦点/取消 0 次 `/confirm` 请求）；取消发布/删除链接确认弹窗取消 0 请求且记录/链接保留；9 类成功反馈 Toast/行内；busy 禁用/防重复；长内容无页面/面板溢出（`overflow.json`）。

### R6 A11y / 主题 / 响应式
- 无 axe/playwright 新依赖；`reports/contrast.json`：真实 light/dark 计算样式、WCAG 2.1 公式、alpha 逐层合成、16 项/主题全达标（阈值 4.5/3；禁用态豁免说明；主按钮使用 `--dsw-alias-label-primary-foreground`，暗色白底白字已修复）；无 `prefers-color-scheme` 判断 DSH 主题、无 `body[data-ds-dark-theme]` CSS 覆盖、无无效 token；硬编码色仅品牌点缀 `#F59E0B` 与复制页白底画布 `#fff/#111`。
- 主题切换：隔离 profile `cordis.patch.yml` 配置 `ui-theme` `preference: system`；smoke 用 CDP 模拟系统配色（light/dark）触发 DSH ThemeRuntime 真实解析并应用（不手写 class/token 注入；如需渲染帧会以截图触发帧后断言 `body[data-ds-dark-theme]` 与主题一致）。
- Skip link：插件内首个可聚焦 `<a class="pcw-skip-link" href="#pcw-main-content" data-pcw-skip-link>跳到主要内容</a>` → `<main id="pcw-main-content" tabindex="-1">`，Enter 移焦 main；面板唯一 h1「内容工作台」、视图 h2、分组 h3、表格 th scope、表单 label、dialog ARIA、role=status/alert、aria-current/pressed/busy；`keyboard.json`、`dom-aria.json`、`overflow.json`（360×800/480×900/1440×1000 全 0 溢出）全过。

### R7/R8/R9/R10/R11
- R7：见 §2 + `probe:dsh-lossless` 实际 DSH 校验器证据。
- R8：`files` 精确白名单：`package.json, src/**, dist/client.js, locale/zh.json, locale/en.json, detail/DETAIL.zh.md, detail/DETAIL.md, icon.svg, cordis.patch.yml, README.md, LICENSE, scripts/snapshot-export.mjs, scripts/snapshot-restore.mjs`；排除 test/开发脚本/内部 docs/acceptance-matrix/docs/ui-v2/tmp/logs/db/secrets；README 明确用户 snapshot CLI（包内）与 build/test/probe/smoke/check（仅源码仓库）；`engines.dsh = ">=0.3.0-rc.3 <0.4.0-0"`、`exports["./locale/*.json"]`、顶层 `icon`；t13 package contract 断言 exports/deps/devDeps/inject/engines/files/locale schema/detail 八节与禁词/icon SVG/pack 必需禁止；`ui-v2-pack.test.mjs` 解包验证。
- R9：主界面可见文本扫描（树遍历排除 pre/code/textarea/复制页正文/折叠 JSON）0 命中；清理渠道/任务/版本/来源/job/备份/回填/检查项/评论作者等原始枚举为中文（原始值保留在 data/title/option value）；§3.3 空态改用户语言（无 `content_*` 工具名）；用户文档删除“无浏览器自动化”措辞改为用户能力边界；detail 禁词（包名/仓库目录/content-api/ideas-import/npm test 等开发命令/AC-/Txx/PRD-/OBS-/BUG-/内部报告路径/smoke/E2E/browser automation）由契约扫描。
- R10：P1-01..04 与 AC-RESP-03 **全部未实现/无半成品**：Ideas 搜索/筛选已移除（保留 P0 表格与展开详情）；无发布页内文章选择器；无快捷导入/新建入口；无面板英文 UI；无 768 中视口。P1 清单已在报告中列明。
- R11/OBS-13（P3 已收口）：`scripts/smoke-redact.mjs` 脱敏/扫描覆盖 `token=`/`dsh-auth-`/`cookie=`/`secret=`/`api_key=`/`access_token=`/`Bearer`/`Authorization`，保留 `[REDACTED]` 信任；`test/unit/smoke-redact.test.mjs` 正负例；负控移除 cookie 脱敏红→还原绿；T13 既有 19 步语义/真实环境前后/evidence 保留/negative-control 保留/旧负控全保留，未重开 T13。

## 4. 负控记录（红→还原绿；日志 `/tmp/pcw-ui-v2-negative-controls.log`）

- live bug 旧 `note: undefined` → `t5-tools` 红（`root.channels[0].note must not be undefined`）；修复绿；`probe:dsh-lossless` 旧 baseline 红/修复绿。
- 注入 `style={{ color: '#fff' }}` → UI 静态测试红；还原绿。
- 业务文件注入 `<button>` → 原语 allowlist 红；还原绿。
- `ui.css` 注入不存在的 `--dsw-alias-bg-primary` → token 审计红；还原绿。
- ConfirmDialog 两处 `aria-modal="true"` 改 false → 静态语义红；还原绿。
- `ui.jsx` 去掉 `data-pcw-retry` → 状态钩子红；还原绿。
- `package.json` 删除 `./locale/*.json` 导出 → 包契约红；还原绿。
- `locale/zh.json` 指向缺失 detail → 包契约红；还原绿。
- `files` 加入 `test/**` → pack 测试红；还原绿。
- 移除 OBS-13 cookie 脱敏 → 脱敏单测红；还原绿。
- 证据副本删除一张 dark 截图 / 删除全部 dark 截图 → `check:ui-evidence` 红；原证据绿。
- T13 原有负控（raw-token/bridge/OBS-11/备份写快照等）保持（`/tmp/pcw-t13-smoke/evidence/negative-control*`）。

## 5. 偏差、真实环境与 L4/遗留

- **真实环境事实**：本机真实 `~/.dsh/personal-content-workbench` 在 UI v2 任务前（13:06）已由外部存在，真实桌面 profile `cordis.patch.yml` 12:56 已存在；本任务零触碰，smoke before/after 真实 prod 存在性与 profile 元数据一致，suite-guard `existsBefore/After:true,unchanged:true`；原测试“真实 prod 必须不存在”改为“元数据前后不变”，隔离/安全断言未放宽；真实 `vitepress-blog` clean/HEAD `3eea76c` 未变。
- **未执行外部 L4（owner 逐次授权）**：真实 deploy/push、真实语雀测试 doc、真实公众号草稿/API/凭证（M5 后置）、真实外部 CDN/浏览器扩展/非 headless 跨浏览器操作。
- **P1 backlog（本轮全部未实现，不阻塞）**：P1-01 选题池/流水线搜索筛选；P1-02 发布执行页内文章选择器；P1-03 快捷导入/新建/删除入口；P1-04 面板英文 UI；AC-RESP-03 768 中视口。
- **QA 独立复跑入口**：`npm test`、Node24、`npm run test:e2e`、`npm run build:client`×2、`npm run probe:dsh`、`npm run probe:meta`、`npm run probe:dsh-lossless`、`npm run check:independence`、`npm run test:secret-scan`、`npm pack --dry-run --json`、`PCW_SMOKE_ROOT=/tmp/qa-ui-v2-smoke npm run smoke:ui`、`npm run check:ui-evidence`。
