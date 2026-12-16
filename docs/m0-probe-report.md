# M0 DSH 契约探针报告

> 任务：Phase 1 M0 / T0（DSH 0.3.0-rc.2 插件契约、数据目录与 credentials 只读探针）
> 执行依据：sa `m0-probe-brief.md`（2026-12-17）与接口契约定稿 v1.0（§1/§7.1/§8.2/§12）
> 位置：独立 worktree `/Users/tanglei/github-blog-workspace/dsh-personal-content-workbench-m0`
> 分支：`m0/dsh-contract-probe`（初始提交 `2a3bd86` + 本报告对应的简报对齐提交；未合并、未 push、未改 main）
> 日期：2026-12-17
> 探针脚本：`scripts/probe-dsh.mjs`（编排）、`scripts/probe-observer.mjs`（仅拷贝进 `/tmp` 隔离 profile 的观察插件）、`scripts/build-client.mjs`、`scripts/check-independence.mjs`
> 证据目录：`/tmp/pcw-probe/run/`（`probe-results.json`、`hostA1.log`、`hostA2.log`、`hostB.log`、`hostC.log`、`poison-ref.log`、`poison-record.log`、`observer-result.json`、`screenshot-*.png`）

## 1. 结论摘要（先看这一页）

- **§8.2 十项验收点全部通过（10/10）**，`node scripts/probe-dsh.mjs` 退出码 0，无错误、无阻断；其中 **#5 credentials 按契约允许的降级路径**（`file` 后端）通过，其余 9 项直接通过。
- **§8.2 点 1–3 在时间盒内通过**（无需升级）；**阻断级风险：0**；M1/T1 可以按契约开工。
- **需要 sa 确认/更新契约的三处偏差**（均不影响 M1 启动）：
  1. **DSH credentials 不是 `get/set/delete` 单键 API**：服务名 `credentials`，实际是两套键空间——refs：`resolve/describe/set/unset`（键名须匹配 `^[A-Za-z_][A-Za-z0-9_]*$`）；records：`readRecord/describeRecord/listRecords/modifyRecord/deleteRecord`（键名须匹配 `^[a-z][a-z0-9-]*/[a-z][a-z0-9-]*$`）。**`yuque.token` 不是合法键**（brief 举例的 `probe.m0` 同属点号非法键类）：写入路径不校验、内存里可读写，但落盘后下次启动解析失败，导致 `credentials` 及依赖它的 `authorization/deepseek-account/mcp-manager/authentication-token/remote-connection` 全部 pending、DSH web 不打印 URL（隔离环境已复现）。**按契约 §2.6 降级决定：M1 默认用 `CredentialStore` 的 `file` 后端（`<dataDir>/secrets.json` 0600）**；若保留 `dsh` 后端，必须映射到合法键（record `personal-content-workbench/yuque-token` 或 ref `YUQUE_TOKEN`），禁止原样写 `yuque.token`。需 sa 确认该选型并更新 §2.6 的签名说明。
  2. **`connection.requestRejection` 在 0.3.0-rc.2 不存在**（实测 `hasRequestRejection:false`）；可用的是 `connection.admit(facts)` + `connection.authentication`。调用 `admit` 必须位于 `ctx.inject(['connection','connection.authentication'], scopeCtx => ...)` 的子作用域内，否则报 `cannot get property "connection.authentication" without inject`。`dsh-studio` 的 `requestRejection` 写法在 0.3.0-rc.2 会走降级分支。**M0 已按正确 API 接入会话校验并全部通过**；M1 应按 §1.4 保留四项自检 + 可选 `connection.admit`（带 cookie 200 / 无 cookie 401）。
  3. **客户端模块 id 规则与契约 §1.3 注释不同**：0.3.0-rc.2 的 `window.__DSH_BOOT__.entries[].id` 取 **package.json `name`**（不是本地挂载目录名）；`entry.url` 形如 `plugins/??<id>/client.js&rev=<rev>`（文档相对 combo）。wrapper 从 `__DSH_BOOT__.entries`（及 `document.currentScript.src` 回退）解析、禁写死 id 的做法依然正确且必要（写死变体在改名挂载下白屏/报错）。
- **未触碰真实环境**：所有探针宿主使用 `/tmp/pcw-probe/run/dshhome` 隔离 `DSH_HOME`；未改 `~/.dsh`、未改 `~/.dsh/profiles/desktop`、未创建 `~/.dsh/personal-content-workbench`、未读写真实密钥值；前后快照一致（`realHomeSnapshot.unchanged: true`）。未重启正在运行的桌面 DSH。

### 验收点一览

| # | 探针点（契约 §8.2） | 结论 | 关键证据 | 实际签名 / 关键发现 |
|---|---|---|---|---|
| 1 | Bundle 形态/加载与清理 | **通过** | `hostA1.log`：apply/route/tool registered；reload×2 每次 dispose+re-apply；unload 后 `toolFound:false`、`GET /content-api/ping`→404；无残留；无重复路由错误 | `export const name` + `apply(ctx, config)`；loader 要求 `package.json.dsh.bundle.patch`；loader id 为 `include:personal-content-workbench`（`options.id` 无前缀） |
| 2 | Host 路由与信任栅栏 | **通过** | `probe-results.json` `httpProbes` 16/16；`trustFenceUnit` 9/9；见 §3 | `ctx.inject(['webServer'], webCtx => webCtx.webServer.register({kind:'prefix',path:'/content-api',handler,auth:'anonymous'}))`；connection 用 `admit(facts)` |
| 3 | Client 槽位与打包 | **通过** | 两种模块 id 下侧栏「内容工作台」+ 主面板 `ping 成功（HTTP 200）：pong: true`、console 0 错；写死 id 负控失败可观察；见 §4 | `sidebar.panellist` `{id:'personal-content-workbench', order:14, label:()=> '内容工作台'}` + `main` `{key:'personal-content-workbench'}`；`__ModuleLoader__.load` 动态解析 id |
| 4 | 工具注册与调用 | **通过** | `tools.get/getAll` 可见；直接 execute 与批量 `tools.execute` 都返回 `{ok:true,pong:true}`；卸载后消失、重载后恢复 | `ctx.tools.register({name,description,parameters,output:{schema,render},execute})`；raw JSON Schema；无需 `defineTool` |
| 5 | credentials 服务 | **通过（降级：file 后端，待 sa 确认）** | 服务名 `credentials`；ref/record 探针键写入/读取/删除及跨重启持久化通过；哨兵 0 泄漏；`yuque.token` 点号键毒化实验见 §3.5/§4 | 无 `get/set/delete`；refs/records 两套 API；`yuque.token` 写入接受但重启解析失败 → 禁用，M1 默认 file 后端 |
| 6 | `node:sqlite` 在宿主进程 | **通过** | 宿主内 `node v24.22.3`（Electron 44.11.5）：`/tmp/pcw-probe/run/sqlite-probe/workbench.db` 打开、`journal_mode=wal`、建表/写入/查询/关闭重开一致 | `await import('node:sqlite')` → `DatabaseSync`；无降级 |
| 7 | 配置入口（configEditor） | **通过** | 服务名 `configEditor`；`edit()` 写 profile `cordis.patch.yml` 并热重载；重启保留；`dataDir` 可覆盖（env > plugin config）；只读 profile 目录时干净拒绝并回滚 | `documentPath/entries()/configuration()/edit(entry,change)`；插件不需要/不应直接改 profile `cordis.patch.yml` |
| 8 | 客户端构建/本地安装流程 | **通过** | `npm run build:client` 两次构建逐字节一致（sha256 `f9ad088b…`）；本地 link 安装/重启步骤见 §3.8；无运行时网络依赖 | esbuild 打包 CJS + `__ModuleLoader__.load` 包装；产物 `dist/client.js` 8068 B |
| 9 | 生命周期/卸载清理 | **通过** | 所有注册走 `ctx.inject` 返回 disposer + `ctx.effect`；reload×2 无重复注册/端口/DB 锁错误；A1→A2 进程重启正常 | 仅注册 route + tool + connection 子作用域；无监听/定时器/SQLite 句柄残留 |
| 10 | 独立性与边界 | **通过** | `check-independence.mjs` OK：`package.json`、`cordis.patch.yml`、`src/*`、`dist/client.js` 全部 0 命中 | 无其它插件依赖/require/spawn/非允许 import/定时器；`cordis.patch.yml` 仅本包一行 |

