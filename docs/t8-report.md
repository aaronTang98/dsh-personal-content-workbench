# T8 交付报告：公众号设计 tokens + renderer + HTML gate + preflight（纯函数）

> 分支：`m1/t1-foundation`（T6 修复 `5108284` 之上；T8 首个 commit 为 OBS-07 docs 补丁 `48b8094`，T8 实现/测试/文档 commit 为 `f1d6f2e`；main 已 fast-forward 到 `5108284`，T8 未合并）
> Worktree：`/Users/tanglei/github-blog-workspace/dsh-personal-content-workbench-t1`
> 日期：2026-12-17
> 范围依据：契约 v1.0 §9.2 T8、§5.1/§5.3、§2.3/§12.4、§3.1；QA 测试策略 v1.3。
> 边界：纯函数，无微信 API/凭证/网络/下载/图片处理/多主题/docx/定时器；不接 prepare（T9）；所有测试/CLI 仅 `/tmp` 临时文件；真实 `~/.dsh`/数据/凭证/`vitepress-blog` 未触碰；未 push/未合并 main。

## 1. 实现范围与文件

- `src/host/wechat/design-tokens.js` + `src/host/wechat/themes/default.json`：
  - 仅 1 套主题 `default`（`THEME_IDS=['default']`，主题目录仅 `default.json`，`schema_version:1`；`THEME_ID='default'`）；
  - 校验/安全回退：颜色必须 6 位 hex；正文 `fontSize.body ≥15px`（其余 10–72px）；行高 1–3；间距 0–200px；图片宽度 1–100（数字或 `%` 字符串）→ `imageWidth` 数字；图片圆角 0–32；字体族拒绝 `;{}<>`；`schema_version` 非 1 时回退默认主题；未知主题回退 default；非法值不抛错，逐项回退并产生 `{id,field,message,fallback}` warnings；导出 `validateTokens`/`resolveDesignTokens`/`loadTheme`/`listThemes`/`THEMES`/`DEFAULT_THEME` 等。
- `src/host/wechat/renderer.js`：
  - `markdown-it` + 自定义渲染：标题 h1–h6、段落、引用、有序/无序/嵌套列表、代码块/行内代码、表格、图片、分割线、粗体/斜体/删除线、链接、脚注（`[^id]`/`[^id]: note`，编号按首次引用顺序，文末脚注 section + 回链）；
  - 可见样式全部内联 `style="..."`，不输出 `class` 属性/依赖；固定 tokens 下同输入两次输出逐字节一致；无时间戳/随机；
  - 危险内容清洗：markdown 中 raw script/style/iframe/form/object/embed 等块与 raw HTML 标签/注释、危险 `javascript:`/`vbscript:`/`data:` 链接/图片 scheme 清洗；代码围栏内内容保持转义文本；`html:false` 防 raw HTML 执行；
  - Mermaid/ECharts（含大小写）围栏 → `blocked:true`、`unsupported:[{language,line}]`，输出安全占位 section（`data-pcw-render-blocked="chart"`，不残留围栏/语言字样）；仍可过 HTML 门禁但 preflight `wechat.render.unsupported` 阻断基线；
  - 导出 `renderWechatArticle`（返回 `{html,themeId,tokens,warnings,tokenWarnings,blocked,unsupported,stats}`）、`renderMarkdown`（返回 html 字符串）、`render`；`tokens`/`themeId` 参数兼容直接 tokens 或 `{tokens}`；返回 `stats{headings,sections,links,images,paragraphs,footnotes}` 供 gate 数量对比。
