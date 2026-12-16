# T9 交付报告：公众号 assets/cover/export/复制页 + prepare 接线（M4-b）

> 分支：`m1/t1-foundation`（基于 T8 最终 HEAD `0191e93` 新增 T9 commits；T10+ 冻结）
> Worktree：`/Users/tanglei/github-blog-workspace/dsh-personal-content-workbench-t1`
> 日期：2026-12-17
> 范围依据：契约 v1.0 §9.2 T9、§5.1–§5.4、§3.2（/prepare）、§2.3/§12.4、PRD AC-5/P2。
> 边界：/tmp 临时目录 + fake home；真实 `~/.dsh`/profile/数据/凭证未触碰；`vitepress-blog` 只读未改；不调用真实微信公众号 API/不触网（图片下载仅注入 fetch 测试/生产图片源）；不执行真实 deploy；未 push/未合并 main；无 docx。

## 1. 实现范围与文件

- `src/host/wechat/assets.js`：
  - 四类图源解析：`cdn.nlark.com`（及 `*.nlark.com`）、jsDelivr（`cdn.jsdelivr.net`/`fastly`/`gcore`）、博客根相对 `/images/...`（优先 `<blogRepoDir>/public/...` 再 `<blogRepoDir>/...`）、本地相对路径/`image_store/...`（`blogRepoDir`/`imageStoreDir`/同级 `image_store`）；路径越界校验；非法 scheme/不支持 host → unresolved；远程仅 GET + AbortSignal 超时；
  - `sharp` 压缩/转码：小 jpg/png 保持 ≤1MB 原样；>1MB 或 webp/gif 等转码（PNG/JPEG、质量/尺寸渐进）至 ≤1MB；仍超 1MB 或不可转 → `oversized`（preflight `wechat.image.size`）；解码失败 → `unresolved`（`wechat.assets.unresolved`）；缓存命名 `<sha256>.<ext>`（写入 `<dataDir>/cache/wechat-images/`，导出成功后写缓存）；
  - `nameExportImages` 生成有序 `001-<hash8>.<ext>`/`images/...`；`rewriteMarkdownImages`/`rewriteHtmlImages` 把图片引用改为本地相对路径（输出正文/HTML 不留外链图片）；`inspectWechatAssets` 纯预检（默认不触网、本地只读校验；显式 allowNetwork 供 prepare/mark-published 解析远程）。
- `src/host/wechat/templates/cover/default.svg`（唯一 1 套封面模板）+ `src/host/wechat/cover.js`：
  - 输出 2.35:1（900×383）与 1:1（900×900）PNG（`@resvg/resvg-js`），可被 sharp 解析尺寸；同输入同生成时间/参数 SHA-256 与字节一致；
  - 标题空→占位“（无标题）”、超长中英混排确定性按宽度折行（最多 3 行，末行省略号）；副标题取 `channelOverrides.wechat.subtitle` 或摘要前 60 码点并去 Markdown 标记；品牌行 `{brand} · {YYYY.MM}`（缺品牌用“公众号”+warn；支持 `brandLineTemplate`）；
  - 中文字体显式候选（PingFang/STHeiti/Songti/Noto 等）；注入 `fontPath`/`fontPaths` 不存在或默认候选均缺失 → 明确错误 `中文字体缺失…`（internal）；封面生成失败在 preflight/export 映射为 `wechat.cover.missing` blocker。