## 2. 环境与边界

### 2.1 环境

| 项 | 值 |
|---|---|
| DSH 应用/版本 | `/Applications/DeepSeek Harness.app`；`CFBundleShortVersionString = 0.3.0-rc.2`（`runtime/versions.json` 同版本） |
| 宿主嵌入运行时 | **Node v24.22.3** / Electron 44.11.5（探针在宿主进程内读取 `process.version` / `process.versions.electron`） |
| CLI/编排 Node | 系统 `v26.5.0`（仅 `scripts/probe-dsh.mjs` 编排与启动宿主用；宿主内探针为 24.22.3） |
| DSH CLI | `/Applications/DeepSeek Harness.app/Contents/Resources/runtime/cli/bin/dsh`（`--profile <p> --port 0 --no-open`） |
| 真实 profile 路径 | `/Users/tanglei/.dsh/profiles/desktop/`（**未改**）；模板 `~/.dsh/profiles/web/` 只读复制 |
| 探针隔离 `DSH_HOME` | `/tmp/pcw-probe/run/dshhome`（全部探针 profile/数据/凭证均在 `/tmp/pcw-probe/run` 下） |
| 探针 profile 路径 | `/tmp/pcw-probe/run/dshhome/profiles/m0probe`（包名挂载 + 观察插件）、`/tmp/pcw-probe/run/dshhome/profiles/m0local`（本地改名挂载）、`/tmp/pcw-probe/run/poison-{ref,record}/profiles/web`（凭证毒化实验） |
| 安装/加载方式 | 本地目录 link：profile `package.json` 的 `dependencies` + `dsh.profile.bundles` + `node_modules/<name>` symlink（详见 §3.8） |
| 浏览器 | `Google Chrome 159.0.8154.60` headless（`--headless=new --no-sandbox --disable-gpu`）+ 原生 CDP（Node 全局 WebSocket） |
| 产品数据目录 | `~/.dsh/personal-content-workbench/` **不存在**（父目录 `~/.dsh` 0700；M0 未创建，所有写入测试在 `/tmp`） |

### 2.2 边界与真实环境状态

- 只读边界：未改 main 分支/正式仓库、未改其它仓库（`vitepress-blog`、`dsh-yuque-mcp` 等）、未跑 sync/build/deploy、未调用任何外部写接口、未配置/调用微信凭证/API、未依赖/调用其它 DSH 插件（仅只读参考已装插件写法）。
- 真实 `~/.dsh` 快照前后完全一致（`realHomeSnapshot.unchanged: true`）；真实 `~/.dsh/profiles/desktop/{package.json,cordis.patch.yml}` 未被修改；未重启正在运行的桌面 DSH。
- 权限现状（只读 stat）：
  - `~/.dsh`：`drwx------`（0700，uid 501/tanglei）
  - `~/.dsh/.credentials.yaml`：`-rw-------`（0600）
  - `~/.dsh/profiles/desktop/package.json`、`cordis.patch.yml`：0600，owner 可写
  - `~/.dsh/personal-content-workbench/`：**不存在**（父目录 0700；按权限 owner 可创建；M0 未创建）
  - 注：探针进程运行在受限沙箱，`fs.accessSync(W_OK)` 对真实 `~/.dsh` 返回 false（沙箱拒绝，不是 POSIX 权限不足）；权限位显示 owner 可写。
- 隔离环境：`DSH_HOME=/tmp/pcw-probe/run/dshhome`；所有 profile 改动只在 `/tmp/pcw-probe/run` 内，未触碰真实 profile；测试后保留证据，可 `rm -rf /tmp/pcw-probe` 清理（见 §6）。

## 3. 十项探针详细结果与实际签名

### 3.1 Bundle 形态/加载与生命周期（#1、#9）

- `package.json`：`name: "dsh-personal-content-workbench"`、`type:"module"`、`main:"src/host/index.js"`、`exports`（`.`/`./client`/`./icon`/`./cordis.patch.yml`/`./package.json`）、`dsh.bundle.patch:"./cordis.patch.yml"`、`dsh.client:{platform:"web", inject:[ui-renderer, ui-layout, ui-sidebar]}`、`engines:{node:">=24", dsh:">=0.3.0-rc.2 <0.4.0-0"}`。
- `cordis.patch.yml`（独立性检查确认仅本包一行）：
  ```yaml
  - insert:
      - id: personal-content-workbench
        name: 'dsh-personal-content-workbench'
  ```
  实测 loader 要求 bundle 的 `package.json` 必须声明 `dsh.bundle.patch`，否则日志报 `profile bundle "..." declares no dsh.bundle in its package.json` 并跳过（观察插件首版即因此被跳过，已修正）；`name` 必须与包名逐字一致。
