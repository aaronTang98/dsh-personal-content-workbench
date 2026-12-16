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