- `src/host/wechat/export.js`：
  - `prepareWechatExport`：解析 canonical/version/frontmatter meta（author/description/date）；在 `<exportDir>/wechat/.staging-*` 一次性 staging 中解析图片、压缩、重写图片引用、渲染内联 HTML、生成双封面、构建完整 `article.html`（`<title>`+正文，默认原题/显式 `useShortTitle` 时短标题）、`article.md`（图片指向本地 `images/`）、`meta.json`、`README.txt`（图片顺序清单+人工发布步骤+说明）、`images/` 有序文件；预检（目标 `export` gate）在提交前执行；基线 blocker 时 `preflight_failed` 抛错、staging 清理、不写目标目录/不登记 artifacts；
  - 原子替换 `<exportDir>/wechat/<YYYY-MM-DD>-<slug>/`：旧目录临时备份→rename→删备份；重复导出覆盖更新 `meta.json`；成功后写 `<dataDir>/cache/wechat-images/<sha256>.<ext>`；
  - `meta.json` 必含字段：`title`（原题）、`shortTitle`（合法已保存短标题否则 null）、`effectiveTitle`（默认原题；仅显式 `useShortTitle:true` 时短标题）、`author`、`digest`、`sourceUrl`、`externalLinks`、`contentHash`、`themeId`、`tokensVersion`、`generatedAt`、`images`（有序：order/originalUrl/localName/width/height/bytes/compressedBytes/mime/ext/sha256/cacheFileName）、`preflight`（blockers/warnings/gateStatus/checks）、`channelId:'wechat'`、articleId/versionId/slug/date/useShortTitle/covers hash；无任何凭证/密钥；无 `.docx`；
  - `buildCopyPageData`（返回复制页数据）：`{title,shortTitle,effectiveTitle,html(内联 HTML+图片 dataURL),markdown(本地图片路径),plainText,images(有序 dataURL),phoneWidth:375,themeId,tokens,warnings}`；由同一渲染产物生成，默认原题不静默替换；`prepare` job result `summary.copyPage` 暴露。
  - `createWechatAdapter`（`src/host/channels/wechat/adapter.js`）：`preflight` 组合 assets/cover/`preflightWechat`（合并 canonical+frontmatter meta；`options.resolveAssets` 时解析远程资产；缺封面/字体错误→cover.missing blocker）；`prepare` 调用 export pipeline 返回 artifacts（`wechat_html`、`wechat_export`）与 summary（exportDir/files/imageCount/covers/copyPage/preflight 摘要）；能力静态 `tier:'export', canDraft:false, canPublish:false, canUpdate:false, draftPushImplemented:false, verifiedAt:null, note:'仅导出（草稿推送后置）'`、`secretKeys: []`、`publish()` 抛 `capability_unavailable`、`healthCheck` 含 note「仅导出（草稿推送后置）」且不触网；无微信 API/凭证/定时器。
  - 接线：`app.js` 将 `clock/fetchImpl/dirs` 传入默认适配器；`routes/index.js`（`/prepare`）与 `tools.js`（`content_prepare_channel`）对 wechat 预检传 `resolveAssets:true`（失败 422 `preflight_failed`，不建 job/产物）；`routes/publications.js` `mark-published` 对 wechat 预检传 `resolveAssets:true`（坏图 422 不建 publication）；`/articles/:id/preflight` 保持纯检查不触网；
  - T8 兼容调整：`renderer.js` 剥离开头 YAML frontmatter（不渲染为正文）；`preflight.js` 正文空判定按剥离 frontmatter 后的正文，且 `assets.unresolved/oversized` 直接识别资产结果数组。
- `src/client/components/WechatCopyPage.jsx` + `src/client/pages/PublishRun.jsx`：公众号“生成公众号导出包”按钮触发 `/prepare` 并轮询 job，读取 `summary.copyPage` 渲染手机宽 375 预览（内联 HTML + dataURL 图片）、复制富文本/复制 Markdown、已保存短标题显式切换（默认原题）；无 iframe、无凭证输入、无草稿推送按钮；`dist/client.js` 重建 sha256 `35f43e1e7bb9b3992e53e7d42a577879b58482c75a2c96b663f14414c524df9b`（68454 B，动态 id/目录名无关/probe 一致）。
- `test/fixtures/wechat/images/small.png`（281 B）、`large.png`（1,558,502 B >1MB 噪声图）、`test/fixtures/wechat/article-assets.md`（四类 URL 样例）。
- 测试：`test/unit/wechat-assets.test.mjs`（2）、`wechat-cover.test.mjs`（2）、`wechat-export.test.mjs`（2）、`test/integration/t9-wechat-prepare.test.mjs`（3）、`test/contract/t9-wechat-contract.test.mjs`（1）。

## 2. 验收对应