- host 入口：`export const name = 'personal-content-workbench'` + `export function apply(ctx, config = {})`。
  - 路由：`ctx.inject(['webServer'], webCtx => webCtx.webServer.register({ kind:'prefix', path:'/content-api', handler, auth:'anonymous' }))`（返回 disposer）。
  - 工具：`ctx.inject(['tools'], toolCtx => toolCtx.tools.register(createContentPingTool()))`（返回 disposer）。
  - 会话作用域：`ctx.inject(['connection','connection.authentication'], scopeCtx => { authCtx = scopeCtx; return () => {…} })`。
  - 清理：所有 disposer 由 `ctx.inject` 回调返回，宿主 dispose 时日志按序出现 `tool disposed`/`route disposed`；M0 插件没有监听器/定时器/SQLite 句柄。
- 卸载/重载实测（宿主内 observer 调用 loader）：
  - loader entry：`entry.id = 'include:personal-content-workbench'`（含 `include:` 前缀），`entry.options.id = 'personal-content-workbench'`，`entry.parent` 是 `EntryGroup`。`entry.parent.remove(entry.options.id)` 因键含前缀是 **no-op**（踩坑记录）；正确卸载做法是 `await entry.fiber.dispose()`，重启用 `await entry.parent.create(savedOptions)`。
  - unload：`{"ok":true,"toolFound":false,"entryStillInLoader":true}`；`GET /content-api/ping`（带 cookie）→ `404`，body 空，非我们的 JSON 封套；`/m0-probe/tool` `found:false, contentPingInAll:false`；日志出现 `tool disposed`/`route disposed`。
  - load：`{"ok":true,"toolFound":true,"fiberState":2}`；ping 200，tool found true。
  - reload×2：每次 `beforeToolFound:true → afterDisposeToolFound:false → toolFoundAfter:true, fiberState:2`；日志计数 `applyCount 1→3`、`routeRegistered 1→3`、`routeDisposed 0→2`、`toolRegistered 1→3`、`toolDisposed 0→2`；之后 ping 200、`duplicateRouteErrors:false`。
  - 进程重启 A1→A2：apply 正常、ping 200、tool found true。
- 注意：`configEditor.edit` 写 profile patch 时，实测一次编辑触发 **2 次** re-apply（同步 reconcile + profile 文件监听延迟 reconcile：`applyCount 3→5`）；无重复路由错误，但 M1 的配置变更处理/secondary effects 必须幂等。

### 3.2 Host 路由与信任栅栏（#2）

- `webServer.register({ kind:'prefix', path:'/content-api', handler })` 可正常注册 `/content-api/*`；返回 disposer；卸载后路由消失（ping→404）。`auth` 参数实测可选，默认 `required`。
- **DSH 0.3.0-rc.2 路由鉴权层次（重要）**：
  - 默认 `auth:'required'`：WebServer 先经 `connection` 的 `webserver/authorize` 做 source + credential 检查，再进 handler。
  - 即使传 `auth:'anonymous'`，`connection` 的 **source policy 仍生效**：坏 `Host`、坏 `Origin`、`sec-fetch-site: cross-site` 在到达 handler 前就被 DSH 以 `403` 纯文本 `forbidden` 拒绝（实测 6 条）。
  - 我们的 handler 自身仍实现了完整四项栅栏（DSH 层校验通过后二次校验，且无 `connection` 时独立可用；降级单测 9/9）。
- `connection` 服务（`ctx.get('connection')`）实测：
  - methods：`admit, allowsRemoteAuthorities, authentication, browserPeer, createPeer, createSharedFetchHandler, fetch, fetchRoutes, isTrustedRequest, register, registerFetchRoute, registerInterceptor, rpc, trustedHosts`；
  - **无 `requestRejection`**（`hasRequestRejection:false`）；
  - `connection.authentication`：`authenticate, providers, register, disposed, …`；
  - `admit(facts)` 的 `facts` 形状（Node IncomingMessage 转换）：`{ method, headers, socket, url }`（`url` 为绝对地址；`headers.host` 必须存在）；
  - `admit(facts)` 返回 `{ rejection: 401|403 }` 或 `{ peer: { principal: { kind:'owner' }, interactions:'answer' } }`；
  - 实测：`isTrustedRequest(loopback)=true`，`badHost/badOrigin/crossSite=false`；`admit(无 cookie) → {rejection:401}`；`admit(有效 dsh-auth cookie) → {rejection:null, peer:{principal:{kind:'owner'}, interactions:'answer'}}`；`admit(有效 cookie + 坏 Origin) → {rejection:403}`。
  - 会话校验接入后：`GET /content-api/ping` 带 cookie → 200；不带 cookie → `401 {"ok":false,"code":"unauthorized",...}`。
- 错误封套与栅栏实测（`probe-results.json` 的 `httpProbes`，16/16 通过）：

| 用例 | 实际状态 | 实际 code / body 摘要 | 判定 |
|---|---|---|---|
| GET ping 带 cookie | 200 | `ok:true, data.pong:true` | 通过 |
| GET ping 无 cookie | 401 | `unauthorized`（handler JSON） | 通过（会话校验生效） |
| GET ping 坏 Host（带/不带 cookie） | 403 | DSH 层 `forbidden`（纯文本） | 通过 |
| GET ping 坏 Origin | 403 | DSH 层 `forbidden` | 通过 |
| GET ping `sec-fetch-site: cross-site` | 403 | DSH 层 `forbidden` | 通过 |
| POST ping 跨站 Origin + 合法 JSON/X-PCW + cookie | 403 | DSH 层 `forbidden` | 通过 |
| POST ping 同源 JSON + cookie 但缺 `X-PCW` | 403 | handler `trust_fence` | 通过 |
| POST ping 缺 Origin，同源 Referer 回退，缺 `X-PCW` | 403 | handler `trust_fence`（证明 Referer 回退） | 通过 |
| POST ping 缺 Origin 且缺 Referer | 403 | handler `bad_origin` | 通过 |
| POST ping 同源但 `Content-Type: text/plain` | 403 | handler `trust_fence` | 通过 |
| POST ping 同源但 `X-PCW: 0` | 403 | handler `trust_fence` | 通过 |
| POST ping 坏 Origin 且缺 `X-PCW`（Origin 优先） | 403 | DSH 层 `forbidden` | 通过 |
| POST ping 完整合法签名（同源+JSON+X-PCW+cookie） | 405 | handler `method_not_allowed`（通过栅栏后到路由逻辑，证明正控） | 通过 |
| GET `/content-api/unknown` 带 cookie | 404 | handler `not_found` | 通过 |
| POST ping 非法 JSON body（栅栏合法） | 405 | `method_not_allowed`（未解析 body 先按方法拒绝） | 通过 |

