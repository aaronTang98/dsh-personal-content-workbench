# UI v2 负控记录（入库摘要）

> 所有负控均在干净 worktree 上执行：先注入/回退目标 -> 运行对应测试或校验 -> 确认非零（红）-> 还原 -> 重跑确认 0（绿）。原始日志在 `/tmp/pcw-ui-v2-negative-controls.log` 与 `/tmp/pcw-t13-smoke/evidence/negative-control*`（本文件为脱敏入库摘要，不含路径/令牌/媒体）。

| 项目 | 注入/变异 | 红（mutated exit） | 绿（restored exit） | 对应断言/命令 |
|---|---|---|---|---|
| AC-BUG-01 live bug | 工具输出非微信渠道 `note: undefined` | 非零 | 0 | `node --test test/integration/t5-tools.test.mjs`（root.channels note lossless） |
| AC-BUG-02 DSH 校验器 | 旧 baseline `note: undefined` | 校验器返回 snapshotDefined=false/isJsonValue=false/validateViolations>0 | 0 | `npm run probe:dsh-lossless` |
| R3 视觉 style | 注入 `style={{ color: '#fff' }}` | 非零 | 0 | `node --test test/contract/ui-v2-static.test.mjs` |
| R3 裸 button | 业务文件注入 `<button>` | 非零 | 0 | 同上（原语 allowlist） |
| R6 无效 token | ui.css 注入不存在的 `--dsw-alias-bg-primary` | 非零 | 0 | 同上（真实 token 白名单） |
| R5 retry 钩子 | 去掉 `data-pcw-retry` | 非零 | 0 | 同上（状态钩子） |
| BUG-19 aria-modal 精确断言 | ConfirmDialog 首个 `aria-modal="true"` 改 `"false"`（另一处仍为 true） | 1 | 0 | 同上（按组件计数 role/aria-modal/labelledby/describedby，禁止子串盲区） |
| BUG-11 暗色主按钮 token | 采样中旧 `--dsw-alias-label-on-color` 产生暗色 `rgb(255,255,255)` on `rgb(249,250,251)`（contrast 1.05） | contrast 报告 fail | 0 | 修复后用 `--dsw-alias-label-primary-foreground`；`npm run smoke:ui` + `reports/contrast.json`（dark primary ratio 18.08, darkLightDiffering 16/16） |
| R6 skip link | 移除 `data-pcw-skip-link` | 1 | 0 | `node --test test/contract/ui-v2-static.test.mjs` |
| R6 skip link 目标 | 静态改为错误 id `pcw-main`/缺 `#pcw-main-content` | 非零 | 0 | 同上 + evidence keyboard trace |
| R8 locale export | 删除 `./locale/*.json` 导出 | 非零 | 0 | `node --test test/contract/t13-package-contract.test.mjs` |
| R8 locale detail | `locale/zh.json` 指向缺失 detail | 非零 | 0 | 同上 |
| R8 files whitelist | `files` 加入 `test/**` | 非零 | 0 | `node --test test/integration/ui-v2-pack.test.mjs` |
| R11/OBS-13 脱敏 | 移除 cookie 脱敏 | 非零 | 0 | `node --test test/unit/smoke-redact.test.mjs` |
| R11/OBS-13 api_key/access_token | 移除 api_key/access_token 脱敏分支 | 1 | 0 | 同上（合成正负例） |
| R9 可见文案扫描 | 禁用 deny 模式（NEVERMATCH） | 1 | 0 | `node --test test/unit/r9-visible-scan.test.mjs`（注入 manual_done/wechat.prepare/site-vitepress/outcome_unknown/stale 等必须命中；URL/技术区例外不误杀） |
| R4 证据完整性 | 缺图/删除 dark 截图/旧 schema/非 PNG/尺寸或 hash 不符 | 非零 | 0 | `node scripts/check-ui-v2-evidence.mjs`（98 PNG、仅 PNG、新 manifest schema、view/viewport 对象/viewportName、报告 6+probe） |
| Detail 禁词 | DETAIL.zh.md 注入「无浏览器自动化」/包名/npm test/outcome_unknown/stale/PCW_ALLOW_PROD_DATA 等 | 1 | 0 | `node --test test/contract/t13-package-contract.test.mjs`（detail 八节+禁词扫描） |
| T13 原有负控 | raw-token / bridge / OBS-11 / 备份写快照等 | 非零 | 0 | `/tmp/pcw-t13-smoke/evidence/negative-control*`（保留） |