- assets：四来源解析/缓存命名/压缩（`large.png` 1.5MB→≤1MB）/失败 404/本地缺失/不支持 URL/超大/坏图；纯 inspect 不触网；重写后 Markdown/HTML 无外链图片；单元测试 2 条 + 集成远程 404/本地断点图 422。
- cover：模板数量=1；双尺寸 PNG sharp 解析 900×383/900×900；同输入同 hash；空/超长中英混排不崩截断确定；品牌缺失占位+warning；字体注入缺失明确错误；单元 2 条。
- export：`prepare` 生成 `<exportDir>/wechat/<date>-<slug>/` 5 必备项；meta 字段齐；图片本地存在；README 图片顺序清单+发布步骤；重复导出覆盖更新；无 `.docx`；复制页数据（内联 HTML+dataURL+Markdown+纯文本+phoneWidth 375）；53 字标题基线导出成功且原题在 article.html/meta 完整保留（`draft_push=false` 仅警告）；短标题保存/默认原题/显式 `useShortTitle`；API 限制（author>16/digest>120）仅阻断 draft_push、基线导出成功；基线 blockers（空标题/空正文/mermaid 不支持/缺本地图/远程 404/缺封面字体）在 prepare/mark-published 422 `preflight_failed` 且不建 job/artifact/export/publication、staging 清理；导出包无密钥/凭证；集成+单元覆盖。
- 集成 AC-5：真实 host 53 字 Orca 标题 preflight（export/manual=true、draft_push=false、title check block blocks draft_push、detail.suggestedShortTitle 前 32 码点）、prepare job succeeded/artifacts/export package/copyPage、mark-published 成功；短标题空/空白/33→400 details.field、合法保存后 preflight draft_push 三门通过、默认导出保留原题、显式短标题生效；`content_prepare_channel` 触发 `wechat.prepare` 并收结果。
- 负控（`/tmp/pcw-t9-negative-controls.log`，均红后还原）：
  1. 去掉图片压缩/转码（`needsReencode=false`）→ assets/export 测试红（fail 2，exit 1）；
  2. 导出 `article.docx` → export + T9 静态契约红（fail 2，exit 1）；
  3. `canDraft=true` → 适配器能力集成/契约红（fail 2，exit 1）；
  还原后 T8+T9 测试 28/28 绿。
- 静态契约：assets/cover/export/adapter/client 复制页无微信 API/access_token/appSecret/网络 fetch/child_process/定时器/外部导出脚本/`.docx`；1 主题+1 封面模板；fixture 校验；复制页无 iframe/凭证输入。

## 3. 验证（T9 HEAD）

- 新增 T9 测试 10 条（unit 6 + integration 3 + contract 1）。
- 全量 `npm test` exit 0：unit **119/119** + contract **12/12** + integration **24/24** + security **4/4** = **159/159**；suite-guard `{"ok":true,"existsBefore":false,"existsAfter":false,"unchanged":true,...}`；日志 `/tmp/pcw-t9-final-npmtest.log`。
- 嵌入 Node 24.22.3 全量 **159/159** exit 0；日志 `/tmp/pcw-t9-final-node24.log`。
- `npm run probe:dsh`：ok=true；`buildRepeatable/distMatchesBuild/dirNameIndependent=true`；dist sha256 `35f43e1e7bb9b3992e53e7d42a577879b58482c75a2c96b663f14414c524df9b`（68454 B）；日志 `/tmp/pcw-t9-final-probe.log`。
- `node scripts/check-independence.mjs`：67 files，0 违规（`/tmp/pcw-t9-final-indep.json`）；`node scripts/secret-scan.mjs`：67 files，0 hits（`/tmp/pcw-t9-final-secret-scan.log`）。
- 边界：真实 `~/.dsh/personal-content-workbench` 前后不存在；真实 profile/凭证未变；`vitepress-blog` git 干净；main 仍 `0191e93`（T8 最终对象，T9 未合并）；分支未 push；无 `/tmp/pcw-test-*` 残留；未调用真实微信 API/未真实 deploy。
- 回归说明：T7 集成测试的 mock fetch 更新为对 `cdn.nlark.com` 图片返回 PNG（T9 后 mark-published 人工门禁会解析远程图；同一断言验证 Yuque token 不泄漏到图片请求）；T5 默认 wechat 适配器旧用例全部保持通过（T9 适配器 preflight 对无图/短标题/53 字基线行为与契约一致）。
- 文档同步：`docs/t9-report.md` + 相关报告追加 T9 状态/159 测试数/HEAD；OBS-07/08 均已在 T8 闭环。

## 4. 偏差/风险与 T10 交接