- 无 `connection` 降级模式（`trustFenceUnit`，直接调 host 导出 `checkTrustFence`）：坏 Host/坏 Origin/跨站/缺 Origin→`403 bad_origin`；缺 `X-PCW`/错 Content-Type→`403 trust_fence`；合法签名/loopback GET→放行（9/9）。

### 3.3 Client 槽位、模块包装与两种模块 id（#3）

- 客户端入口：`src/client/index.jsx`（JSX，esbuild `format:'cjs'`, `jsx:'automatic'`, `external:['react','react/jsx-runtime','react-dom','react-dom/client']`）。
- 插件对象：`export const inject = ['slots']` + `export function apply(ctx)`：
  ```js
  ctx.slots.inject('main', () => ctx.slots.register({ name:'main', key:'personal-content-workbench' }, WorkbenchPanel))
  ctx.slots.inject('sidebar.panellist', () => ctx.slots.register({ name:'sidebar.panellist', id:'personal-content-workbench', order:14, label:()=> '内容工作台' }, PcwIcon))
  ```
  `ctx.slots.inject` 返回 disposer；disposer 收进 `ctx.effect(() => disposeAll)`。`dsh.client.inject` 最小组合为契约给出的 3 个包（renderer/layout/sidebar），keyed slot 无额外 props 需求；自带 icon 组件为内联 `<svg>`，`label` 为函数。
- 包装：`window.__ModuleLoader__.load({ id: pcwModuleId(), factory: function(require){ var module={exports:{}}; var exports=module.exports; /* CJS bundle */ return plugin } })`；factory 内 `require('react')`/`require('react/jsx-runtime')` 来自宿主共享模块表（ui-react immediate 行提供）。产物 `dist/client.js` 8068 B，sha256 `f9ad088bad2d72c870a63a798bb2704d41fc87f32dbff496609b5f3ae12d1a96`。
- 动态 id 解析：`window.__DSH_BOOT__.entries`（每项 `{id, url, rev, immediately?, inject?, external?}`；`entry.url` 为 `plugins/??<id>/client.js&rev=<rev>`）→ 按 package.json name 尾段/目录名匹配 entry.id → 回退 `document.currentScript.src` 解析（支持 combo `plugins/??a/client.js,b/client.js`）→ 最后回退 package name。构建脚本 `assertDynamicModuleId` 断言 `load({id: pcwModuleId()})` 且包装读取 `__DSH_BOOT__`。
- 实测结果（Chrome headless + 真 DSH web host）：
  - **A1（包名 id = `dsh-personal-content-workbench`）**：boot entries 含 `{id:"dsh-personal-content-workbench", url:"plugins/??dsh-personal-content-workbench/client.js&rev=..."}`；侧栏按钮「内容工作台」（aria-label 一致）；点击后主面板 `data-pcw-panel="main"`，`ping 成功（HTTP 200）：pong: true`，body JSON 完整；`consoleErrors:[]`, `ourModuleErrors:[]`, `exceptions:[]`, `logErrors:[]`。截图 `/tmp/pcw-probe/run/screenshot-A1-package-name.png`。
  - **B（本地改名挂载，目录 `local-mount-dir`，package name/id = `pcw-local-probe`）**：boot entry `{id:"pcw-local-probe", url:"plugins/??pcw-local-probe/client.js&rev=..."}`；同样侧栏 + 主面板 ping 成功，console 0 错误。截图 `/tmp/pcw-probe/run/screenshot-B-local-mount.png`。
  - **C（负控：写死 id=`dsh-personal-content-workbench`，挂载 id=`pcw-local-probe`）**：boot entry 仍是 `pcw-local-probe`；页面抛出 2 次 `Error: client-modules: duplicate factory registration for "dsh-personal-content-workbench" (bundle executed twice without invalidate?)`；侧栏无「内容工作台」、主面板缺失；宿主 HTTP ping 仍 200（证明失败只在客户端模块 id 不匹配）；截图 `/tmp/pcw-probe/run/screenshot-C-hardcoded-id-negative.png`。
  - 构建守卫负控：对写死变体调用 `assertDynamicModuleId` 抛 `client wrapper guard failed: registration id is not resolved dynamically (got: "dsh-personal-content-workbench")`；`--hardcoded-id` 仅用于负控实验且产物写到 `/tmp`，不会覆盖 `dist/client.js`。
- 客户端构建注意：若 `exports['./client']` 指向的 `dist/client.js` 不存在，宿主启动直接失败（`client-modules: client bundle not found`，`modules (required)` 未激活）；所以启动前必须 `npm run build:client`。
- 主题/样式：占位面板使用 `--dsw-alias-label-primary`、`--dsw-alias-border-secondary`（带 fallback）；Client 只请求同源相对路径 `/content-api/ping`（`credentials:'same-origin'`），不接收任何密钥。

### 3.4 工具注册与调用（#4）

- `ctx.tools.register(tool)` 接受直接对象（无需 `defineTool` DSL，零 `@deepseek-ai/*` import）：
  - `parameters` 必须是 raw JSON Schema（`{type:'object', properties:{}, additionalProperties:false}`）；
  - `output: { schema: <raw JSON Schema>, render(args, value) => [{type:'text', text}] }`；
  - 支持的 schema 关键字子集：`type/oneOf/properties/required/additionalProperties/items/enum/const` + annotations；`oneOf` 旁不可用其它关键字。
- 实测：`tools.get('content_ping')` 返回定义；`definition.execute({}, {signal})` → **`{ok:true, pong:true}`**；`tools.execute({calls:[{id:'m0-tool-call-1', name:'content_ping', arguments:'{}'}], signal})` → `{results:[{callId, result:{isError:false, content:[{type:'text', text:'{"ok":true,"pong":true}'}], value:{ok:true,pong:true}}}], additionalContexts:[], concluded:false}`；`tools.getAll()` 含 `content_ping`（另有 `team_task_*` 内置工具）。
- 卸载后：`tools.getAll()` 不再含 `content_ping`，`get('content_ping')===undefined`；重载/load 后恢复。
- 说明：工具是在未绑定 Agent 的全局作用域注册（`ctx.tools.register`），`tools.getAll()` 全局可见；真实会话里模型可见性由 DSH 的 ToolStep 在下一步捕获（未在运行中桌面会话里做模型调用，避免影响正在运行的会话）。

### 3.5 credentials（#5）—— 详细实测、偏差与降级决定