- `src/host/wechat/gate.js`：
  - `checkHtml(html, options?)`（别名 `checkWechatHtml`/`validateHtml`/`validateWechatHtml`；`analyzeHtml`/`countHtmlContent`）：
    - 禁止标签 `div/style/script/iframe/form/object/embed/applet/base/noscript/template`、事件属性 `on*`、`<link>` 外部 stylesheet、`@import`/`url(`/`expression(`/`javascript:`/`position:fixed` 等不安全 style 属性；
    - 正文流元素 `main/article/section/p/h1-6/blockquote/ol/ul/li` 禁止 px 固定宽高（style 的 width/height/min/max px 与 width/height 数值属性）；非流元素（如 img）允许 `max-width:100%;height:auto`；
    - 根容器（首个根元素或 html/body）禁止固定水平居中 margin（`margin: 0 auto`/`margin-left:auto` 等）；
    - 内容数量对比（`sourceCounts`/`sourceHtml`/`sourceMarkdown`/第二参数 sourceHtml 字符串）：标题/章节/链接/图片数量不得少于源 → `content_count_reduced`；
    - 残留围栏（```/~~~、mermaid/echarts 字样）、内部内容（HTML 注释、审稿/SEO 内部标记）、空输出、非 UTF-8 风险（U+FFFD/NUL/孤立代理项）、危险 URL scheme → 各自违规 id；违规含 `{id,ruleId,message,detail?}`；
  - 返回 `{ok,violations,counts,sourceCounts,rulesChecked}`。
- `src/host/wechat/preflight.js`：
  - 纯函数 `preflightWechat(input, options?)`（别名 `runWechatPreflight`/`runPreflight`/`preflight`/`createWechatPreflight`），导出 `buildGateStatus`/`WECHAT_CHECK_IDS`；
  - 输入灵活：`{title, markdown/body, author, digest, channelOverrides/channelTitleOverrides, tokens/themeId, assets, cover, brandName, config, version/article/canonicalJson, versionMissing, html/renderedHtml, sourceCounts, unsupported, imageResults...}`；`version.canonicalJson` 自动解出 title/body/meta；frontmatter author 回退；
  - §5.3 检查项全覆盖与门禁分级：
    - 基线 `export/manual/draft_push` blockers：`meta.title.empty`/`meta.body.empty`、`wechat.assets.unresolved`、`wechat.image.size`（>1MB/不可转）、`wechat.html.gate`、`wechat.render.unsupported`、`wechat.cover.missing`；`meta.version.missing` 在显式 versionMissing/version:null 时 block 全 gate（含 site）；
    - 仅 `draft_push` blockers（对基线仅告警、`gateStatus.export/manual=true`）：`wechat.title.length`（有效标题=已保存合法短标题否则原题；>32 码点触发，32 通过；message 按契约；`detail {currentLength,limit:32,suggestedShortTitle=原题前32码点}`）、`wechat.short_title.invalid`（已保存短标题为空/纯空白/>32/非字符串）、`wechat.author.length`(>16)、`wechat.digest.length`(>120)、`wechat.content.chars`(≥20000 渲染后 HTML 字符数)、`wechat.content.bytes`(≥1048576 UTF-8 字节)；
    - warn（不阻断）：`wechat.alt.empty`、`wechat.external_links`（http(s) 外链，mp.weixin.qq.com 除外）、`wechat.brand.missing`（空/占位“账号名”）；
    - info：`wechat.draft.capability`；
  - `cover` 状态（`cover: true`/`{ok:true}`/`{width:900,height:383|900}`/`hasCover`/`coverAvailable` 等；缺省/无效/尺寸错=missing）；`assets` 状态（`unresolved/failed/errors/oversized/images[{ok,resolved,sizeBytes,compressedSizeBytes,formatSupported}]` 等；另对 Markdown/HTML 空图/危险 scheme 纯语法级 `assets.unresolved`）；
  - 返回 `{checks,gateStatus:{export,manual,draft_push},rendered:{html,blocked,unsupported,stats,themeId,tokens,warnings},html,unsupported,tokenWarnings,themeId,sourceCounts,gateResult,assets,cover}`；`gateStatus(gate)=!checks.some(severity=block && blocks.includes(gate))`；确定性、无文件/网络/子进程副作用。
- `scripts/check-wechat-html.mjs`：CLI 接入 gate/renderer；`node scripts/check-wechat-html.mjs <file.html> [--source <md>] [--source-counts <json>] [--source-html <file>]`；退出码 0 通过 / 1 违规 / 2 用法或读文件错误；非法 UTF-8 字节→ violation `invalid_utf8` exit 1；输出 JSON `{ok,file,violations,counts,sourceCounts?,rulesChecked}`；仅依赖 `node:fs` 与同插件相对模块，不依赖其它插件/运行服务。
- `scripts/check-independence.mjs`：源码 import 允许列表补入已白名单运行时依赖 `markdown-it`/`@resvg/resvg-js`/`sharp`（与 package.json ALLOWED_RUNTIME_DEPS 对齐，T8 renderer 使用 markdown-it 所需；无新增依赖）。
- `test/fixtures/wechat/`：正面 `article-positive.md`/`article-positive.html` 与坏 HTML（div/style-tag/style-attr/script/event-attr/iframe/form/external-stylesheet/fixed-dimension/root-centered/residual-fence/empty/internal/counts）。
- 测试：`test/unit/wechat-design-tokens.test.mjs`、`wechat-renderer.test.mjs`、`wechat-gate.test.mjs`、`wechat-preflight.test.mjs`、`test/contract/t8-wechat-contract.test.mjs`。

## 2. 验收对应

- tokens：主题数量=1（目录仅 default.json）+ schema_version=1；颜色/正文≥15px/间距/图片宽度/字体族非法值安全回退+warnings 且不崩；部分覆盖合法保留；未知主题/schema 2 回退；测试 2 条。
- renderer：覆盖标题/引用/列表/代码块/表格/图片/分割线/强调/链接/脚注；两次输出逐字节一致；内联 style、无 class；危险标签/属性/URL 清洗、代码围栏转义；Mermaid/ECharts 围栏 marked blocked/unsupported 且占位可过 gate；测试 3 条。
- gate：正面 fixture + source counts 通过；每个坏 fixture 单测红并命中对应规则（div/style-tag/style-attr/script/on*/iframe/form/外部样式/固定 px 尺寸/根居中 margin/数量减少/残留围栏/空输出/内部内容）；UTF-8 风险（U+FFFD/NUL/孤立代理/CLI 非法字节）；安全 style 允许、非流元素允许；CLI exit 0/1/2 与 `--source` 数量对比；测试 2 条。
- preflight：检查项 id/severity/blocks 全覆盖；基线 blockers 阻断 export/manual/draft_push；API 限制仅阻断 draft_push 且对基线 export/manual=true；53 字 Orca 标题基线仅告警（message/detail/suggestedShortTitle 前 32 码点），32/33、16/17、120/121、19999/20000 chars、1048575/1048576 bytes 全部边界；短标题合法→draft_push 通过、空/空白/33 码点→`short_title.invalid`；缺封面/坏图/图片>1MB/HTML 门禁/不支持渲染阻断基线；空 alt/外链/brand 缺失 warn、draft capability info；错误 tokens 不崩且 warning 呈现；纯函数确定性 + fetch 禁用仍工作；测试 3 条。
- 负控（`/tmp/pcw-t8-negative-controls.log`，均红后还原）：
  1. 放宽 gate 允许 `<div>` → gate 单测红（bad-div 不再命中，fail 2，exit 1）；还原后绿；
  2. 去掉 title 长度边界判断（`if (false && draftLength > 32)`）→ preflight/契约测试红（fail 2，exit 1）；还原后绿；
  3. 把 API 限制 `wechat.title.length` 改为阻断基线 `export/manual/draft_push` → 53 字标题基线测试红（fail 2，exit 1）；还原后绿。

## 3. 验证（T8 实现 commit 之上）

- 新增测试 12 条：unit 10（tokens 2 + renderer 3 + gate 2 + preflight 3）、contract 2（`t8-wechat-contract.test.mjs`）。（安全修复后累计 T8 测试 15 条：unit 13 + contract 2，见 §5。）
- 全量 `npm test` exit 0：unit **107/107** + contract **11/11** + integration **21/21** + security **4/4** = **143/143**（T8 首次交付；安全修复后最终 146/146 见 §5）；suite-guard 通过；日志 `/tmp/pcw-t8-final-npmtest.log`。
- 嵌入 Node 24.22.3 全量 **143/143** exit 0；日志 `/tmp/pcw-t8-final-node24.log`。
- `npm run probe:dsh`：ok=true；`buildRepeatable/distMatchesBuild/dirNameIndependent=true`；dist 仍 `9b4225ab9f5a08b4c98afbb619de6bafc5d679be06379f69e904f20cc9059774`（T8 未改 client）；日志 `/tmp/pcw-t8-final-probe.log`。
- `node scripts/check-independence.mjs`：62 files，0 违规（`/tmp/pcw-t8-final-indep.json`）；`node scripts/secret-scan.mjs`：62 files，0 hits（`/tmp/pcw-t8-final-secret-scan.log`）。
- CLI：`npm run check:wechat-html -- test/fixtures/wechat/article-positive.html` exit 0（`/tmp/pcw-t8-final-cli-positive.log`）；bad-div exit 1（`/tmp/pcw-t8-final-cli-bad.log`）；unit gate 测试覆盖 usage/missing exit 2、非法 UTF-8 exit 1、`--source` 数量减少 exit 1。
- OBS-07：T8 首个 commit `48b8094` 重放 t1–t4 报告的 T6/T7 131 状态补丁；T8 文档提交同步最新 143 状态（见各报告追加段）。
- 边界：真实 `~/.dsh/personal-content-workbench` 前后不存在；真实 profile/凭证未变；`vitepress-blog` git 干净；main 已由 sa fast-forward 到 T6 修复 `5108284`（T8 分支未合并 main、未 push）；无 `/tmp/pcw-test-*` 残留。

## 4. 偏差/风险与后续（T9 交接）

1. T8 为纯函数阶段，未接 `prepare`/adapter/路由/`content_*` 工具（T9 接线）；现有 wechat adapter 仍是 T5 stub（preflight 旧 stub 逻辑保留），T9 将替换为 `preflightWechat`/renderer/cover/export 并接 `wechat.prepare`。
2. `preflightWechat` 输入采用显式状态字段：`cover` 缺省视为 missing（T9 传实际封面校验结果）；`assets` 仅按传入结果与纯语法级坏图引用判定（T9 传资产下载/压缩结果）。T9 需将 assets/cover 结果按本报告字段传入。
3. HTML gate 允许安全的**内联 style 属性**（renderer 可见样式内联要求）；禁止 `<style>` 标签与不安全 style 属性（url/@import/expression/javascript/position:fixed），且对每个元素的**每一个** style 属性校验、重复 style 属性判 `duplicate_style_attr`；renderer 所有动态 style 属性值统一 `escapeAttr` 转义；`fontFamily` 使用严格白名单校验（字母/数字/空白/逗号/单引号/连字符/下划线/点；拒绝双引号/反斜杠/换行/冒号/分号/括号/等号/尖括号/反引号）。此解释与契约 §5.1/§12.4（安全内联 style）一致。
4. 数量不减少对比需要源计数（`sourceCounts`/`sourceHtml`/`sourceMarkdown` 或 CLI `--source`）；无源信息时 gate 仅做结构与规则检查。T9/preflight 已自动传 renderer stats。
5. 主题/封面模板：T8 仅 `themes/default.json`（唯一）；封面模板 `templates/cover/default.svg` 按 DAG 属 T9（当前未创建，T9 实现并断言数量=1）。
6. `check-independence.mjs` import 允许列表补齐运行时白名单依赖；未新增 package.json 依赖；`markdown-it` 已在 T1 白名单依赖中。
7. 未实现/不涉及：微信 API/token/凭证/网络/图片下载/封面/导出/多主题/docx/定时器/内嵌 AI；T9 再做 assets/cover/export/复制页/prepare staging 接线。

## 5. T8 评审安全修复（2026-12-17）

- sa 独立探针发现阻塞缺陷：`fontFamily` token 可逃逸 style 属性（`"` 注入 `onmouseover`/重复 style `background:url(javascript:...)`），且 gate 只校验首个 style 属性 → 绕过全部门禁。已修复：
  1) `design-tokens.js` `SAFE_FONT_FAMILY = /^[\p{L}\p{N} ,'_.-]{1,300}$/u`（拒绝双引号、反斜杠、控制符/换行、冒号、分号、括号、等号、尖括号、反引号；空白串拒绝）；非法值 → `tokens.font_family.invalid` warning + 回退 default；默认字体族与合法自定义字体族通过；其它 token 只有 hex/数字/受控字符串，不可注入。
  2) `renderer.js` 对全部 29 处动态 style 属性值统一 `style="${escapeAttr(...)}"`（root/heading/p/list/table/code/img/footnote/link/strong/em/del/hr/sup 等），默认 tokens 输出与 `test/fixtures/wechat/article-positive.html` 逐字节一致。
  3) `gate.js` 遍历每个元素的每一个 style 属性执行 `hasUnsafeStyle`、流元素 px 固定宽高、根居中检查；新增 `duplicate_style_attr`（加入 `GATE_RULES`）；手写重复 style 属性/第二 style 属性注入均红，正常单一安全内联 style 仍通过。
  4) 回归测试：新增 renderer security、preflight security、preflight HTML injection 三条顶层测试并追加 tokens/gate 断言（恶意 fontFamily 变体 `" style="...url(javascript...)`、`" onmouseover=...`、反斜杠/换行/分号/括号/冒号/等号/尖括号/反引号/空白 → warning + default 回退；渲染/预检 HTML 无 on*/重复 style/url(javascript)；preflight `tokenWarnings` 含 invalid 且三 gate 均 true；fixture `bad-duplicate-style.html`/`bad-style-injection.html`；renderer 静态断言所有动态 style 均 escapeAttr；正例 fixture 字节一致）。
  5) gate 额外加固：style 值内原始/实体解码后的引号、尖括号、控制符或 on*= 文本也判 `forbidden_style_attr`（`bad-style-injection.html` 与手写单引号 style 注入样例必红）；覆盖旧漏洞渲染串（重复 style + url(javascript)）与 preflight 恶意 HTML 基线 gate false。
  6) 负控 `/tmp/pcw-t8fix-negative-controls.log`（均红后还原）：恢复旧宽松 fontFamily regex → tokens/renderer/preflight 安全测试红（fail 3）；去掉 renderer style 转义 → renderer 安全测试红（fail 1）；gate 只查首个 style 属性 → gate 测试红（fail 2）；gate 不判重复 style 属性 → gate 测试红（fail 2）；还原后 T8 15/15 绿。
  7) 修复后全量：`npm test` **146/146**（unit 110 + contract 11 + integration 21 + security 4；suite-guard false/false/unchanged；`/tmp/pcw-t8fix3-npmtest.log`）；Node24 **146/146**（`/tmp/pcw-t8fix3-node24.log`）；probe 全 true（dist 仍 `9b4225ab…`；`/tmp/pcw-t8fix3-probe.log`）；independence 62/0（`/tmp/pcw-t8fix3-indep.json`）；secret-scan 62/0（`/tmp/pcw-t8fix3-secret-scan.log`）；CLI 正例 exit 0（`/tmp/pcw-t8fix3-cli-positive.log`）、bad-duplicate-style exit 1（`/tmp/pcw-t8fix3-cli-bad-duplicate.log`）、bad-style-injection exit 1（`/tmp/pcw-t8fix3-cli-bad-injection.log`）。T8 安全修复/加固 commit 见交付消息。