1. `/prepare` 与 `mark-published` 的 wechat 预检会用注入 fetch 解析远程图片（以在 422 前发现坏图）；`/preflight` 本身仍纯检查不触网（本地文件只读、远程仅来源/语法检查，远程断点图在 prepare/mark-published 阶段阻断）。契约 §5.3 的纯预检语义保持不变。
2. renderer/export 会剥离开头 YAML frontmatter（避免把 frontmatter 渲染进公众号正文/导出 MD）；meta 仍从 canonical + frontmatter 合并读取 author/description/date。
3. 封面字体默认使用系统候选（本机 STHeiti 可用）；缺失/注入无效路径给出明确错误并映射 `wechat.cover.missing`；测试通过 `fontPath(s)` 注入测缺失。
4. 图片压缩对极端不可压缩图像可能返回 `wechat.image.size` blocker（而不是无限降质）；当前真实 >1MB fixture 可压至 ≤1MB。
5. T9 未实现/不涉及：微信 API/token/素材上传/草稿推送/群发/凭证入口、定时器、运维看板、内嵌 AI、多主题/多封面模板、docx；真实 deploy 未执行；T10（站点真实执行器/健康检查/verify/YUQUE_TOKEN 子进程 env 等）按 DAG 等放行。

## 5. T9 评审修复（2026-12-17；最终以本节为准；修复 commit `086d544`）

sa 对 `fec91a8` 评审发现 3 项必修问题，已修复并提交（`086d544`，父 `fec91a8`）：

1. **reference-style 图片未本地化（P2）**：`![图][img]` + `[img]: https://cdn.nlark.com/...` 先前未被提取/重写/预检。修复：`assets.extractImageRefs/extractImageUrls` 改用 markdown-it token 解析（覆盖 inline/reference/collapsed/shortcut）并保留 malformed/empty inline 与 reference 定义回退（含 markdown-it 拒绝的危险 URL 如 `javascript:`）；`rewriteMarkdownImages` 同时重写 inline 与 reference 定义 `[id]: url "title"` 为本地 `images/...`；`preflight` 图片检查改用同一解析器（alt/空图/坏 scheme/reference URL 全部识别，reference 远程 404/超大/不支持 host 阻断 export/manual）；导出后 `article.html`/`article.md` 均指向本地 `images/`，无外链图片残留。
2. **远程图片 fetch 可被重定向绕过 host 白名单 + 无下载上限（P1/P2 安全）**：`fetchRemoteImage` 现强制 `redirect: 'manual'`，拒绝所有 3xx / `response.redirected === true`（`redirect_rejected`，不跟随 Location，SSRF 白名单不可绕过）；读取前检查 `Content-Length` 声明上限，并用流式 `getReader()` 计数读取（超限立即 cancel + `download_too_large`，不无界读入内存），同时保留 arrayBuffer 回退的最终大小校验；默认上限 20MB（`DEFAULT_MAX_DOWNLOAD_BYTES`），支持 `maxDownloadBytes` / `wechat.maxImageDownloadBytes` 配置。
3. **本地相对路径可越界读同级目录（P2 路径安全）**：`resolveLocalPath` 普通本地相对路径仅允许 `<blogRepoDir>` 与 `<blogRepoDir>/public`（`./` 规范化；拒绝 `..`/含 `..` 段/绝对越界）；仅 `image_store/...`（含 `../image_store/...`、`/image_store/...`）前缀允许解析 `imageStoreDir`、`<blog>/image_store`、同级 `image_store`（仅其子目录），并逐候选 `isInside` 校验；**所有命中候选再经 realpath 校验必须在允许根 realpath 内，拒绝符号链接逃逸**（允许指向根内的合法链接）；同级 `secret/s.png`、`../secret/s.png`、`image_store/../secret/s.png`、`/images/../../secret/s.png` 与指向同级文件的符号链接等均 unresolved。