- 服务名：`credentials`（`dsh-credentials-local`）；`ctx.get('credentials')` 在启动早期可能因 fiber 未 ACTIVE 返回 `undefined`（实测等 ~150ms/重试后可见），建议用 `ctx.inject(['credentials'], …)` 或懒获取+重试，启动期不得假设立即就绪。
- 实际方法（原型）：
  - refs 空间（值 = 环境变量名式键）：`resolve(ref) -> {value, source} | undefined`、`describe(ref) -> {configured, source:'file'|'env'|…, writable, masked?}`、`set(ref, value)`、`unset(ref)`；
  - records 空间（值 = `<scope>/<id>`）：`readRecord(key)`、`describeRecord(key) -> {configured, kind?, writable}`、`listRecords() -> [{key, kind}]`、`modifyRecord(key, mutate(current) -> next|undefined)`、`deleteRecord(key)`；
  - **没有** `get(key)/set(key,value)/delete(key)/has(key)` 通用接口，也没有 `delete` 方法名。
- 键名语法（源码 + 运行时验证）：refs `^[A-Za-z_][A-Za-z0-9_]*$`；records 两段均 `^[a-z][a-z0-9-]*$`，中间 `/`。
- 实测通过：
  - ref `PCW_M0_PROBE_TOKEN` 哨兵值：`set` → `describe{configured:true,source:'file',writable:true,masked:'…'}` → `resolve` 值匹配 → `unset` → `configured:false`；
  - record `personal-content-workbench/probe-token`：`modifyRecord(k,()=>({kind:'api-key',key:sentinel}))` → `readRecord` 值匹配、`describeRecord{configured:true,kind:'api-key'}`、`listRecords` 包含 → `deleteRecord` → `readRecord undefined/configured:false`；
  - 跨重启持久化（A1 写 → A2 读）：ref `PCW_M0_PERSIST_TOKEN`、record `personal-content-workbench/persist-token` 在 A2 重启后仍可读（`refConfigured:true`、`recordConfigured:true`），随后清理干净；说明合法键可稳定持久化且落在隔离 `$DSH_HOME/.credentials.yaml`（mode 0600）。
  - 哨兵扫描：4 个哨兵（含持久化测试）在 A1/A2/B/C 宿主日志中 0 命中；清理后临时 `.credentials.yaml` 中 0 残留；没有打印任何真实密钥。
- **`yuque.token` 点号键实测（关键；brief 举例的 `probe.m0` 同属点号非法键类）**：
  - `set('yuque.token', v)` 与 `modifyRecord('yuque.token', …)` 在**写入路径不校验语法**：`writeAccepted:true`、`fileContainsKeyAfterWrite:true`、`readMatches:true`、`describeConfigured:true`、`resolveMatches:true`；`unset/deleteRecord` 也能清理（`cleaned:true`）。
  - 但把含该键的文档落盘后重启（隔离毒化实验）：`credentials-local` 启动抛 `TypeError: credential ref "yuque.token" must match /^[A-Za-z_][A-Za-z0-9_]*$/`（refs）或 `TypeError: credential key "yuque.token" must be "<scope>/<id>"`（records）；`authorization/deepseek-account/mcp-manager/authentication-token/remote-connection` 全部 pending；**DSH web 未打印 URL（无法启动服务）**。日志：`/tmp/pcw-probe/run/poison-ref.log`、`poison-record.log`。
- **建议（供 sa 裁决）**：按契约 §2.6 第 2 条降级路径，M1 默认启用 `CredentialStore` 的 **`file` 后端**（`<dataDir>/secrets.json` 0600 原子写），逻辑键保持 `yuque.token`；若后续要切 `dsh` 后端，必须由适配层做键映射（如 record `personal-content-workbench/yuque-token` 或 ref `YUQUE_TOKEN`），并在写前自行校验语法。legacy 只读 `~/.dsh/secrets/yuque-token` 继续按契约保留。**不要把 `yuque.token` 原样交给 DSH credentials。**

### 3.6 `node:sqlite`（#6）

- 宿主进程内实测：`process.version = v24.22.3`，`process.versions.electron = 44.11.5`，`execPath = /Applications/DeepSeek Harness.app/Contents/MacOS/DeepSeek Harness`。
- `await import('node:sqlite')` → `DatabaseSync` 可用；在 `/tmp/pcw-probe/run/sqlite-probe/workbench.db`（brief 允许的 `/tmp/pcw-probe/...` 临时目录）执行 `DatabaseSync(dbPath)`；`PRAGMA journal_mode=WAL` 返回 `wal`；建表 `probe(id INTEGER PRIMARY KEY, value TEXT NOT NULL)`、插入、查询；打开期间文件列表 `[workbench.db, workbench.db-shm, workbench.db-wal]`；`close()` 后 WAL checkpoint 只剩 `workbench.db`；重新打开查询 `reopenCount:1`、值一致。无降级。

### 3.7 配置入口 configEditor（#7）

- 服务名 `configEditor`（`dsh-config-editor`）；实测方法：`documentPath, entries(), configuration(), load(), edit(entry, change), editRow(entry, change), insert(row), remove(entry), replaceConfig, synchronize, reconcile, commit, homePatchPath, exclusive, target, ownerContext`。
- 配置声明/读取：插件配置来自 profile 的 `cordis.patch.yml` override 行（`id: personal-content-workbench, name: 'dsh-personal-content-workbench', config:{...}`），经 loader 合并后传给 `apply(ctx, config)`；`configEditor.entries()` 返回 `{options:{id,name,config}, disabled, fiber}`，`configuration()` 返回 `{entry, inherited, override, inserted}`。插件不需要/不应直接改 profile `cordis.patch.yml`；保存交给 `configEditor.edit`（它持有 profile 锁并原子写）。
- 保存：`await configEditor.edit(entry, current => ({...current, ...patch}))`，实测把 `/tmp/pcw-probe/run/dshhome/profiles/m0probe/cordis.patch.yml` 的 override 行更新为 `dataDir: /tmp/pcw-probe/run/data-config-new` + `probeMarker: m0-persisted`（文件确实变更），并热重载插件（applyCount 3→5，无重复路由错误）；A2 进程重启后 `configuration()` 仍读到该值。
- `dataDir` 覆盖优先级实测：
  - A1 同时有 profile config `dataDir=data-config` 与 env `PCW_DATA_DIR=data-env` → 日志 `dataDir=…/data-env dataDirSource=env:PCW_DATA_DIR`（env 胜出，符合契约 §7.1 优先级）；
  - A2 去掉 env 启动 → 日志 `dataDir=…/data-config-new dataDirSource=plugin-config`（配置生效且跨重启保留）；
  - 默认值 `~/.dsh/personal-content-workbench` 仅作兜底，未实际创建。