- 残留 P3（不阻塞，按 sa 备注后续处理）：gate 对正文自然出现 mermaid/echarts 单词会误报 residual_fence，后续可限定为围栏/占位上下文。

## 6. BUG-20261217-06 修复（P2，2026-12-17；最终以本节为准）

- QA 独立发现 / CEO 裁定必须本轮修复：gate 文本启发式误报——(1) 正文普通叙述含 `Mermaid`/`ECharts` 单词被 `residual_fence`；(2) 正文普通叙述含「审稿意见/审稿记录/内部审稿/SEO 报告」被 `internal_content`；(3) Markdown 代码块内展示 ```` ```mermaid ```` 围栏示例（renderer 已转义进 `<pre><code>`）仍被 `residual_fence`；导致 preflight `wechat.html.gate` 阻断三 gate。
- 修复（`src/host/wechat/gate.js`）：`residual_fence` 仅检查移除 `<pre>...</pre>`/`<code>...</code>` 之后的剩余 HTML 中真正未转义的残留 Markdown 围栏（裸 ```/~~~）或围栏语言标记（`language-mermaid`/`lang-echarts`/`data-language="mermaid"` 等）；**删除全文 `\b(?:mermaid|echarts)\b` 单词扫描**（图表围栏由 renderer 安全占位 + preflight `wechat.render.unsupported` 阻断）；`internal_content` 仅检测 HTML 注释 `<!-- -->`、`data-pcw-internal`（及 `data-internal`）等明确内部标记，**删除普通正文「审稿意见/审稿记录/内部审稿/SEO 报告」全文匹配**。
- Fixtures 更新：`bad-residual-fence.html` 改为 `<pre>/<code>` 之外的裸 ```mermaid 残留；`bad-internal.html` 改为 `<section data-pcw-internal="1">` 明确内部标记；正例 `article-positive` 仍通过；原 23 类坏例（div/style/style 注入/script/on*/iframe/form/外部样式/固定 px/根居中/数量减少/残留围栏/空输出/内部标记/UTF-8 等）仍全部红。
- 新增回归测试：`wechat-gate.test.mjs` BUG-06 用例（3 类正例 + 真实残留围栏/语言标记/内部注释/data-pcw-internal 负例）；`wechat-preflight.test.mjs` BUG-06 用例（3 类正例在有效 cover/title/body 下 `gateStatus` export/manual/draft_push 全 true 且无 `wechat.html.gate` block；真实残留/内部标记仍阻断基线）。
- 负控 `/tmp/pcw-t8-bug06-negative-controls.log`（均红后还原，最终 17/17 绿）：① 恢复全文 mermaid/echarts 单词扫描 → 正例测试红（fail 2）；② 去掉 `<pre>/<code>` 排除 → 代码块围栏样例正例红（fail 2）；③ 恢复正文「审稿意见/SEO 报告」扫描 → 正例红（fail 2）；④ 禁用真实残留围栏检测 → 负例红（fail 3）；⑤ 禁用内部标记检测 → 负例红（fail 3）。
- 最终验证（干净新 HEAD）：T8 测试累计 17 条（unit 15 + contract 2）；全量 `npm test` **148/148**（unit 112 + contract 11 + integration 21 + security 4；suite-guard false/false/unchanged；`/tmp/pcw-t8bug06-npmtest.log`）；嵌入 Node24 **148/148**（`/tmp/pcw-t8bug06-node24.log`）；probe 全 true（dist 仍 `9b4225ab9f5a08b4c98afbb619de6bafc5d679be06379f69e904f20cc9059774`/61633 B；`/tmp/pcw-t8bug06-probe.log`）；independence 62/0（`/tmp/pcw-t8bug06-indep.json`）；secret-scan 62/0（`/tmp/pcw-t8bug06-secret-scan.log`）；CLI 正例 exit 0（`/tmp/pcw-t8bug06-cli-positive.log`），坏例 bad-div/bad-duplicate-style/bad-style-injection/bad-residual-fence/bad-internal 均 exit 1（`/tmp/pcw-t8bug06-cli-*.log`）。
- BUG-20261217-06 修复 commit 见交付消息；T7/Client 源树未改，main 仍 5108284，未 push/未合并；真实 prod 不存在/profile 凭证未变/vitepress clean。

## 7. OBS-08 修复（P3 测试盲区，2026-12-17；最终以本节为准）

- QA 提出 OBS-08：renderer 的 `escapeAttr` 若主体改为直接 `String(value)`，原有 T8 单测仍全绿（只静态断言调用处包裹 escapeAttr + token 校验，未直接动态断言转义结果）。
- 修复/回归：新增 `test/unit/wechat-renderer.test.mjs` OBS-08 顶层测试——直接渲染带双引号 `alt`（`![图 "带引号"](...)`）、带引号图片 `title`、带引号链接 `title`、以及 `alt` 内含 `" onerror=alert` 文本：断言输出含 `&quot;` 转义（`alt="图 &quot;带引号&quot;"`、`title="图片标题 &quot;引号&quot;"`、`title="链接标题 &quot;引号&quot;"`）、无原始引号逃逸/属性闭合（`alt="图 "` 不出现）、无新增 `onerror=` 属性、每个标签属性双引号数成对闭合、且 `checkHtml` 通过；同时保留原 renderer 安全测试的静态调用断言作为纵深防御。
- 负控 `/tmp/pcw-t8-obs08-negative-control.log`：将 `renderer.js` 的 `escapeAttr` 改为直接 `String(value ?? '')` → OBS-08 动态测试红（fail 1，exit 1）；还原后 T8 18/18 绿（exit 0）。
- 最终验证（干净 HEAD，含 BUG-06/safety/OBS-08）：T8 测试累计 18 条（unit 16 + contract 2）；全量 `npm test` **149/149**（unit 113 + contract 11 + integration 21 + security 4；suite-guard false/false/unchanged；`/tmp/pcw-t8-obs08-npmtest.log`）；嵌入 Node24 **149/149**（`/tmp/pcw-t8-obs08-node24.log`）；probe 全 true（dist 仍 `9b4225ab9f5a08b4c98afbb619de6bafc5d679be06379f69e904f20cc9059774`/61633 B；`/tmp/pcw-t8-obs08-probe.log`）；independence 62/0（`/tmp/pcw-t8-obs08-indep.json`）；secret-scan 62/0（`/tmp/pcw-t8-obs08-secret-scan.log`）；CLI 正例 exit 0（`/tmp/pcw-t8-obs08-cli-positive.log`）、bad-residual-fence/bad-internal exit 1（`/tmp/pcw-t8-obs08-cli-bad-*.log`）。
- OBS-08 修复 commit 见交付消息；T7/Client 源树未改，main 仍 5108284，未 push/未合并；真实 prod 不存在/profile 凭证未变/vitepress clean/worktree 干净。