- 新增回归测试（2 条顶层）：`wechat-assets.test.mjs` 新增安全/修复用例（reference 提取/重写/渲染、reference 坏 scheme preflight blocker、reference 404 unresolved、redirect manual/3xx/redirected、Content-Length/流式/arrayBuffer 超限、本地路径 jail 正负例）；`wechat-export.test.mjs` 新增 reference 导出用例（远程+本地 reference 本地化、article.html/article.md 无外链、meta.images 有序、reference 远程 404 → preflight_failed 无目标/无 staging）。
- 负控 `/tmp/pcw-t9fix-negative-controls.log`（均红后还原，最终 T8+T9 30/30 绿、T9 assets 3/3 绿）：① 禁用 reference 解析/定义回退 → assets/export reference 测试红（fail 2）；② 恢复默认 redirect follow/去掉 3xx 拒绝 → redirect 测试红（fail 1）；③ 去掉下载上限 → 超限响应测试红（fail 1）；④ 恢复本地父目录根 → 路径 jail 测试红（fail 1）；⑤ 去掉 realpath/符号链接根校验 → 符号链接逃逸测试红（fail 1）。
- 修复后全量（干净新 HEAD）：T9 测试累计 12 条（unit 8 + integration 3 + contract 1）；全量 `npm test` **161/161**（unit 121 + contract 12 + integration 24 + security 4；suite-guard false/false/unchanged；`/tmp/pcw-t9fix-npmtest.log`）；嵌入 Node24 **161/161**（`/tmp/pcw-t9fix-node24.log`）；probe 全 true（dist 仍 `35f43e1e7bb9b3992e53e7d42a577879b58482c75a2c96b663f14414c524df9b`/68454 B；`/tmp/pcw-t9fix-probe.log`）；independence 70/0（`/tmp/pcw-t9fix-indep.json`）；secret-scan 70/0（`/tmp/pcw-t9fix-secret-scan.log`）。
- 待后续（P3，不阻塞）：T9 无真实浏览器 UI 端到端证据（目前 WechatCopyPage 组件静态断言 + 集成 prepare job/copyPage 数据），可在 T10 或后续补「生成公众号导出包→复制页预览/短标题切换」浏览器冒烟；其余 T9 偏差（/prepare+mark-published 解析远程、/preflight 纯检查；frontmatter 剥离；封面字体候选/注入缺失报错；不可压图 wechat.image.size；模板路径；无 API/凭证/定时器/docx）按 sa 接受维持。
- T9 评审修复 commit `086d544`；worktree 干净、未 push/未合并 main（main 仍 0191e93）、真实环境零触碰。

- 补充（CEO handoff 要求）：本地图片候选增加 realpath 根包含校验，符号链接指向允许根外文件（如 `evil-link.png`→同级 `secret/s.png`）unresolved，指向根内合法文件的符号链接可用；新增负控 ⑤ 与 `/tmp/pcw-t9fix2-*` 全量日志（npm test 161/161、Node24 161/161、probe 全 true、independence 70/0、secret-scan 70/0）。

## 6. T9 symlink 逃逸补修（P2 路径安全，最终口径；2026-12-17）

sa 在 `f589a19` 独立发现 `resolveLocalPath` 仅做词法 isInside、未校验 symlink 目标（`blog/evil-link.png -> ../secret/s.png` 可读根外文件）。已在 `aa5cd99` 加入 realpath 校验并补综合回归（本节为最终口径/证据）：

- **本地路径 jail 口径**：允许根 = `<blogRepoDir>`、`<blogRepoDir>/public`、以及仅用于 `image_store/...` 前缀的 `<imageStoreDir>`、`<blogRepoDir>/image_store`、同级 `image_store` 子目录；普通相对路径仅允许前两者（`./` 规范化，禁止任何 `..` 段与绝对穿越）。候选先做词法 `isInside(root, resolve(root,rel))`，命中后再做 `realpathSync(root)` / `realpathSync(candidate)` 根包含校验：**只允许最终真实路径仍位于允许根内的链接**（根内 symlink 指向根内合法文件允许；指向根外/父目录链接/绝对路径链接/悬空/循环链接一律拒绝为 unresolved，不调用读文件/不进入缓存/不登记资产）。
- **新增综合测试**（`wechat-assets.test.mjs` 第 4 条）：`evil-blog.png`、`/images/evil-pub.png`、`image_store/evil-store.png`、`evil-dir/s.png`（父目录 symlink）、`/images/evil-abs.png`（绝对路径 symlink）、`dangling.png`、`loop-a.png`（循环 symlink）全部拒绝且无 entry；根内 `internal-link.png`、`image_store/internal-store-link.png` 与 `/images/pub.png`、`./images/local.png` 正例正常解析；`../secret/s.png`、`secret/s.png`、`image_store/../secret/s.png`、`/images/../../secret/s.png` 等已有负例保持拒绝。
- **负控**：`/tmp/pcw-t9fix-negative-controls.log` 追加综合负控——去掉 realpath/symlink 根校验 → T9 assets 测试红（fail 2），还原后 assets 4/4 绿；此前 4 项负控（reference/redirect/下载上限/父目录根）保持红证。
- **最终验证（干净 HEAD）**：T9 测试累计 13 条（unit 9 + integration 3 + contract 1）；全量 `npm test` **162/162**（unit 122 + contract 12 + integration 24 + security 4；suite-guard false/false/unchanged；`/tmp/pcw-t9fix3-npmtest.log`）；嵌入 Node24 **162/162**（`/tmp/pcw-t9fix3-node24.log`）；probe 全 true（dist `35f43e1e7bb9b3992e53e7d42a577879b58482c75a2c96b663f14414c524df9b`/68454 B；`/tmp/pcw-t9fix3-probe.log`）；independence 70/0（`/tmp/pcw-t9fix3-indep.json`）；secret-scan 70/0（`/tmp/pcw-t9fix3-secret-scan.log`）；T7/T5 回归保持；真实 prod 不存在/profile/凭证未变/vitepress 干净；main 仍 `0191e93`，未 push/未合并；T10 冻结。