- 只读 profile 目录测试（隔离 profile chmod 0500 后 `edit`）：`EACCES: permission denied, open '.../profiles/m0probe/package.json.lock'`，`rejected:true`、`modeRestored:true`、`fileUnchanged:true`（失败不写坏文件，模式已还原）。
- 真实 profile：`~/.dsh/profiles/desktop/cordis.patch.yml` 为 0600 owner-writable；若运行用户无写权限，configEditor 会失败，可按契约降级 `<dataDir>/config.json`（M0 记录此风险，M1 实现配置合并优先级时保留该降级路径）。
- 兼容性风险：一次 configEditor 编辑触发 2 次热重载（同步 reconcile + 文件监听延迟 reconcile）；M1 的设置保存/重载需容忍重复重挂（幂等、无重复路由/工具注册）。

### 3.8 客户端构建与本地安装/重载流程（#8）

- 构建命令：`npm run build:client` → `node scripts/build-client.mjs`；依赖仅 devDependency `esbuild@0.28.2`（无运行时网络依赖；构建输出与仓库 `dist/client.js` 逐字节一致，两次构建 sha256 相同：`f9ad088bad2d72c870a63a798bb2704d41fc87f32dbff496609b5f3ae12d1a96`）。
- 本地安装/软链/重启最小步骤（M0 在隔离 profile 实测；真实 profile **未执行**，手工操作前先备份 `package.json` 与 `cordis.patch.yml`）：
  1. profile `package.json` 的 `dependencies` 加 `"dsh-personal-content-workbench": "link:/Users/tanglei/github-blog-workspace/dsh-personal-content-workbench-m0"`；
  2. 同一 `package.json` 的 `dsh.profile.bundles` 数组追加 `"dsh-personal-content-workbench"`；
  3. `profiles/<p>/node_modules/dsh-personal-content-workbench` 指向仓库目录（`dsh plugin --profile <p> add link:<repo>` 由 pnpm 建；手工装则建 symlink）；
  4. 启动/重启宿主：`DSH_HOME=<home> "/Applications/DeepSeek Harness.app/Contents/Resources/runtime/cli/bin/dsh" --profile <p> --port 0 --no-open`；宿主半边没有热重载，改 `src/host/index.js` 需重启宿主/进程；桌面端需退出并重开应用；
  5. 如需配置覆盖：profile `cordis.patch.yml` 加 override 行，或用 configEditor 保存；
  6. 清理/恢复：删 profile `package.json` 的依赖与 bundles 条目、删 `node_modules/<name>` 软链、删除/恢复 `cordis.patch.yml` override 行并重启宿主；M0 未改真实 profile，隔离 profile 留在 `/tmp/pcw-probe/run`（`rm -rf /tmp/pcw-probe` 即可）。
- 换包名/id 的本地挂载（用于第二种模块 id 测试）：临时拷贝目录 `local-mount-dir`，改 `package.json.name` 与 `cordis.patch.yml` 的 `name` 为 `pcw-local-probe`，profile 依赖/`bundles`/symlink 均用 `pcw-local-probe`；`npm run build:client` 在拷贝目录内重新构建（wrapper 自动读取新包名/目录名；产物 sha256 `98e920ed34972b82bf54aa750927136d61609efafe6963a640953d4398040c05`）。
- dev loop：`npm run build:client` → 重启探针宿主（约 1–2s 启动）→ 跑 `scripts/probe-dsh.mjs`；客户端改动不改宿主，只需构建后重开页面/重启宿主；无外网依赖（除已装 `esbuild`）。
- 未验证/未做的：npm registry 发布安装（不 push/不发布）；真实桌面 profile 安装；客户端 HMR 热替换（仅验证重启后加载）。

### 3.9 独立性与边界（#10）

- `node scripts/check-independence.mjs` → `{"ok":true,"checked":["package.json","cordis.patch.yml","src/client/index.jsx","src/host/index.js","dist/client.js"],"violations":[]}`。
- 检查项：package.json、cordis.patch.yml、src、dist/client.js 不得出现 `dsh-studio`、`wechat-studio`、`yuque-mcp`、`@marsken/`、`@local/` 等；package.json 依赖白名单（运行时仅允许 `markdown-it`/`@resvg/resvg-js`/`sharp`（T1 再加），dev 仅 `esbuild`）；`dsh.client.inject` 仅允许 3 个契约指定包；`cordis.patch.yml` 仅允许一行 `id: personal-content-workbench` / `name: dsh-personal-content-workbench`；src/dist 仅允许 `node:*`、相对路径、`react`/`react/jsx-runtime`/`react-dom`/`react-dom/client`；禁止 `setInterval/setTimeout/ctx.schedule`；禁止 `child_process`/`spawn/execFile/fork`。
- 注意：`scripts/`（探针编排/观察插件）包含 DSH 路径与 profile 操作，仅作探针工具，**不加载进真实 profile、不属于产品运行时**；`docs/` 与探针脚本不在独立性扫描范围内（与契约 §1.1 一致）。

## 4. 降级决定（final choices & reasons）

| 决策项 | 最终选择 | 理由 / 证据 |
|---|---|---|
| credentials 后端 | **M1 默认 `file` 后端**（`<dataDir>/secrets.json` 0600，原子写）；`dsh` 后端保留为可选适配，只允许合法键映射（如 record `personal-content-workbench/yuque-token` 或 ref `YUQUE_TOKEN`） | DSH credentials 无 `get/set/delete` 签名；`yuque.token` 写入路径不校验但重启解析失败，会让宿主起不来（`poison-ref.log`/`poison-record.log`）；合法 ref/record 键跨重启稳定（A1→A2）。符合契约 §2.6 允许的降级路径，不阻塞 M1 |
| sqlite | **不降级**：直接用宿主内置 `node:sqlite`（`DatabaseSync`） | 宿主 Node 24.22.3 / Electron 44.11.5 实测 WAL、建表/写入/查询/重开全部通过；无需 `better-sqlite3` 或 storage JSON 适配 |
| configEditor | **保留 configEditor 作为配置读取/保存入口**；保留 `<dataDir>/config.json` 降级（无 profile 写权限/不可用时） | `configEditor.edit()` 实测写 profile patch、热重载、重启保留；只读目录时干净 EACCES 拒绝且文件不变；注意一次编辑触发两次重载需幂等 |
| 客户端模块 id | **动态解析**：从 `window.__DSH_BOOT__.entries` 匹配（package name / 目录名尾段）+ `document.currentScript.src` 兜底；构建脚本断言 `load({id: pcwModuleId()})`；禁止写死 | 包名 id 与本地改名挂载 id 两种形态均通过；写死变体在改名挂载下失败（C 负控）；0.3.0-rc.2 实际 entry id 取 package.json name（与 §1.3 注释差异需更新契约） |
| 工具注入 | **直接 `ctx.tools.register` raw JSON Schema 对象**（不引入 `@deepseek-ai/dsh-tools`/`defineTool`） | 实测注册/定义校验/直接执行/批量执行/卸载清理全部通过；保持探针包独立性（零 DSH 内部 import）；返回值严格为 `{ok:true,pong:true}` |
| connection 会话校验 | **接入**（`ctx.inject(['connection','connection.authentication'])` 子作用域 + `connection.admit(facts)`），取不到时降级四项本地栅栏 | 0.3.0-rc.2 无 `requestRejection`；`admit` 实测带 cookie 返回 owner peer、无 cookie 401、坏 Origin 403；本地四项栅栏降级单测 9/9 通过 |

