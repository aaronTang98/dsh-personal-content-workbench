# T11 交付报告：手工渠道 manual-export + 轻量任务看板 + 外部链接

> 分支 `m1/t1-foundation`，基于 T10 最终 `aae494d` 新增 T11 commit；T12 随后单独 commit；未 push/未合并 main；T13 冻结。
> 依据：契约 §9.2 T11、§4.4、§3.3、§2.3/§2.4/§2.7、PRD AC-7；测试隔离 `/tmp` + fake home；不执行外部写/不写真实环境。

## 实现
- `src/host/channels/manual-export/presets.js`：jianshu/generic 预设（名称/平台提示）。
- `src/host/channels/manual-export/adapter.js`：T5 stub 替换为真实手工导出：
  - `preflight`：contentChecks + 剥离 frontmatter 后正文空检查 + 图片资产门禁（`manual.assets.unresolved`/`manual.image.size` 阻断 export/manual/draft_push；`inspectWechatAssets` 支持本地/reference 图片与 resolveAssets 时远程解析）；不触网写。
  - `prepare`（`manual-export.prepare`）：解析正文/frontmatter meta；`resolveWechatAssets` 解析四来源、sharp 压缩 ≤1MB、失败/404/超大 `preflight_failed` 阻断且不写产物；在 `<exportDir>/<channelId>/.staging-*` 写入 `article.md`（图片重写为 `images/001-<hash8>.<ext>`）、`article.html`（完整 HTML + 本地图片）、`meta.json`（title/summary/slug/date/topic/sourceUrl/externalLinks/versionHash/channelId/preset/generatedAt/images 有序/preflight）、`copy-checklist.md`（标题/摘要/图片顺序清单/平台提示/人工发布步骤/manual_done 回填指引）、`images/` 有序文件；原子替换目标 `<exportDir>/<channelId>/<YYYY-MM-DD>-<slug>/`，旧目录备份换入并清理；写图片缓存；无 docx、无密钥/凭证；返回 artifacts（`manual_export`、`manual_checklist`）与 summary（exportDir/files/imageCount/images/meta）。
  - `publish` 抛 `capability_unavailable`（手工渠道不支持系统发布）；`healthCheck` 只读导出目录；无外部 API/定时器。
- 接线：`makePrepareHandler` 传 `channelId` 给 adapter（使导出目录按 jianshu/generic 区分）；`/prepare` 与 `mark-published` 对 manual-export/wechat 预检传 `resolveAssets:true`；`ARTIFACT_KINDS` 增加 `manual_export`/`manual_checklist`。
- 复用既有 mark-published 回填与任务/链接领域：URL 校验（http/https，空/非法 400 field=url 不写库）、manual gate 阻断 422 不写 publication、`manual_done` + confirm_by/published_at/manual_published_by + 事件 + 文章 published、重复同 key 同 URL 幂等不重复事件、site-vitepress 回填 409 capability_unavailable；tasks 仅 revise|content（ops 400），revise 任务含 fromVersionId/relatedVersionId/channelIds；stale 含 manual_done（刷新新版本标 stale 并生成 revise 任务）；links 规范化/非法 URL 拒绝/link.added+link.removed 事件。
- 测试：`test/integration/t11-manual-export.test.mjs`（1 条综合覆盖导出包/无 docx 无密钥/generic 预设/mark-published 校验幂等事件/文章 published/site 409/tasks ops/links 事件/stale manual_done+revise 任务/坏图 manual gate 422 无 job/export/publication）。
- 负控 `/tmp/pcw-t11-negative-controls.log`：① manual-export 输出 article.docx → T11 测试红；② mark-published 跳过 manual gate → 坏图用例红；③ tasks 接受 ops → 测试红；还原 T11+T12 测试 2/2 绿。
- 验证（T11 commit）：npm test 170/170（unit123+contract13+integration30+security4）；Node24 170/170；T5/T7/T9/T10 回归保持；真实环境零触碰。