## 7. T9 QA 复验缺陷修复：BUG-20261217-07 / BUG-20261217-08（2026-12-17；最终以本节为准）

QA 对 `ad188db` 独立验证发现 2 项缺陷，已修复并提交（新 commit 见交付消息，位于 `ad188db` 之上）：

- **BUG-20261217-07（P2）**：可压缩 >1MB 图片被 preflight 误判 oversized。根因 `collectAssetStatus.visitEntry` 对原始 `bytes` 与 `compressedBytes` 任一 >1MB 即 oversized；adapter 传入 resolved entry 同时含 `bytes=1,558,502` 与 `compressedBytes=234,624`（`large.png`），导致 `/preflight`/`prepare`/`mark-published` 全阻断。修复：存在压缩后字段（`compressedSizeBytes`/`compressedBytes`）时仅按压缩后最大值判定；仅无压缩结果时才使用原始 `sizeBytes`/`bytes`/`size`；`tooLarge`/`oversized`/`formatSupported:false`/`supported:false` 语义保持。回归：`large.png`（>1MB，sharp 压至 ≤1MB）经默认 wechat adapter `/preflight`（export/manual/draft_push=true、无 `wechat.image.size`）→ `/prepare` job succeeded 且导出图片 ≤1MB → `/publications/mark-published` 200 manual_done；fake/不可压 `compressedSizeBytes>1MB` 仍 block 三 gate。
- **BUG-20261217-08（P2/P3）**：preflight check detail/响应/`preflight.completed` 事件携带 asset `buffer`（数值数组），大图 preflight 响应 2.83MB、事件 payload 5.66MB、失败 422 响应同膨胀。修复：`preflight.js` 新增 `sanitizeAssetSummary(entry)`，对所有 unresolved/oversized/返回 assets.images/ordered 只保留元数据白名单（url/source/reason/bytes/compressedBytes/compressedSizeBytes/mime/ext/width/height/sha256/hash8/cacheFileName/localName 等），剥离 `buffer`/Buffer 值；check.detail、事件 payload、API 响应、preflightWechat 返回值均为摘要。回归：带 `buffer` 的 `assets.images`/`unresolved` 传入 preflight 后 JSON 不含 `"buffer"`/`data:` 且 <20KB；集成大图 `/preflight` 响应与 `preflight.completed` event payload 均无 `"buffer"` 且 <200KB；prepare/mark-published 路径不再携带图片二进制。
- 负控 `/tmp/pcw-t9-bug0708-negative-controls.log`（均红后还原，最终 T9 11/11 绿）：① 恢复原始 bytes 也触发 oversized → preflight 单测 + 大图集成测试红（fail 2）；② 去掉 `sanitizeAssetSummary` 剥离 buffer → buffer 泄漏/载荷断言红（fail 1）。
- 修复后全量（干净 HEAD）：新增 2 条回归测试（unit preflight 1 + integration 大图链路 1）；T9 测试累计 15 条（unit 10 + integration 4 + contract 1）；全量 `npm test` **176/176**（unit 124 + contract 15 + integration 33 + security 4；suite-guard false/false/unchanged；`/tmp/pcw-t9bug0708-npmtest.log`）；嵌入 Node24 **176/176**（`/tmp/pcw-t9bug0708-node24.log`）；probe 全 true（dist 仍 `35f43e1e7bb9b3992e53e7d42a577879b58482c75a2c96b663f14414c524df9b`/68454 B；`/tmp/pcw-t9bug0708-probe.log`）；independence 70/0（`/tmp/pcw-t9bug0708-indep.json`）；secret-scan 70/0（`/tmp/pcw-t9bug0708-secret-scan.log`）；T7/T5 回归保持；真实 prod 不存在/profile/凭证未变/vitepress 干净；main 仍 `0191e93`，未 push/未合并；T10 冻结。