## 5. 负控证据汇总

1. **坏 Host / 坏 Origin / 跨站 POST / 缺 X-PCW**：
   - DSH 层：坏 Host/坏 Origin/`sec-fetch-site: cross-site`/跨站 POST 均在到达 handler 前被 `connection` source policy 拒绝为 `403 forbidden`；
   - handler 层（HTTP 实测）：缺 `X-PCW`、错 `Content-Type`、错 `X-PCW`、缺 Origin/Referer 均返回 `403` JSON（`trust_fence` / `bad_origin`）；
   - 降级模式（无 connection，直接调 `checkTrustFence`）：9/9 拦截，合法签名放行。
2. **写死模块 id 的构建变体**：
   - 构建断言拦截：`assertDynamicModuleId` 抛错（见 §3.3）；
   - 真浏览器可观察失败：写死 `dsh-personal-content-workbench` 的 bundle 挂在 id=`pcw-local-probe` 的主机上 → 2 次 `duplicate factory registration for "dsh-personal-content-workbench"` 异常，侧栏/主面板缺失；宿主 HTTP ping 仍 200；截图 `/tmp/pcw-probe/run/screenshot-C-hardcoded-id-negative.png`。
3. **credentials 毒化文档**：`refs.yuque.token` / `records.yuque.token` 隔离 home 启动实测 → `TypeError` 解析失败，依赖服务全部 pending，DSH web 不打印 URL（`/tmp/pcw-probe/run/poison-ref.log`、`/tmp/pcw-probe/run/poison-record.log`）。
4. **哨兵与真实密钥**：4 个临时哨兵值未出现在任何宿主日志；临时隔离 `.credentials.yaml` 清理后 0 残留；未读取/打印真实 `~/.dsh/.credentials.yaml` 内容。

## 6. 改动清单、profile 改动恢复与清理确认

### 6.1 文件改动清单（分支 `m0/dsh-contract-probe`，未合并/未 push）

| 文件 | 说明 |
|---|---|
| `package.json` | 契约字段（name/main/exports/dsh/engines）+ devDependency `esbuild@0.28.2` + scripts `build:client`/`check:independence`/`probe:dsh`；运行时不依赖其它插件（3 个运行时依赖待 T1 按契约锁定加入） |
| `cordis.patch.yml` | `insert: [{id: personal-content-workbench, name: 'dsh-personal-content-workbench'}]`（仅本包一行） |
| `src/host/index.js` | 仅 `GET /content-api/ping`（Host/Origin/Referer/X-PCW/Content-Type 信任栅栏 + 可选 connection.admit 会话校验）与 `content_ping` 工具（返回 `{ok:true,pong:true}`）；`resolveDataDir`（env > plugin config > default） |
| `src/client/index.jsx` | `inject:['slots']` + `apply`：`sidebar.panellist` 入口「内容工作台」、`main` keyed slot 主面板占位（调用 `/content-api/ping` 显示结果） |
| `scripts/build-client.mjs` | esbuild 打包 + `window.__ModuleLoader__.load({id, factory})` 包装 + 动态模块 id 解析 + `assertDynamicModuleId` 守卫 + `--hardcoded-id` 负控变体开关 |
| `scripts/probe-dsh.mjs` | M0 十项探针编排（隔离 DSH_HOME/profile、HTTP 正负控、真实宿主观察、Chrome CDP、毒化 credentials、日志扫描、结果 JSON） |
| `scripts/probe-observer.mjs` | 仅拷贝进 `/tmp` 隔离 profile 的临时观察插件（`/m0-probe/*` 诊断路由），不随产品加载 |
| `scripts/check-independence.mjs` | L0 独立性/边界基线脚本雏形（package.json + cordis.patch.yml + src + dist 扫描） |
| `dist/client.js` | 提交的客户端产物（8068 B，sha256 `f9ad088b…`；`npm run build:client` 可逐字节复现） |
| `icon.svg` | 插件图标 |
| `.gitignore` | 忽略 `node_modules/` |
| `package-lock.json` | `esbuild@0.28.2` 安装锁定文件 |
| `docs/m0-probe-report.md` | 本报告 |

**未改动**：main 分支、其它仓库（`vitepress-blog`、`dsh-yuque-mcp` 等）、`~/.dsh` 真实 profile/数据/凭证、任何已运行桌面 DSH 会话。

### 6.2 profile 改动与恢复说明

- **真实 profile（`~/.dsh`）**：0 改动，无需恢复；前后快照一致。
- **隔离 profile（`/tmp/pcw-probe/run/dshhome/profiles/{m0probe,m0local}` 与 `poison-*`）**：探针创建，用于隔离验证；未触及真实 profile。若需恢复/清理，直接 `rm -rf /tmp/pcw-probe` 即可（不影响真实 `~/.dsh`）。
- 若后续要在真实 profile 手工加载探针：先备份 `~/.dsh/profiles/desktop/package.json` 与 `cordis.patch.yml`（记录原始内容与 mode 600），按 §3.8 添加 `dependencies`/`bundles`/`node_modules` symlink，验证完删除条目并恢复备份、重启桌面 DSH。

### 6.3 清理确认

- 没有残留探针宿主/Chrome 进程（探测结束全部 SIGTERM 停止；`pgrep` 无 `m0probe|m0local|poison-|probe-dsh`）。
- 真实 `~/.dsh`、`~/.dsh/personal-content-workbench` 未创建/未修改；`~/.dsh/.credentials.yaml` 未写入。
- 临时证据保留在 `/tmp/pcw-probe/run`（含隔离 `.credentials.yaml`，已清理哨兵键/值）；清理命令：`rm -rf /tmp/pcw-probe`。

## 7. 对契约 v1.0 的偏差与修改建议（交 sa 评审）