## T9 后续状态（2026-12-17）

- T9 公众号本地基线 assets/cover/export/复制页 + prepare 接线已完成（在 T8 最终 HEAD `0191e93` 之上新增 commits；T7/Client 仅在复制页组件/dist 变更，无回退 T8 功能；未 push/未合并 main，main 仍 `0191e93`）。
- 交付：`src/host/wechat/{assets.js,cover.js,export.js}`、`templates/cover/default.svg`、`src/host/channels/wechat/adapter.js`（canDraft=false/secretKeys=[]/publish 抛 capability_unavailable/health note）、`/prepare`+`content_prepare_channel`+`mark-published` wechat resolveAssets 预检接线、Client `WechatCopyPage`/PublishRun 导出+复制页数据接入、fixtures（small/large/article-assets）、5 个 T9 测试文件；报告 `docs/t9-report.md`。
- 最新全量（T9 HEAD）：`npm test` **176/176**（unit 124 + contract 15 + integration 33 + security 4；suite-guard false/false/unchanged；`/tmp/pcw-t9-final-npmtest.log`）；Node24 176/176；probe 全 true + dirNameIndependent/distMatchesBuild（dist sha `35f43e1e…`/68454 B）；independence 70/0；secret-scan 70/0；T9 负控 `/tmp/pcw-t9-negative-controls.log`（去图片压缩/输出 docx/canDraft=true 均红还原绿）；T9 测试 15 条；真实 prod 不存在、profile/凭证未变、vitepress 干净；无微信 API/凭证/网络（注入图片 fetch 除外）/定时器/docx。等 sa 评审 + qa 独立验证 + CEO 放行 T10。

