# UI v2 实现与证据记录

> 生成方式：隔离 DSH 0.3.0-rc.3 + headless Chrome CDP（真实浏览器渲染，非 mock）；由 `PCW_SMOKE_ROOT=... npm run smoke:ui` 生成/更新。

- 分支/基线：`ui/v2`；branch HEAD `7f60b5aa4f033cb280cd4de376b49e039077fc8a`（live bug 基线 `a62a57f`，本分支在之上提交 live bug + UI v2）
- 生成命令：`PCW_SMOKE_ROOT=/tmp/pcw-t13-smoke PCW_SMOKE_EVIDENCE_DIR=docs/ui-v2 npm run smoke:ui`
- Fixture：确定性 seed（隔离 dataDir，不含真实数据/token/PII）：3 篇 T13 文章（修订/发布 Gate A/Gate B）+ 1 篇长内容文章（长标题/长 URL/长 hash/长错误/长评论）+ 评论/外部链接/任务/发布记录；状态注入仅通过 CDP Fetch 拦截 `/content-api/*`（不新增接口）。
- 主题：隔离 profile 的 `ui-theme` 设置 preference=system；由 CDP 模拟系统 prefers-color-scheme（light/dark）触发 DSH ThemeRuntime 真实解析并应用配色（不手写 class/token 注入）；CSS 仅消费真实 `--dsw-*` token，无需刷新页面。
- 语言：插件页 zh/en 通过隔离 Chrome 的 navigator 语言（en-US/en）在新页面加载时切换（隔离 profile 无持久 locale 偏好），分别截图插件页与详情页。
- 视口：wide=1440×1000、narrow360=360×800、narrow480=480×900；图标 24/32/48px 从真实插件页图标等比裁剪（manifest 记录实际尺寸/sha256）。
- 截图矩阵：98 张（核心视图 42 + 状态/交互 42 + 元数据/图标 14）；逐文件映射见 `manifest.json`，机器可读证据见 `reports/`。
- R7/AC-BUG-02：`npm run probe:dsh-lossless` 通过 Electron Node 加载本机 DSH 0.3.0-rc.3 app.asar 的 `@deepseek-ai/dsh-util-values` `snapshotJsonValue/isJsonValue` 与 `@deepseek-ai/dsh-tools` `validateJsonSchemaValue`：旧 baseline `note: undefined` snapshot=undefined/isJson=false/validateViolations="output" must be a lossless JSON object；修复输出 snapshot 有值/isJson=true/无 violation；输出见 `reports/dsh-lossless-probe.json`。
- R3：src/client 字面 style 双花括号计数 0、无任何动态 style 属性调用点（动态白名单使用集合为空，报告即空表；未引入 cssVars 调用），静态测试断言 + 注入视觉 style 负控红。
- 组件映射：Button/IconButton → src/client/components/Button.jsx / IconButton.jsx（全部视图/弹窗/Toast 使用，业务文件 0 裸 button）；Card/Section/Tag/Badge/Table/FormField/Input/Select/Textarea/Dialog/ConfirmDialog/Toast/InlineNotice/Skeleton/EmptyState/ErrorState/LogViewer/CodeBlock/DescriptionList → src/client/ui.jsx（Table 用于选题池，DescriptionList 用于文章详情/发布记录/渠道，CodeBlock/LogViewer 用于 Gate A 结果与任务日志，ConfirmDialog/ActionDialog 用于 Gate A/B、取消发布、删除链接）；静态契约 test/contract/ui-v2-static.test.mjs + smoke 截图覆盖。
- 自动化命令（本地已验证，退出码均 0）：`npm test` 184/184（unit 126 + contract 20 + integration 34 + security 4；suite-guard unchanged）、嵌入 Node 24 全量 184/184、`npm run test:e2e` 2/2、`npm run build:client`×2 sha256 `6ab141523af69231acea491a18adff8f8fbaccae43088e366cd094dac13b08dd` 一致、`npm run probe:dsh` 全 true、`npm run probe:meta` ok、`npm run check:independence` / `npm run test:secret-scan` 75/0、`npm pack --dry-run --json` 86 files / 221382 B、`npm run smoke:ui` 绿 + `npm run check:ui-evidence` ok。
- 隔离与真实环境零触碰：smoke 使用 `PCW_SMOKE_ROOT` 下 fake HOME/DSH_HOME/profile t13probe（link 本 worktree，cordis.patch.yml 含 ui-theme preference=system）、临时 dataDir/blogRepoDir、Chrome user-data-dir；运行前后校验真实 `~/.dsh/personal-content-workbench`、真实 profile 元数据与真实 `vitepress-blog` 保持不变（真实环境预存内容不被创建/修改/删除）；未 push、未 deploy、未执行真实语雀写。
- 负控：UI v2 负控日志 /tmp/pcw-ui-v2-negative-controls.log 与 T13 原有 3 项负控 + 桥/DOM 负控 + raw-token 脱敏负控（见 /tmp/pcw-t13-smoke/evidence/negative-control* 与 /tmp/pcw-ui-v2-negative-controls.log）；UI v2 追加：旧 `note: undefined` 工具测试红、注入 inline style/裸 button 契约红、坏 locale/缺 detail/白名单违规 pack 红、缺截图/仅 light/旧 manifest 验证红、UI 关键语义缺失静态红；均红后还原绿。
- OBS-20261217-13（P3）：smoke 证据脱敏/扫描已扩展匹配 `cookie=`/`secret=`/`Bearer`/`Authorization` 精确值形态并加合成负控（见负控日志）。
- P1 backlog（本轮全部不做/未实现，不保留半成品，不阻塞准出）：P1-01 选题池/流水线搜索筛选未实现；P1-02 发布执行页内文章选择器未实现；P1-03 快捷导入/新建/删除入口未实现；P1-04 面板内英文 UI 未实现；AC-RESP-03 768 中视口中屏未实现。
- 可能偏差/已知限制：真实 deploy/push、真实语雀测试 doc、真实 L4 外部步骤未执行（需 owner 逐次授权）；插件页/详情截图基于隔离 DSH 实例；contrast 报告采样代表性元素并对禁用态按 WCAG 豁免；部分空态子区通过同页 fixture 断言（非 98 张矩阵要求单独截图）。

## 机器校验摘要

```json
{
  "screenshots": 98,
  "pack": 86,
  "packBytes": 221382,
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
    "meta_zh": "object",
    "meta_en": "object",
    "overflow": true,
    "contrast": true,
    "domAria": true,
    "keyboard": true,
    "pack": true,
    "metadataProbe": true,
    "dshLosslessProbe": true,
    "screenshotMatrix": true,
    "manifestDimensions": true
  }
}
```