| # | 契约 v1.0 原文 | 实测 0.3.0-rc.2 | 建议 / M1 处置 |
|---|---|---|---|
| 1 | §2.6 credentials get/set/delete 签名；自定义键 `yuque.token` | 无 get/set/delete；两套键空间（refs / records）；`yuque.token` 写入不校验但重启解析失败拖垮宿主启动 | **M1 默认 `file` 后端（`<dataDir>/secrets.json` 0600）**，逻辑键 `yuque.token`；`dsh` 后端作为可选适配，仅用合法键（record `personal-content-workbench/yuque-token` 或 ref `YUQUE_TOKEN`）并自行校验；更新 §2.6 签名与键映射 |
| 2 | §1.4 参考 dsh-studio 已验证模式；`connection` 会话校验 | `connection.requestRejection` 不存在；正确用 `connection.admit(facts={method,headers,socket,url})` 且需 `ctx.inject(['connection','connection.authentication'])` 子作用域；WebServer 默认 `required`，即使 `anonymous` 也先做 source 403 | M1 按 M0 `src/host/index.js` 的双层栅栏实现：`auth:'anonymous'` + handler 四项自检 + 可选 `connection.admit`（401/403 映射）；不要照搬 `requestRejection` |
| 3 | §1.3 模块 id：npm 包名=包名，本地目录挂载=目录名 | 0.3.0-rc.2 entry.id 取 package.json `name`（与挂载目录名无关）；`entry.url=plugins/??<id>/client.js&rev=…` | 保留 `__DSH_BOOT__` 动态解析（兼容两者）；§1.3 注释改为"以 package.json name 为准，wrapper 仍从 __DSH_BOOT__/script src 解析、禁止写死" |
| 4 | §8.2 #7 / §7.1 配置读取保存与 dataDir 覆盖 | `configEditor` 可用；`edit()` 写 profile patch + 热重载（实测额外一次延迟 reconcile）；dataDir 优先级 env > plugin config > default；只读目录会 EACCES 且文件不变 | M1 使用 `configEditor` 保存非密钥配置 + 保留 `<dataDir>/config.json` 降级；配置热更新逻辑幂等；记录该二次重载现象 |
| 5 | §2.1 数据目录 `~/.dsh/personal-content-workbench/` | 尚不存在；`~/.dsh` 0700 owner；`~/.dsh/personal-content-workbench` 父目录可写（M0 未创建） | M1 启动时按需创建目录（测试守卫禁止默认目录）；M0 结论不变 |
| 6 | §1.1 工具形状 | `ctx.tools.register` 接受 raw JSON Schema（无需 defineTool）；`output.schema` 仅支持约定子集；`tools.execute` batch 返回 `{results:[…],additionalContexts,concluded}` | M1 `createContentTools` 按此形状输出，不引入 `@deepseek-ai/dsh-tools` import（保持独立性） |
| 7 | §1.2 其它服务 `ctx.get` 懒获取 | 启动早期 `ctx.get('credentials')` 可能返回 undefined（fiber 未 ACTIVE，实测约 150ms）；`ctx.get('connection.authentication')` 不能用裸 ctx 访问 | M1 用 `ctx.inject([...], scopeCtx => …)` 或懒获取+重试；启动不得因服务未就绪失败 |

## 8. 复跑命令与证据路径

```bash
cd /Users/tanglei/github-blog-workspace/dsh-personal-content-workbench-m0
npm install                       # 仅 esbuild@0.28.2；已有 node_modules 可跳过
npm run build:client              # 产出 dist/client.js（应两次构建哈希一致）
node scripts/check-independence.mjs
node scripts/probe-dsh.mjs        # 约 60–75 秒；退出码 0；重新生成 /tmp/pcw-probe/run/*
```

- 汇总结果：`/tmp/pcw-probe/run/probe-results.json`（含全部原始数据；本次 `{"passed":10,"total":10,"failedIds":[]}`）。
- 宿主日志：`/tmp/pcw-probe/run/hostA1.log`（包名挂载+env 覆盖）、`hostA2.log`（重启+plugin-config 覆盖）、`hostB.log`（本地改名挂载）、`hostC.log`（写死 id 负控）、`poison-ref.log` / `poison-record.log`（凭证毒化）。
- 截图：`/tmp/pcw-probe/run/screenshot-A1-package-name.png`、`screenshot-B-local-mount.png`、`screenshot-C-hardcoded-id-negative.png`。
- 观察插件记录：`/tmp/pcw-probe/run/observer-result.json`；SQLite 探针库：`/tmp/pcw-probe/run/sqlite-probe/workbench.db`；隔离 profile：`/tmp/pcw-probe/run/dshhome/profiles/{m0probe,m0local}`；临时本地挂载拷贝：`/tmp/pcw-probe/run/local-mount-dir`。
- 清理：`rm -rf /tmp/pcw-probe`（不影响真实 `~/.dsh`）。

## 9. 剩余风险与对 T1 的影响

1. **credentials 后端选型待 sa 确认（唯一需要契约更新的点）**：M1 若先用 `file` 后端，对 T1 数据层/接口无阻塞；T7 语雀 token 解析按 `CredentialStore → legacy 文件 → credential_missing`，不依赖 DSH credentials 的自定义键。若 sa 决定用 `dsh` 后端，需在 T1 的 `createCredentialStore` 增加键映射与语法校验。
2. **configEditor 双次热重载**：M1 配置保存后插件可能被重挂两次；任何启动时副作用（DB 打开、快照、队列启动）必须可重入/幂等，且不得因重挂产生重复监听/定时器（Phase 1 本来禁止定时器）。
3. **WebServer 路由 source policy 与自检顺序**：DSH 自身会先拦截坏 Host/Origin（403 纯文本），handler 自身四项自检仍需保留以覆盖无 connection 场景/明确错误码；错误封套一致性需在 M1 路由层统一（对外以 JSON 封套为准，DSH 层 403 纯文本不可控，测试断言应只判状态码或兼容 body）。
4. **启动早期服务未 ACTIVE**：`ctx.get('credentials')`/`connection` 等可能短暂 undefined；M1 的 host 适配层须用 `ctx.inject` 子作用域或重试，不能因取不到服务让插件启动失败。
5. **本地挂载/模块 id**：若未来 DSH 改回目录名作为 id，wrapper 已同时按目录名匹配；新增客户端构建必须继续走 `npm run build:client`（产物必须存在，否则宿主启动失败）。
6. **真实 profile 安装未执行**：M0 未把探针装进 `~/.dsh/profiles/desktop`，也未重启桌面 DSH；真实安装/重启由后续 owner 授权的步骤执行，操作前备份 `package.json` 与 `cordis.patch.yml`。
7. **运行环境**：本报告基于本机 macOS DSH 桌面 0.3.0-rc.2（Electron 44.11.5 / Node 24.22.3）实测；Linux/Windows 宿主未在 M0 验证。