## T10 后续状态（2026-12-17）

- T10 站点渠道真实适配器已完成（基于 T9 最终 `1b788bd` 新增 commits；未 push/未合并 main；T11+ 冻结）：`src/host/channels/site-vitepress/adapter.js`（临时 clone 预览真实仓库零变更、Gate A 真仓 sync/build + 最小 env/YUQUE_TOKEN/超时/失败不重试、Gate B deploy 注入 fake runner + ls-remote deploy_sha + verify/health 只读、yuque_sync:false 保护）；`docs/t10-report.md`。
- T10 测试 5 条（integration 2 + contract 1）；最新全量 npm test **176/176**（unit123+contract13+integration27+security4；`/tmp/pcw-t10-final-npmtest3.log`）；Node24 176/176；probe 全 true（dist 不变 35f43e1e…/68454 B）；independence/secret-scan 70/0；T10 负控 `/tmp/pcw-t10-negative-controls.log` 5 项均红还原绿；真实 vitepress-blog 零改动、真实环境零触碰。

## T11/T12 后续状态（2026-12-17）

- T11 手工渠道 manual-export（jianshu/generic 真实适配器+每渠道导出包 md/html/meta/images/copy-checklist、图片资产门禁、mark-published 回填校验/幂等/事件、任务/链接/stale 回归）与 T12（18 个 content_* 工具全量接线核对、Client AI 辅助入口/修订任务看板/外部链接 UI/手工导出与回填 UI、dist 重建 sha `405e4d66…`/88996 B）已完成，基于 T10 最终 `aae494d` 新增 T11/T12 commits；未 push/未合并 main，T13 冻结。
- 最新全量 npm test **176/176**（unit124+contract15+integration33+security4；`/tmp/pcw-t11t12-npmtest.log`）；Node24 176/176；probe 全 true+distMatchesBuild/dirNameIndependent；independence/secret-scan 70/0；T11 负控 `/tmp/pcw-t11-negative-controls.log` 3 项红还原绿；T5/T7/T9/T10 回归保持；真实环境零触碰；报告 `docs/t11-report.md`、`docs/t12-report.md`。