## T10 后续状态（2026-12-17）

- T10 站点渠道真实适配器已完成（基于 T9 最终 `1b788bd` 新增 commits；未 push/未合并 main；T11+ 冻结）：`src/host/channels/site-vitepress/adapter.js`（临时 clone 预览真实仓库零变更、Gate A 真仓 sync/build + 最小 env/YUQUE_TOKEN/超时/失败不重试、Gate B deploy 注入 fake runner + ls-remote deploy_sha + verify/health 只读、yuque_sync:false 保护）；`docs/t10-report.md`。
- T10 测试 5 条（integration 2 + contract 1）；最新全量 npm test **176/176**（unit123+contract13+integration27+security4；`/tmp/pcw-t10-final-npmtest3.log`）；Node24 176/176；probe 全 true（dist 不变 35f43e1e…/68454 B）；independence/secret-scan 70/0；T10 负控 `/tmp/pcw-t10-negative-controls.log` 5 项均红还原绿；真实 vitepress-blog 零改动、真实环境零触碰。

## T11/T12 后续状态（2026-12-17）

- T11 手工渠道 manual-export（jianshu/generic 真实适配器+每渠道导出包 md/html/meta/images/copy-checklist、图片资产门禁、mark-published 回填校验/幂等/事件、任务/链接/stale 回归）与 T12（18 个 content_* 工具全量接线核对、Client AI 辅助入口/修订任务看板/外部链接 UI/手工导出与回填 UI、dist 重建 sha `f28ae653…`/88214 B）已完成，基于 T10 最终 `aae494d` 新增 T11/T12 commits；未 push/未合并 main，T13 冻结。
- 最新全量 npm test **176/176**（unit124+contract15+integration33+security4；`/tmp/pcw-t11t12-npmtest.log`）；Node24 176/176；probe 全 true+distMatchesBuild/dirNameIndependent；independence/secret-scan 70/0；T11 负控 `/tmp/pcw-t11-negative-controls.log` 3 项红还原绿；T5/T7/T9/T10 回归保持；真实环境零触碰；报告 `docs/t11-report.md`、`docs/t12-report.md`。

## T13 后续状态（2026-12-17）

- T13 M7（E2E 演练支持/备份恢复复查/安全扫描/打包文档/AC 证据矩阵）已完成，基于 T11/T12 最终 `b83ffc5` 新增 T13 commit；未 push/未合并 main，真实环境零触碰，未执行真实 deploy/push/真实语雀写。交付：`test/integration/t13-e2e.test.mjs`（`npm run test:e2e`，选题导入→refresh→预检→站点预览/Gate A/Gate B fake deploy/verify→公众号导出→手工导出+回填→修订 stale+revise→Orca 53 字 fixture）、`test/integration/t13-backup-e2e.test.mjs`、`test/contract/t13-package-contract.test.mjs`、`test/fixtures/e2e/orca-article.md`；`README.md` 完整文档+L4 runbook；`docs/acceptance-matrix.md` AC-1..AC-12；`docs/t13-report.md`。
- 最新全量 npm test **176/176**（unit124+contract15+integration33+security4；suite-guard false/false/unchanged；`/tmp/pcw-t13-npmtest.log`）；Node24 176/176；probe 全 true+distMatchesBuild（dist f28ae653…/88214 B 不变）；independence/secret-scan 70/0；T13 负控 `/tmp/pcw-t13-negative-controls.log` 3 项红还原绿；npm pack dry-run 189 files 含 dist/docs/icon/cordis/README（`/tmp/pcw-t13-pack.json`）；T5/T7/T9/T10/T11/T12 回归保持。等 sa 评审 + qa 独立验证 → Phase 1 最终验收（qa 准出 + owner 确认）。
