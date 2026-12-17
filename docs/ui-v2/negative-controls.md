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

## 结构化命令与关键输出（与 negative-controls.json 一致）

- **livebug-old-note-undefined** — command: `node --test test/integration/t5-tools.test.mjs`; red: `AssertionError: root.channels[0].note must not be undefined`; green: `pass 3/3`
- **r7-dsh-lossless-probe** — command: `npm run probe:dsh-lossless`; red: `snapshotDefined=false; isJsonValue=false; validateViolations=["output" must be a lossless JSON object]`; green: `snapshotDefined=true; isJsonValue=true; violations=[]; ok=true; exit0`
- **r3-visual-style** — command: `node --test test/contract/ui-v2-static.test.mjs`; red: `AssertionError: style={{ must be 0 (injected visual style)`; green: `pass 6/6`
- **r3-raw-button** — command: `node --test test/contract/ui-v2-static.test.mjs`; red: `AssertionError: raw <button> outside Button/IconButton primitives`; green: `pass 6/6`
- **r6-invalid-token** — command: `node --test test/contract/ui-v2-static.test.mjs`; red: `AssertionError: invalid --dsw-* token`; green: `pass 6/6`
- **r5-retry-hook** — command: `node --test test/contract/ui-v2-static.test.mjs`; red: `AssertionError: data-pcw-retry missing`; green: `pass 6/6`
- **bug19-aria-modal-exact** — command: `node --test test/contract/ui-v2-static.test.mjs`; red: `AssertionError: aria-modal=true count expected 2 got 1 / aria-modal=false forbidden`; green: `pass 6/6`
- **bug11-dark-primary-token** — command: `npm run smoke:ui + inspect reports/contrast.json`; red: `dark primary-button fg rgb(255,255,255) on rgb(249,250,251) ratio 1.05 < 4.5 -> contrast fail`; green: `dark primary-button fg rgb(15,17,21) on rgb(249,250,251) ratio 18.08 >= 4.5, darkLightDiffering 16/16`
- **r6-skip-link-hook** — command: `node --test test/contract/ui-v2-static.test.mjs`; red: `AssertionError: data-pcw-skip-link missing`; green: `pass 6/6`
- **r8-locale-export** — command: `node --test test/contract/t13-package-contract.test.mjs`; red: `AssertionError: missing ./locale/*.json export`; green: `pass 1/1`
- **r8-locale-detail** — command: `node --test test/contract/t13-package-contract.test.mjs`; red: `AssertionError: zh detail path missing/invalid`; green: `pass 1/1`
- **r8-files-test-dir** — command: `node --test test/integration/ui-v2-pack.test.mjs`; red: `AssertionError: files whitelist must exclude test/**`; green: `pass 2/2`
- **r11-obs13-cookie** — command: `node --test test/unit/smoke-redact.test.mjs`; red: `AssertionError: cookie=[REDACTED] expected`; green: `pass 2/2`
- **r11-obs13-api-key** — command: `node --test test/unit/smoke-redact.test.mjs`; red: `AssertionError: api_key=[REDACTED] expected`; green: `pass 2/2`
- **r9-visible-scanner** — command: `node --test test/unit/r9-visible-scan.test.mjs`; red: `AssertionError: injected manual_done/wechat.prepare/site-vitepress/outcome_unknown/stale must be detected`; green: `pass 2/2`
- **detail-forbidden-terms** — command: `node --test test/contract/t13-package-contract.test.mjs`; red: `AssertionError: detail contains developer-only/forbidden content: outcome_unknown|stale|warnings|PCW_ALLOW_PROD_DATA|接口|本轮|后置|已取消|Cancelled|search and filter|API capability are deferred`; green: `pass 1/1`
- **r4-evidence-incomplete** — command: `node scripts/check-ui-v2-evidence.mjs`; red: `problems: expected 98 PNGs, found N / manifest missing field / size or sha mismatch`; green: `ok true; 98 PNG; manifest 98; reports 7`
- **t13-legacy-negative-controls** — command: `smoke T13 legacy negative-control scripts (preserved)`; red: `raw-token/bridge/OBS-11/backup negative controls exit non-zero`; green: `restored exit 0`