## T13 后续状态（2026-12-17）

- T13 M7（E2E 演练支持/备份恢复复查/安全扫描/打包文档/AC 证据矩阵）已完成，基于 T11/T12 最终 `b83ffc5` 新增 T13 commit；未 push/未合并 main，真实环境零触碰，未执行真实 deploy/push/真实语雀写。交付：`test/integration/t13-e2e.test.mjs`（`npm run test:e2e`，选题导入→refresh→预检→站点预览/Gate A/Gate B fake deploy/verify→公众号导出→手工导出+回填→修订 stale+revise→Orca 53 字 fixture）、`test/integration/t13-backup-e2e.test.mjs`、`test/contract/t13-package-contract.test.mjs`、`test/fixtures/e2e/orca-article.md`；`README.md` 完整文档+L4 runbook；`docs/acceptance-matrix.md` AC-1..AC-12；`docs/t13-report.md`。
- 最新全量 npm test **176/176**（unit124+contract15+integration33+security4；suite-guard false/false/unchanged；`/tmp/pcw-t13-npmtest.log`）；Node24 176/176；probe 全 true+distMatchesBuild（dist 405e4d66…/88996 B 不变）；independence/secret-scan 70/0；T13 负控 `/tmp/pcw-t13-negative-controls.log` 3 项红还原绿；npm pack dry-run 189 files 含 dist/docs/icon/cordis/README（`/tmp/pcw-t13-pack.json`）；T5/T7/T9/T10/T11/T12 回归保持。等 sa 评审 + qa 独立验证 → Phase 1 最终验收（qa 准出 + owner 确认）。
