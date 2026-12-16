;(function () {
  var PACKAGE_NAME = "dsh-personal-content-workbench";
  function tailOf(name) {
    var parts = String(name).split('/');
    return parts[parts.length - 1];
  }
  function pcwModuleId() {
    var candidates = [];
    if (PACKAGE_NAME) candidates.push(PACKAGE_NAME);
    var boot = typeof window === 'undefined' ? null : window.__DSH_BOOT__;
    var entries = boot && Array.isArray(boot.entries) ? boot.entries : [];
    for (var c = 0; c < candidates.length; c += 1) {
      var candidate = String(candidates[c]);
      var tail = tailOf(candidate);
      for (var i = 0; i < entries.length; i += 1) {
        var entry = entries[i];
        if (!entry || typeof entry.id !== 'string' || entry.id === '' || typeof entry.url !== 'string') continue;
        if (entry.id === candidate) return entry.id;
        if (entry.url.indexOf('/' + tail + '/client.js') !== -1) return entry.id;
        if (entry.url.indexOf(tail + '/client.js') !== -1) return entry.id;
      }
    }
    var source = typeof document === 'undefined' ? '' : String((document.currentScript && document.currentScript.src) || '');
    if (source !== '') {
      var at = source.indexOf('/plugins/');
      if (at !== -1) {
        var rest = source.slice(at + '/plugins/'.length);
        var queryAt = rest.indexOf('?');
        if (queryAt !== -1) rest = rest.slice(0, queryAt);
        rest = rest.replace(/^\/+/, '');
        var parts = rest.split(',');
        for (var p = 0; p < parts.length; p += 1) {
          var part = parts[p].replace(/\/client\.js(\.map)?$/, '');
          for (var c2 = 0; c2 < candidates.length; c2 += 1) {
            var cand2 = String(candidates[c2]);
            if (part === cand2 || tailOf(part) === tailOf(cand2)) {
              for (var j = 0; j < entries.length; j += 1) if (entries[j] && entries[j].id === part) return part;
              return part;
            }
          }
        }
      }
    }
    for (var k = 0; k < entries.length; k += 1) {
      var entry2 = entries[k];
      if (entry2 && typeof entry2.id === 'string' && entry2.id === PACKAGE_NAME) return entry2.id;
    }
    return PACKAGE_NAME;
  }
  window.__ModuleLoader__.load({
    id: pcwModuleId(),
    factory: function (require) {
      var module = { exports: {} };
      var exports = module.exports;
var __create = Object.create;
var __defProp = Object.defineProperty;
var __getOwnPropDesc = Object.getOwnPropertyDescriptor;
var __getOwnPropNames = Object.getOwnPropertyNames;
var __getProtoOf = Object.getPrototypeOf;
var __hasOwnProp = Object.prototype.hasOwnProperty;
var __export = (target, all) => {
  for (var name in all)
    __defProp(target, name, { get: all[name], enumerable: true });
};
var __copyProps = (to, from, except, desc) => {
  if (from && typeof from === "object" || typeof from === "function") {
    for (let key of __getOwnPropNames(from))
      if (!__hasOwnProp.call(to, key) && key !== except)
        __defProp(to, key, { get: () => from[key], enumerable: !(desc = __getOwnPropDesc(from, key)) || desc.enumerable });
  }
  return to;
};
var __toESM = (mod, isNodeMode, target) => (target = mod != null ? __create(__getProtoOf(mod)) : {}, __copyProps(
  // If the importer is in node compatibility mode or this is not an ESM
  // file that has been converted to a CommonJS file using a Babel-
  // compatible transform (i.e. "__esModule" has not been set), then set
  // "default" to the CommonJS "module.exports" for node compatibility.
  isNodeMode || !mod || !mod.__esModule ? __defProp(target, "default", { value: mod, enumerable: true }) : target,
  mod
));
var __toCommonJS = (mod) => __copyProps(__defProp({}, "__esModule", { value: true }), mod);

// src/client/index.jsx
var index_exports = {};
__export(index_exports, {
  PANEL_ID: () => PANEL_ID,
  PcwIcon: () => PcwIcon,
  VIEWS: () => VIEWS,
  WorkbenchPanel: () => WorkbenchPanel,
  apply: () => apply,
  inject: () => inject
});
module.exports = __toCommonJS(index_exports);
var React13 = __toESM(require("react"), 1);

// src/client/api.js
var API_BASE = "/content-api";
var TERMINAL_JOB_STATUSES = ["succeeded", "failed", "cancelled", "interrupted"];
var STATUS_FALLBACK_CODES = {
  400: "bad_request",
  401: "unauthorized",
  403: "trust_fence",
  404: "not_found",
  405: "method_not_allowed",
  409: "conflict",
  410: "confirm_invalid",
  422: "preflight_failed",
  429: "busy",
  500: "internal",
  502: "external_http",
  503: "migration_failed",
  504: "external_timeout"
};
function errorMessageZh(error) {
  const code = error?.code || STATUS_FALLBACK_CODES[error?.status] || "";
  switch (code) {
    case "conflict":
      return "数据已被修改，请刷新后重试。";
    case "invalid_state_transition":
      return "当前状态不允许该操作。";
    case "review_blocked":
      return "审校或预检存在阻断项，暂不能进入就绪。";
    case "preview_required":
      return "需要先完成当前版本的站点预览。";
    case "capability_unavailable":
      return "该渠道当前不支持此操作，请使用导出/人工回填。";
    case "credential_missing":
      return "尚未配置语雀凭证，请先完成凭证配置。";
    case "unknown_credential_key":
      return "不支持的凭证类型。";
    case "confirm_invalid":
      return "确认已过期、已使用或已失效，请重新获取确认摘要。";
    case "confirm_digest_mismatch":
      return "确认内容已发生变化，请重新获取确认摘要后再确认。";
    case "preflight_failed":
      return "预检未通过，请先处理阻断项后再继续。";
    case "not_retryable":
      return "该任务不可重试。";
    case "migration_failed":
      return "数据库不可用（启动或迁移失败），请检查数据目录。";
    case "unauthorized":
      return "需要先登录工作台会话。";
    case "trust_fence":
    case "bad_origin":
      return "请求来源校验未通过。";
    case "not_found":
      return "未找到对应资源。";
    case "bad_request":
      return "请求参数不合法，请检查输入。";
    case "busy":
      return "当前任务繁忙，请稍后重试。";
    case "external_auth":
      return "语雀授权失败，请检查凭证是否有效。";
    case "external_timeout":
      return "外部请求超时，请稍后重试。";
    case "external_http":
      return "外部请求失败，请稍后重试。";
    case "job_timeout":
      return "任务执行超时，请查看任务日志。";
    case "network_error":
      return "网络请求失败，请确认本地宿主正在运行。";
    case "internal":
      return "服务内部错误，请稍后重试。";
    default:
      if (error?.status === 409) return "操作冲突，请刷新后重试。";
      if (error?.status === 410) return "确认已过期或已失效，请重新获取确认摘要。";
      if (error?.status === 422) return "预检未通过，请先处理阻断项。";
      if (error?.status === 401) return "需要先登录工作台会话。";
      if (error?.status === 403) return "请求来源校验未通过。";
      if (error?.status === 404) return "未找到对应资源。";
      if (error?.status === 400) return "请求参数不合法，请检查输入。";
      return "操作失败，请稍后重试。";
  }
}
function normalizeApiError({ status = 0, json = null, etag = null } = {}) {
  const code = json && typeof json.code === "string" && json.code || STATUS_FALLBACK_CODES[status] || "internal";
  return {
    ok: false,
    status,
    code,
    message: errorMessageZh({ code, status }),
    details: json && json.details !== void 0 ? json.details : void 0,
    etag: etag ?? null,
    raw: json ?? null
  };
}
function headerGet(headers, name) {
  if (!headers) return null;
  if (typeof headers.get === "function") return headers.get(name);
  const lower = name.toLowerCase();
  for (const key of Object.keys(headers)) if (key.toLowerCase() === lower) return headers[key];
  return null;
}
function createContentApi({ baseUrl = API_BASE, fetchImpl, origin = null, credentials = "same-origin" } = {}) {
  const doFetch = fetchImpl ?? ((...args) => globalThis.fetch(...args));
  async function request(method, subpath, { body, ifNoneMatch, headers = {} } = {}) {
    const verb = String(method || "GET").toUpperCase();
    const requestHeaders = { accept: "application/json", ...headers };
    if (verb === "GET" || verb === "HEAD") {
      if (ifNoneMatch) requestHeaders["if-none-match"] = ifNoneMatch;
    } else {
      requestHeaders["content-type"] = "application/json";
      requestHeaders["X-PCW"] = "1";
      if (origin) requestHeaders.origin = origin;
    }
    const init = { method: verb, headers: requestHeaders, credentials, cache: "no-store" };
    if (verb !== "GET" && verb !== "HEAD" && body !== void 0) init.body = JSON.stringify(body);
    let response;
    try {
      response = await doFetch(`${origin ?? ""}${baseUrl}${subpath}`, init);
    } catch (error) {
      return {
        ok: false,
        status: 0,
        code: "network_error",
        message: errorMessageZh({ code: "network_error", status: 0 }),
        details: { cause: String(error?.message ?? error) },
        etag: null,
        raw: null
      };
    }
    const etag = headerGet(response.headers, "etag");
    if (response.status === 304) {
      return { ok: true, status: 304, notModified: true, etag, data: null, revision: null, json: null };
    }
    let json = null;
    try {
      json = await response.json();
    } catch {
      json = null;
    }
    if (!response.ok || !json || json.ok !== true) {
      return normalizeApiError({ status: response.status, json, etag });
    }
    return {
      ok: true,
      status: response.status,
      notModified: false,
      etag,
      data: json.data === void 0 ? null : json.data,
      revision: json.revision ?? null,
      json
    };
  }
  const encode = (value) => encodeURIComponent(String(value));
  return {
    request,
    getState({ ifNoneMatch } = {}) {
      return request("GET", "/state", { ifNoneMatch });
    },
    ping() {
      return request("GET", "/ping");
    },
    getArticle(id) {
      return request("GET", `/articles/${encode(id)}`);
    },
    getPublication(id) {
      return request("GET", `/publications/${encode(id)}`);
    },
    getJob(id) {
      return request("GET", `/jobs/${encode(id)}`);
    },
    getJobLog(id, { offset, limit } = {}) {
      const qs = [];
      if (Number.isInteger(offset)) qs.push(`offset=${offset}`);
      if (Number.isInteger(limit)) qs.push(`limit=${limit}`);
      return request("GET", `/jobs/${encode(id)}/log${qs.length ? `?${qs.join("&")}` : ""}`);
    },
    getBackups() {
      return request("GET", "/backups");
    },
    createIdea(payload) {
      return request("POST", "/ideas", { body: payload });
    },
    updateArticle(id, payload) {
      return request("POST", `/articles/${encode(id)}`, { body: payload });
    },
    updateArticleStatus(id, payload) {
      return request("POST", `/articles/${encode(id)}/status`, { body: payload });
    },
    preflightArticle(id, payload = {}) {
      return request("POST", `/articles/${encode(id)}/preflight`, { body: payload });
    },
    prepareArticle(id, payload) {
      return request("POST", `/articles/${encode(id)}/prepare`, { body: payload });
    },
    reviewArticle(id, payload) {
      return request("POST", `/articles/${encode(id)}/review`, { body: payload });
    },
    requestPublication(payload) {
      return request("POST", "/publications/request", { body: payload });
    },
    challengeGateA(publicationId) {
      return request("POST", `/publications/${encode(publicationId)}/gate-a-challenge`, { body: {} });
    },
    challengeGateB(publicationId) {
      return request("POST", `/publications/${encode(publicationId)}/gate-b-challenge`, { body: {} });
    },
    confirmGate(publicationId, gate, token) {
      return request("POST", `/publications/${encode(publicationId)}/confirm`, { body: { gate, token } });
    },
    cancelPublication(publicationId, reason) {
      return request("POST", `/publications/${encode(publicationId)}/cancel`, { body: reason ? { reason } : {} });
    },
    verifyPublication(publicationId) {
      return request("POST", `/publications/${encode(publicationId)}/verify`, { body: {} });
    },
    markPublished(payload) {
      return request("POST", "/publications/mark-published", { body: payload });
    },
    addArticleLink(articleId, payload) {
      return request("POST", `/articles/${encode(articleId)}/links`, { body: payload });
    },
    deleteLink(linkId) {
      return request("POST", `/links/${encode(linkId)}/delete`, { body: {} });
    },
    createTask(payload) {
      return request("POST", "/tasks", { body: payload });
    },
    updateTask(taskId, payload) {
      return request("POST", `/tasks/${encode(taskId)}`, { body: payload });
    }
  };
}
function createPoller({
  poll,
  intervalMs = 2500,
  schedule = (fn, ms) => globalThis.setTimeout(fn, ms),
  cancel = (handle) => globalThis.clearTimeout(handle),
  onResult,
  onError,
  immediate = true
} = {}) {
  let stopped = false;
  let handle = null;
  let inFlight = false;
  const scheduleNext = () => {
    if (stopped) return;
    handle = schedule(() => {
      tick();
    }, intervalMs);
  };
  const tick = async () => {
    if (stopped || inFlight) return;
    inFlight = true;
    try {
      const result = await poll();
      if (!stopped && typeof onResult === "function") onResult(result);
    } catch (error) {
      if (!stopped && typeof onError === "function") onError(error);
    } finally {
      inFlight = false;
      scheduleNext();
    }
  };
  return {
    start() {
      if (stopped) return;
      if (immediate) tick();
      else handle = schedule(() => {
        tick();
      }, intervalMs);
    },
    stop() {
      stopped = true;
      if (handle !== null) {
        try {
          cancel(handle);
        } catch {
        }
        handle = null;
      }
    },
    tick,
    isStopped: () => stopped
  };
}
function defaultSleep(ms) {
  return new Promise((resolve) => {
    globalThis.setTimeout(resolve, ms);
  });
}
async function pollJob(jobId, { api, intervalMs = 500, maxAttempts = 1200, sleep = defaultSleep, onUpdate } = {}) {
  let last = null;
  for (let attempt = 0; attempt < maxAttempts; attempt += 1) {
    const response = await api.getJob(jobId);
    if (!response.ok) return { status: "error", job: last, error: response };
    last = response.data;
    if (typeof onUpdate === "function") onUpdate(last);
    if (TERMINAL_JOB_STATUSES.includes(last?.status)) return { status: last.status, job: last, error: null };
    if (attempt < maxAttempts - 1) await sleep(intervalMs);
  }
  return { status: "timeout", job: last, error: normalizeApiError({ status: 504, json: { code: "external_timeout", message: "job poll timeout" } }) };
}

// src/client/pages/Dashboard.jsx
var React = __toESM(require("react"), 1);
var import_jsx_runtime = require("react/jsx-runtime");
function Stat({ label, value }) {
  return /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", { style: { border: "1px solid var(--dsw-alias-border-secondary, rgba(128,128,128,0.3))", borderRadius: 8, padding: "10px 12px", minWidth: 110 }, children: [
    /* @__PURE__ */ (0, import_jsx_runtime.jsx)("div", { style: { fontSize: 11, opacity: 0.7 }, children: label }),
    /* @__PURE__ */ (0, import_jsx_runtime.jsx)("div", { style: { fontSize: 18, fontWeight: 600 }, children: value })
  ] });
}
function Dashboard({ state, onRefresh, onOpenArticle, onOpenPublish }) {
  const data = state?.data;
  if (!data) return /* @__PURE__ */ (0, import_jsx_runtime.jsx)("div", { "data-pcw-view": "dashboard", style: { fontSize: 13 }, children: "等待状态数据…" });
  const activeJobs = data.jobs?.active ?? [];
  const recentJobs = (data.jobs?.recent ?? []).slice(0, 8);
  return /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", { "data-pcw-view": "dashboard", style: { display: "flex", flexDirection: "column", gap: 12 }, children: [
    /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", { style: { display: "flex", gap: 8, alignItems: "center" }, children: [
      /* @__PURE__ */ (0, import_jsx_runtime.jsx)("strong", { style: { fontSize: 15 }, children: "总览" }),
      /* @__PURE__ */ (0, import_jsx_runtime.jsx)("button", { type: "button", onClick: onRefresh, children: "刷新状态" }),
      /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("span", { style: { fontSize: 11, opacity: 0.7 }, children: [
        "revision ",
        data.revision,
        " · 服务器时间 ",
        data.serverTime ? new Date(data.serverTime).toLocaleString() : "—"
      ] })
    ] }),
    /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", { style: { display: "flex", gap: 10, flexWrap: "wrap" }, children: [
      /* @__PURE__ */ (0, import_jsx_runtime.jsx)(Stat, { label: "选题", value: (data.ideas ?? []).length }),
      /* @__PURE__ */ (0, import_jsx_runtime.jsx)(Stat, { label: "文章", value: (data.articles ?? []).length }),
      /* @__PURE__ */ (0, import_jsx_runtime.jsx)(Stat, { label: "任务", value: (data.tasks ?? []).length }),
      /* @__PURE__ */ (0, import_jsx_runtime.jsx)(Stat, { label: "渠道", value: (data.channels ?? []).length }),
      /* @__PURE__ */ (0, import_jsx_runtime.jsx)(Stat, { label: "活动任务", value: activeJobs.length }),
      /* @__PURE__ */ (0, import_jsx_runtime.jsx)(Stat, { label: "备份", value: (data.backups ?? []).length })
    ] }),
    /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", { style: { display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(260px, 1fr))", gap: 10 }, children: [
      /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", { style: { border: "1px solid var(--dsw-alias-border-secondary, rgba(128,128,128,0.3))", borderRadius: 8, padding: 10 }, children: [
        /* @__PURE__ */ (0, import_jsx_runtime.jsx)("strong", { style: { fontSize: 13 }, children: "最近文章" }),
        /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("ul", { style: { margin: "6px 0 0", paddingLeft: 18, fontSize: 12, display: "flex", flexDirection: "column", gap: 4 }, children: [
          (data.articles ?? []).slice(0, 8).map((article) => /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("li", { children: [
            /* @__PURE__ */ (0, import_jsx_runtime.jsx)("button", { type: "button", onClick: () => onOpenArticle?.(article.id), children: article.title }),
            /* @__PURE__ */ (0, import_jsx_runtime.jsx)("span", { style: { marginLeft: 6, opacity: 0.75 }, children: article.status })
          ] }, article.id)),
          (data.articles ?? []).length === 0 && /* @__PURE__ */ (0, import_jsx_runtime.jsx)("li", { style: { opacity: 0.7 }, children: "暂无文章" })
        ] })
      ] }),
      /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", { style: { border: "1px solid var(--dsw-alias-border-secondary, rgba(128,128,128,0.3))", borderRadius: 8, padding: 10 }, children: [
        /* @__PURE__ */ (0, import_jsx_runtime.jsx)("strong", { style: { fontSize: 13 }, children: "最近任务" }),
        /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("ul", { style: { margin: "6px 0 0", paddingLeft: 18, fontSize: 12, display: "flex", flexDirection: "column", gap: 4 }, children: [
          recentJobs.map((job) => /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("li", { children: [
            job.type,
            " · ",
            job.status,
            " ",
            /* @__PURE__ */ (0, import_jsx_runtime.jsx)("button", { type: "button", onClick: () => onOpenPublish?.(job.articleId, job.publicationId), disabled: !job.articleId, children: "查看发布" })
          ] }, job.id)),
          recentJobs.length === 0 && /* @__PURE__ */ (0, import_jsx_runtime.jsx)("li", { style: { opacity: 0.7 }, children: "暂无任务" })
        ] })
      ] })
    ] })
  ] });
}

// src/client/pages/Ideas.jsx
var React2 = __toESM(require("react"), 1);
var import_jsx_runtime2 = require("react/jsx-runtime");
function Ideas({ state }) {
  const ideas = state?.data?.ideas ?? [];
  return /* @__PURE__ */ (0, import_jsx_runtime2.jsxs)("div", { "data-pcw-view": "ideas", style: { display: "flex", flexDirection: "column", gap: 10 }, children: [
    /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("strong", { style: { fontSize: 15 }, children: "选题池" }),
    /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("div", { style: { overflowX: "auto" }, children: /* @__PURE__ */ (0, import_jsx_runtime2.jsxs)("table", { style: { borderCollapse: "collapse", fontSize: 12, width: "100%" }, children: [
      /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("thead", { children: /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("tr", { children: ["标题", "栏目", "状态", "核心角度", "素材/切入点", "视觉设计"].map((head) => /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("th", { style: { textAlign: "left", borderBottom: "1px solid var(--dsw-alias-border-secondary, rgba(128,128,128,0.3))", padding: "6px 8px" }, children: head }, head)) }) }),
      /* @__PURE__ */ (0, import_jsx_runtime2.jsxs)("tbody", { children: [
        ideas.map((idea) => /* @__PURE__ */ (0, import_jsx_runtime2.jsxs)("tr", { "data-pcw-idea": idea.id, children: [
          /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("td", { style: { padding: "6px 8px", borderBottom: "1px solid var(--dsw-alias-border-secondary, rgba(128,128,128,0.15))" }, children: idea.title }),
          /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("td", { style: { padding: "6px 8px" }, children: idea.column || "—" }),
          /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("td", { style: { padding: "6px 8px" }, children: idea.status }),
          /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("td", { style: { padding: "6px 8px" }, children: idea.angle || "—" }),
          /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("td", { style: { padding: "6px 8px" }, children: idea.sourceRefs || "—" }),
          /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("td", { style: { padding: "6px 8px" }, children: idea.visualNote || "—" })
        ] }, idea.id)),
        ideas.length === 0 && /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("tr", { children: /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("td", { colSpan: 6, style: { padding: 8, opacity: 0.7 }, children: "暂无选题，可通过 /ideas/import 或工具导入。" }) })
      ] })
    ] }) })
  ] });
}

// src/client/pages/Pipeline.jsx
var React3 = __toESM(require("react"), 1);
var import_jsx_runtime3 = require("react/jsx-runtime");
var COLUMNS = [
  ["idea", "想法"],
  ["outline", "大纲"],
  ["drafting", "写作"],
  ["in_review", "审校"],
  ["ready", "就绪"],
  ["publishing", "发布中"],
  ["published", "已发布"],
  ["needs_revision", "需修订"],
  ["archived", "归档"]
];
function Pipeline({ state, onOpenArticle }) {
  const articles = state?.data?.articles ?? [];
  return /* @__PURE__ */ (0, import_jsx_runtime3.jsxs)("div", { "data-pcw-view": "pipeline", style: { display: "flex", flexDirection: "column", gap: 10 }, children: [
    /* @__PURE__ */ (0, import_jsx_runtime3.jsx)("strong", { style: { fontSize: 15 }, children: "文章流水线" }),
    /* @__PURE__ */ (0, import_jsx_runtime3.jsx)("div", { style: { display: "flex", gap: 8, overflowX: "auto", alignItems: "flex-start" }, children: COLUMNS.map(([status, label]) => {
      const items = articles.filter((article) => article.status === status);
      return /* @__PURE__ */ (0, import_jsx_runtime3.jsxs)("div", { "data-pcw-pipeline-column": status, style: { minWidth: 150, border: "1px solid var(--dsw-alias-border-secondary, rgba(128,128,128,0.3))", borderRadius: 8, padding: 8 }, children: [
        /* @__PURE__ */ (0, import_jsx_runtime3.jsxs)("div", { style: { fontSize: 12, fontWeight: 600, marginBottom: 6 }, children: [
          label,
          "（",
          items.length,
          "）"
        ] }),
        /* @__PURE__ */ (0, import_jsx_runtime3.jsx)("div", { style: { display: "flex", flexDirection: "column", gap: 6 }, children: items.map((article) => /* @__PURE__ */ (0, import_jsx_runtime3.jsx)("button", { type: "button", "data-pcw-article-card": article.id, onClick: () => onOpenArticle?.(article.id), style: { textAlign: "left" }, children: article.title }, article.id)) })
      ] }, status);
    }) })
  ] });
}

// src/client/pages/ArticleDetail.jsx
var React5 = __toESM(require("react"), 1);

// src/client/components/AiAssistEntry.jsx
var React4 = __toESM(require("react"), 1);

// src/client/aiAssistPrompt.js
var CONTENT_TOOLS = [
  "content_list_ideas",
  "content_create_idea",
  "content_update_idea",
  "content_list_articles",
  "content_get_article",
  "content_get_version",
  "content_create_article",
  "content_refresh_yuque",
  "content_preflight",
  "content_prepare_channel",
  "content_import_topic_pool",
  "content_request_publish",
  "content_list_tasks",
  "content_update_task",
  "content_add_comment",
  "content_list_channels",
  "content_get_job",
  "content_get_job_log"
];
function buildAiAssistPrompt({ article, tasks = [], versions = [] } = {}) {
  const title = article?.title ?? "（未选择文章）";
  const status = article?.status ?? "unknown";
  const currentVersion = versions.find((v) => v.id === article?.currentVersionId) ?? versions[0] ?? null;
  const reviseTasks = (tasks ?? []).filter((task) => task.type === "revise");
  const affected = [...new Set(reviseTasks.flatMap((task) => task.channelIds ?? []).filter(Boolean))];
  const lines = [
    "你是个人内容工作台的人工辅助协作者。请只基于下列本地上下文给出建议；不要编造已发布事实。",
    "",
    `文章标题：${title}`,
    `文章状态：${status}`,
    `当前版本：${currentVersion ? `${currentVersion.id}（v${currentVersion.versionNo ?? "?"}，hash ${String(currentVersion.contentHash ?? "").slice(0, 12)}）` : "无"}`,
    `需要修订：${article?.needsRevision || article?.status === "needs_revision" || article?.sourceUpdated || reviseTasks.length > 0 ? "是" : "否"}`,
    `受影响渠道：${affected.length > 0 ? affected.join(", ") : "（无）"}`,
    `修订任务：${reviseTasks.length > 0 ? reviseTasks.map((task) => `${task.title || task.id}（${task.status}）`).join("；") : "无"}`,
    ...reviseTasks.map((task) => `  - 任务 ${task.id || task.title}：旧版本 ${task.fromVersionId || "—"} → 新版本 ${task.relatedVersionId || "—"}；受影响渠道 ${(task.channelIds ?? []).join("、") || "—"}`),
    "",
    "可用 content_* 工具（共 18 个；以只读查询、本地准备为主；AI 只能调用这些工具，不能执行 confirm/deploy/mark-published/凭证写/恢复/删除）：",
    CONTENT_TOOLS.join("、"),
    "",
    "重要约束：",
    "- 发布需人工确认：AI 不能确认 Gate A/B、不能 deploy、不能回填发布链接（mark-published）、不能写凭证。",
    "- 所有发布动作都必须由人工在工作台确认；AI 不得绕过预检/审校门禁。",
    "- 不要请求或输出任何密钥、token、Cookie；不要尝试绕过预检/审校门禁。",
    "- 如需修改文章，请给出具体修订建议/清单，由人工在语雀或工作台完成并重新预检。",
    "- 输出语言：中文。"
  ];
  return lines.join("\n");
}
async function copyPromptText(prompt, clipboard) {
  try {
    if (clipboard && typeof clipboard.writeText === "function") {
      await clipboard.writeText(prompt);
      return true;
    }
  } catch {
  }
  return false;
}
async function openAiAssistSession({ prompt = "", hostBridge = null, clipboard = null, copy = copyPromptText } = {}) {
  const opener = hostBridge && typeof hostBridge.openSession === "function" ? hostBridge.openSession.bind(hostBridge) : null;
  if (!opener) {
    const copied = await copy(prompt, clipboard);
    return {
      opened: false,
      copied,
      promptVisible: true,
      status: copied ? "未检测到可用的 DSH 会话接口，已降级为复制提示词；请手动打开 DSH 会话并粘贴提示词" : "未检测到可用的 DSH 会话接口，已显示只读提示词；请手动复制后打开 DSH 会话"
    };
  }
  try {
    const result = await opener({ prompt });
    if (result === false || result && typeof result === "object" && result.ok === false) {
      const copied = await copy(prompt, clipboard);
      return {
        opened: false,
        copied,
        promptVisible: true,
        status: copied ? "DSH 会话接口暂不可用，已降级为复制提示词；请手动打开 DSH 会话并粘贴提示词" : "DSH 会话接口暂不可用，已显示只读提示词；请手动复制后打开 DSH 会话"
      };
    }
    return { opened: true, copied: false, promptVisible: false, status: "已通过宿主接口请求打开 DSH 会话" };
  } catch {
    const copied = await copy(prompt, clipboard);
    return {
      opened: false,
      copied,
      promptVisible: true,
      status: copied ? "打开 DSH 会话失败，已降级为复制提示词；请手动打开 DSH 会话并粘贴提示词" : "打开 DSH 会话失败，已显示只读提示词；请手动复制后打开 DSH 会话"
    };
  }
}

// src/client/components/AiAssistEntry.jsx
var import_jsx_runtime4 = require("react/jsx-runtime");
function AiAssistEntry({ article, tasks = [], versions = [], hostBridge = null }) {
  const [promptVisible, setPromptVisible] = React4.useState(false);
  const [status, setStatus] = React4.useState("");
  const prompt = React4.useMemo(() => buildAiAssistPrompt({ article, tasks, versions }), [article, tasks, versions]);
  const getClipboard = () => typeof navigator !== "undefined" && navigator.clipboard ? navigator.clipboard : null;
  const copyPrompt = async () => {
    const copied = await copyPromptText(prompt, getClipboard());
    setPromptVisible(true);
    setStatus(copied ? "提示词已复制，可粘贴到 DSH 会话" : "无法自动复制，已显示只读提示词，请手动复制");
  };
  const openSession = async () => {
    const result = await openAiAssistSession({
      prompt,
      hostBridge: hostBridge ?? (typeof window !== "undefined" ? window.__PCW_HOST_BRIDGE__ : null),
      clipboard: getClipboard()
    });
    if (result.promptVisible) setPromptVisible(true);
    setStatus(result.status);
  };
  return /* @__PURE__ */ (0, import_jsx_runtime4.jsxs)("div", { "data-pcw-ai-assist": "", style: { border: "1px solid var(--dsw-alias-border-secondary, rgba(128,128,128,0.3))", borderRadius: 8, padding: 10, display: "flex", flexDirection: "column", gap: 6 }, children: [
    /* @__PURE__ */ (0, import_jsx_runtime4.jsx)("strong", { children: "AI 辅助" }),
    /* @__PURE__ */ (0, import_jsx_runtime4.jsx)("div", { style: { opacity: 0.8 }, children: "准备含文章上下文、可用 content_* 工具与「发布需人工确认」约束的提示词；宿主未提供可验证会话接口时自动降级为复制提示词/显示只读提示词。工作台不内嵌 AI 生成，不保存密钥，也不允许 AI 代为确认/发布。" }),
    /* @__PURE__ */ (0, import_jsx_runtime4.jsxs)("div", { style: { display: "flex", gap: 6, flexWrap: "wrap" }, children: [
      /* @__PURE__ */ (0, import_jsx_runtime4.jsx)("button", { type: "button", "data-pcw-ai-open": "", onClick: openSession, children: "打开 DSH 会话" }),
      /* @__PURE__ */ (0, import_jsx_runtime4.jsx)("button", { type: "button", "data-pcw-ai-copy": "", onClick: copyPrompt, children: "复制提示词" }),
      /* @__PURE__ */ (0, import_jsx_runtime4.jsx)("button", { type: "button", "data-pcw-ai-prompt-toggle": "", onClick: () => setPromptVisible((v) => !v), children: promptVisible ? "收起提示词" : "查看提示词" })
    ] }),
    status && /* @__PURE__ */ (0, import_jsx_runtime4.jsx)("div", { "data-pcw-ai-status": "", role: "status", children: status }),
    promptVisible && /* @__PURE__ */ (0, import_jsx_runtime4.jsx)("textarea", { "data-pcw-ai-prompt": "", readOnly: true, value: prompt, rows: 10, style: { width: "100%", fontFamily: "monospace", fontSize: 11 } })
  ] });
}

// src/client/pages/ArticleDetail.jsx
var import_jsx_runtime5 = require("react/jsx-runtime");
var LINK_KINDS = [
  { id: "external", label: "外部链接" },
  { id: "requirement", label: "需求" },
  { id: "engineering", label: "工程" }
];
var TASK_NEXT = { todo: "doing", doing: "review", review: "done", blocked: "doing", done: "todo" };
var TASK_STATUSES = ["todo", "doing", "blocked", "review", "done"];
function ArticleDetail({ api, state, articleId, onBack, onOpenPublish }) {
  const [detail, setDetail] = React5.useState(null);
  const [error, setError] = React5.useState(null);
  const [linkForm, setLinkForm] = React5.useState({ kind: "external", label: "", url: "" });
  const [linkFeedback, setLinkFeedback] = React5.useState("");
  const [taskFeedback, setTaskFeedback] = React5.useState("");
  const [busy, setBusy] = React5.useState(false);
  const articleFromState = (state?.data?.articles ?? []).find((article2) => article2.id === articleId) ?? null;
  const reload = React5.useCallback(async () => {
    if (!api || !articleId) return;
    const response = await api.getArticle(articleId);
    if (response.ok) {
      setError(null);
      setDetail(response.data);
    } else setError(response);
  }, [api, articleId]);
  React5.useEffect(() => {
    if (!api || !articleId) {
      setDetail(articleFromState);
      return void 0;
    }
    let alive = true;
    api.getArticle(articleId).then((response) => {
      if (!alive) return;
      if (!response.ok) {
        setError(response);
        setDetail(articleFromState);
      } else {
        setError(null);
        setDetail(response.data);
      }
    });
    return () => {
      alive = false;
    };
  }, [api, articleId]);
  if (!articleId) {
    return /* @__PURE__ */ (0, import_jsx_runtime5.jsx)("div", { "data-pcw-view": "article", style: { fontSize: 13, opacity: 0.8 }, children: "从总览或文章流水线选择一篇文章查看版本、审校、渠道发布与评论。" });
  }
  const article = detail ?? articleFromState;
  if (!article) return /* @__PURE__ */ (0, import_jsx_runtime5.jsx)("div", { "data-pcw-view": "article", children: "文章详情加载中…" });
  const tasks = article.tasks ?? [];
  const reviseTasks = tasks.filter((task) => task.type === "revise");
  const affectedChannels = [...new Set(reviseTasks.flatMap((task) => task.channelIds ?? []).filter(Boolean))];
  const addLink = async () => {
    if (!api || busy) return;
    setBusy(true);
    setLinkFeedback("");
    const response = await api.addArticleLink(article.id, { kind: linkForm.kind, label: linkForm.label, url: linkForm.url });
    if (response.ok) {
      setLinkForm({ kind: linkForm.kind, label: "", url: "" });
      setLinkFeedback("外部链接已添加");
      await reload();
    } else {
      setError(response);
      setLinkFeedback(response.message || "添加失败");
    }
    setBusy(false);
  };
  const removeLink = async (linkId) => {
    if (!api || busy) return;
    setBusy(true);
    const response = await api.deleteLink(linkId);
    if (response.ok) {
      setLinkFeedback("外部链接已删除");
      await reload();
    } else setError(response);
    setBusy(false);
  };
  const updateTaskStatus = async (task, status) => {
    if (!api || busy) return;
    setBusy(true);
    setTaskFeedback("");
    const response = await api.updateTask(task.id, { status, ifRevision: task.revision });
    if (response.ok) {
      setTaskFeedback(`任务已更新为 ${status}`);
      await reload();
    } else setError(response);
    setBusy(false);
  };
  return /* @__PURE__ */ (0, import_jsx_runtime5.jsxs)("div", { "data-pcw-view": "article", "data-pcw-article-detail": article.id, style: { display: "flex", flexDirection: "column", gap: 10, fontSize: 12 }, children: [
    /* @__PURE__ */ (0, import_jsx_runtime5.jsxs)("div", { style: { display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }, children: [
      /* @__PURE__ */ (0, import_jsx_runtime5.jsx)("strong", { style: { fontSize: 15 }, children: article.title }),
      /* @__PURE__ */ (0, import_jsx_runtime5.jsx)("span", { "data-pcw-article-status": "", children: article.status }),
      (article.sourceUpdated || article.status === "needs_revision") && /* @__PURE__ */ (0, import_jsx_runtime5.jsx)("span", { "data-pcw-revision-hint": "", style: { color: "#b26a00" }, children: "源已更新 / 需修订" }),
      /* @__PURE__ */ (0, import_jsx_runtime5.jsx)("button", { type: "button", onClick: onBack, children: "返回" }),
      /* @__PURE__ */ (0, import_jsx_runtime5.jsx)("button", { type: "button", onClick: () => onOpenPublish?.(article.id), children: "打开发布执行" })
    ] }),
    error && /* @__PURE__ */ (0, import_jsx_runtime5.jsx)("div", { role: "alert", children: error.message }),
    /* @__PURE__ */ (0, import_jsx_runtime5.jsxs)("div", { children: [
      "slug：",
      article.slug,
      " · yuqueDocId：",
      article.yuqueDocId || "—",
      " · canonicalUrl：",
      article.canonicalUrl || "—"
    ] }),
    (article.status === "needs_revision" || article.sourceUpdated || reviseTasks.length > 0) && /* @__PURE__ */ (0, import_jsx_runtime5.jsxs)("div", { "data-pcw-revision-panel": "", style: { border: "1px solid #d9a441", borderRadius: 8, padding: 8 }, children: [
      /* @__PURE__ */ (0, import_jsx_runtime5.jsx)("strong", { children: "修订提示" }),
      /* @__PURE__ */ (0, import_jsx_runtime5.jsxs)("div", { children: [
        "文章需修订：受影响渠道 ",
        affectedChannels.length > 0 ? affectedChannels.join("、") : "（无指定渠道）"
      ] }),
      reviseTasks.map((task) => /* @__PURE__ */ (0, import_jsx_runtime5.jsxs)("div", { children: [
        "旧版本 ",
        task.fromVersionId || "—",
        " → 新版本 ",
        task.relatedVersionId || "—",
        " · 渠道 ",
        (task.channelIds ?? []).join("、") || "—"
      ] }, task.id)),
      /* @__PURE__ */ (0, import_jsx_runtime5.jsx)("button", { type: "button", onClick: () => onOpenPublish?.(article.id), children: "前往发布执行" })
    ] }),
    /* @__PURE__ */ (0, import_jsx_runtime5.jsxs)("div", { children: [
      /* @__PURE__ */ (0, import_jsx_runtime5.jsxs)("strong", { children: [
        "版本（",
        (article.versions ?? []).length,
        "）"
      ] }),
      /* @__PURE__ */ (0, import_jsx_runtime5.jsxs)("ul", { children: [
        (article.versions ?? []).map((version) => /* @__PURE__ */ (0, import_jsx_runtime5.jsxs)("li", { children: [
          "v",
          version.versionNo,
          " · ",
          version.contentHash?.slice(0, 12),
          "… · ",
          version.source,
          " · ",
          version.summary || "（无摘要）"
        ] }, version.id)),
        (article.versions ?? []).length === 0 && /* @__PURE__ */ (0, import_jsx_runtime5.jsx)("li", { children: "暂无版本" })
      ] })
    ] }),
    /* @__PURE__ */ (0, import_jsx_runtime5.jsxs)("div", { children: [
      /* @__PURE__ */ (0, import_jsx_runtime5.jsxs)("strong", { children: [
        "发布记录（",
        (article.publications ?? []).length,
        "）"
      ] }),
      /* @__PURE__ */ (0, import_jsx_runtime5.jsxs)("ul", { children: [
        (article.publications ?? []).map((publication) => /* @__PURE__ */ (0, import_jsx_runtime5.jsxs)("li", { children: [
          publication.channelId,
          " · ",
          publication.status,
          " · Gate A：",
          publication.gateAConfirmedAt ? "已确认" : "未确认",
          " / Gate B：",
          publication.gateBConfirmedAt ? "已确认" : "未确认",
          publication.targetUrl ? ` · ${publication.targetUrl}` : ""
        ] }, publication.id)),
        (article.publications ?? []).length === 0 && /* @__PURE__ */ (0, import_jsx_runtime5.jsx)("li", { children: "暂无发布记录" })
      ] })
    ] }),
    /* @__PURE__ */ (0, import_jsx_runtime5.jsxs)("div", { "data-pcw-task-board": "", children: [
      /* @__PURE__ */ (0, import_jsx_runtime5.jsxs)("strong", { children: [
        "修订任务与内容任务（",
        tasks.length,
        "）"
      ] }),
      taskFeedback && /* @__PURE__ */ (0, import_jsx_runtime5.jsx)("div", { role: "status", children: taskFeedback }),
      /* @__PURE__ */ (0, import_jsx_runtime5.jsxs)("ul", { children: [
        tasks.map((task) => /* @__PURE__ */ (0, import_jsx_runtime5.jsxs)("li", { "data-pcw-task": task.id, children: [
          /* @__PURE__ */ (0, import_jsx_runtime5.jsxs)("span", { children: [
            task.title,
            " · ",
            task.type === "revise" ? "修订" : "内容",
            " · ",
            task.status
          ] }),
          task.owner ? ` · 负责人 ${task.owner}` : "",
          task.blockedReason ? ` · 阻塞：${task.blockedReason}` : "",
          Array.isArray(task.channelIds) && task.channelIds.length > 0 ? ` · 渠道 ${task.channelIds.join("、")}` : "",
          task.fromVersionId || task.relatedVersionId ? ` · 版本 ${task.fromVersionId || "—"} → ${task.relatedVersionId || "—"}` : "",
          /* @__PURE__ */ (0, import_jsx_runtime5.jsx)("select", { "aria-label": `任务状态 ${task.title}`, value: task.status, onChange: (event) => updateTaskStatus(task, event.target.value), disabled: busy, children: TASK_STATUSES.map((status) => /* @__PURE__ */ (0, import_jsx_runtime5.jsx)("option", { value: status, children: status }, status)) }),
          /* @__PURE__ */ (0, import_jsx_runtime5.jsx)("button", { type: "button", disabled: busy, onClick: () => updateTaskStatus(task, TASK_NEXT[task.status] ?? "in_progress"), children: "流转任务状态" })
        ] }, task.id)),
        tasks.length === 0 && /* @__PURE__ */ (0, import_jsx_runtime5.jsx)("li", { children: "暂无任务" })
      ] })
    ] }),
    /* @__PURE__ */ (0, import_jsx_runtime5.jsxs)("div", { "data-pcw-links-panel": "", children: [
      /* @__PURE__ */ (0, import_jsx_runtime5.jsxs)("strong", { children: [
        "外部链接（",
        (article.externalLinks ?? []).length,
        "）"
      ] }),
      linkFeedback && /* @__PURE__ */ (0, import_jsx_runtime5.jsx)("div", { role: "status", children: linkFeedback }),
      /* @__PURE__ */ (0, import_jsx_runtime5.jsxs)("ul", { children: [
        (article.externalLinks ?? []).map((link) => /* @__PURE__ */ (0, import_jsx_runtime5.jsxs)("li", { children: [
          link.label || link.kind,
          "（",
          link.kind,
          "）：",
          link.url,
          /* @__PURE__ */ (0, import_jsx_runtime5.jsx)("button", { type: "button", disabled: busy, onClick: () => removeLink(link.id), children: "删除链接" })
        ] }, link.id)),
        (article.externalLinks ?? []).length === 0 && /* @__PURE__ */ (0, import_jsx_runtime5.jsx)("li", { children: "暂无外部链接" })
      ] }),
      /* @__PURE__ */ (0, import_jsx_runtime5.jsxs)("div", { style: { display: "flex", gap: 6, flexWrap: "wrap", alignItems: "center" }, children: [
        /* @__PURE__ */ (0, import_jsx_runtime5.jsx)("select", { "aria-label": "链接类型", value: linkForm.kind, onChange: (event) => setLinkForm({ ...linkForm, kind: event.target.value }), children: LINK_KINDS.map((kind) => /* @__PURE__ */ (0, import_jsx_runtime5.jsx)("option", { value: kind.id, children: kind.label }, kind.id)) }),
        /* @__PURE__ */ (0, import_jsx_runtime5.jsx)("input", { "aria-label": "链接名称", placeholder: "链接名称", value: linkForm.label, onChange: (event) => setLinkForm({ ...linkForm, label: event.target.value }) }),
        /* @__PURE__ */ (0, import_jsx_runtime5.jsx)("input", { "aria-label": "链接地址", placeholder: "https://...", value: linkForm.url, onChange: (event) => setLinkForm({ ...linkForm, url: event.target.value }) }),
        /* @__PURE__ */ (0, import_jsx_runtime5.jsx)("button", { type: "button", disabled: busy, onClick: addLink, children: "添加外部链接" })
      ] })
    ] }),
    /* @__PURE__ */ (0, import_jsx_runtime5.jsxs)("div", { children: [
      /* @__PURE__ */ (0, import_jsx_runtime5.jsxs)("strong", { children: [
        "评论（",
        (article.comments ?? []).length,
        "）"
      ] }),
      /* @__PURE__ */ (0, import_jsx_runtime5.jsx)("ul", { children: (article.comments ?? []).map((comment) => /* @__PURE__ */ (0, import_jsx_runtime5.jsxs)("li", { children: [
        comment.authorId,
        "：",
        comment.body
      ] }, comment.id)) })
    ] }),
    /* @__PURE__ */ (0, import_jsx_runtime5.jsx)(AiAssistEntry, { article, tasks, versions: article.versions ?? [] })
  ] });
}

// src/client/pages/PublishRun.jsx
var React10 = __toESM(require("react"), 1);

// src/client/components/PreflightList.jsx
var React6 = __toESM(require("react"), 1);
var import_jsx_runtime6 = require("react/jsx-runtime");
var GATE_LABELS = { site: "站点", export: "导出", manual: "人工", draft_push: "草稿推送（后置）" };
function PreflightList({ results = [], compact = false }) {
  if (!Array.isArray(results) || results.length === 0) {
    return /* @__PURE__ */ (0, import_jsx_runtime6.jsx)("div", { "data-pcw-preflight-empty": "", style: { fontSize: 12, opacity: 0.75 }, children: "暂无预检结果。" });
  }
  return /* @__PURE__ */ (0, import_jsx_runtime6.jsx)("div", { "data-pcw-preflight-list": "", style: { display: "flex", flexDirection: "column", gap: 8 }, children: results.map((result) => /* @__PURE__ */ (0, import_jsx_runtime6.jsxs)("div", { "data-pcw-preflight-channel": result.channelId, style: { border: "1px solid var(--dsw-alias-border-secondary, rgba(128,128,128,0.3))", borderRadius: 8, padding: 10 }, children: [
    /* @__PURE__ */ (0, import_jsx_runtime6.jsxs)("div", { style: { display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }, children: [
      /* @__PURE__ */ (0, import_jsx_runtime6.jsx)("strong", { style: { fontSize: 13 }, children: result.channelId }),
      /* @__PURE__ */ (0, import_jsx_runtime6.jsxs)("span", { style: { fontSize: 12, opacity: 0.75 }, children: [
        "adapter: ",
        result.adapterId
      ] }),
      Object.entries(result.gateStatus ?? {}).map(([gate, pass]) => /* @__PURE__ */ (0, import_jsx_runtime6.jsxs)("span", { "data-pcw-gate": gate, style: { fontSize: 11, padding: "2px 6px", borderRadius: 10, background: pass ? "rgba(40,160,90,0.15)" : "rgba(200,50,50,0.15)" }, children: [
        GATE_LABELS[gate] ?? gate,
        ": ",
        pass ? "通过" : "阻断"
      ] }, gate))
    ] }),
    !compact && /* @__PURE__ */ (0, import_jsx_runtime6.jsx)("ul", { style: { margin: "8px 0 0", paddingLeft: 18, fontSize: 12, display: "flex", flexDirection: "column", gap: 4 }, children: (result.checks ?? []).map((check, index) => /* @__PURE__ */ (0, import_jsx_runtime6.jsxs)("li", { "data-pcw-check-id": check.id, "data-pcw-check-severity": check.severity, style: { opacity: check.severity === "info" ? 0.75 : 1 }, children: [
      /* @__PURE__ */ (0, import_jsx_runtime6.jsx)("span", { style: { fontWeight: check.severity === "block" ? 600 : 400 }, children: check.severity === "block" ? "阻断" : check.severity === "warn" ? "提醒" : "信息" }),
      " · ",
      check.id,
      "：",
      check.message
    ] }, `${check.id}-${index}`)) })
  ] }, result.channelId)) });
}

// src/client/components/ConfirmDialog.jsx
var React8 = __toESM(require("react"), 1);

// src/client/components/JobLog.jsx
var React7 = __toESM(require("react"), 1);
var import_jsx_runtime7 = require("react/jsx-runtime");
function JobLog({ api, jobId, initialJob = null }) {
  const [job, setJob] = React7.useState(initialJob);
  const [log, setLog] = React7.useState(null);
  const [error, setError] = React7.useState(null);
  const [loading, setLoading] = React7.useState(false);
  const load = React7.useCallback(async () => {
    if (!api || !jobId) return;
    setLoading(true);
    setError(null);
    const nextJob = await api.getJob(jobId);
    if (!nextJob.ok) {
      setError(nextJob);
      setLoading(false);
      return;
    }
    setJob(nextJob.data);
    const nextLog = await api.getJobLog(jobId, { offset: 0 });
    if (!nextLog.ok) setError(nextLog);
    else setLog(nextLog.data);
    setLoading(false);
  }, [api, jobId]);
  React7.useEffect(() => {
    load();
  }, [load]);
  return /* @__PURE__ */ (0, import_jsx_runtime7.jsxs)("div", { "data-pcw-job-log": jobId ?? "", style: { border: "1px solid var(--dsw-alias-border-secondary, rgba(128,128,128,0.3))", borderRadius: 8, padding: 10, fontSize: 12 }, children: [
    /* @__PURE__ */ (0, import_jsx_runtime7.jsxs)("div", { style: { display: "flex", gap: 8, alignItems: "center", marginBottom: 6 }, children: [
      /* @__PURE__ */ (0, import_jsx_runtime7.jsx)("strong", { children: "任务日志" }),
      job && /* @__PURE__ */ (0, import_jsx_runtime7.jsxs)("span", { children: [
        "状态：",
        job.status,
        job.progress !== void 0 ? `（${job.progress}%）` : ""
      ] }),
      /* @__PURE__ */ (0, import_jsx_runtime7.jsx)("button", { type: "button", onClick: load, disabled: loading, children: loading ? "加载中…" : "刷新日志" })
    ] }),
    error && /* @__PURE__ */ (0, import_jsx_runtime7.jsx)("div", { role: "alert", "data-pcw-job-log-error": "", children: error.message || "日志加载失败" }),
    /* @__PURE__ */ (0, import_jsx_runtime7.jsx)("pre", { "data-pcw-job-log-text": "", style: { margin: 0, maxHeight: 220, overflow: "auto", whiteSpace: "pre-wrap" }, children: log?.text || "（暂无日志）" })
  ] });
}

// src/client/components/ConfirmDialog.jsx
var import_jsx_runtime8 = require("react/jsx-runtime");
function ConfirmDialog({ api, publicationId, gate = "A", open, onClose, onComplete, pollIntervalMs = 300 }) {
  const [phase, setPhase] = React8.useState("idle");
  const [challenge, setChallenge] = React8.useState(null);
  const [job, setJob] = React8.useState(null);
  const [publication, setPublication] = React8.useState(null);
  const [error, setError] = React8.useState(null);
  React8.useEffect(() => {
    if (!open || !publicationId || !api) return void 0;
    let alive = true;
    setPhase("challenging");
    setChallenge(null);
    setJob(null);
    setError(null);
    setPublication(null);
    const call = gate === "A" ? api.challengeGateA(publicationId) : api.challengeGateB(publicationId);
    call.then((response) => {
      if (!alive) return;
      if (!response.ok) {
        setError(response);
        setPhase("error");
        return;
      }
      setChallenge(response.data);
      setPhase("ready");
    });
    return () => {
      alive = false;
    };
  }, [api, publicationId, gate, open]);
  const confirm = async () => {
    if (!challenge?.token) return;
    setPhase("confirming");
    setError(null);
    const confirmed = await api.confirmGate(publicationId, gate, challenge.token);
    if (!confirmed.ok) {
      setError(confirmed);
      setPhase("error");
      return;
    }
    const nextJob = confirmed.data?.job ?? null;
    setJob(nextJob);
    if (!nextJob?.id) {
      setPhase("done");
      if (typeof onComplete === "function") onComplete({ job: null, publication: confirmed.data?.publication ?? null });
      return;
    }
    setPhase("polling");
    const polled = await pollJob(nextJob.id, { api, intervalMs: pollIntervalMs, maxAttempts: 1200 });
    if (polled.status !== "succeeded") {
      setError(polled.error ?? { message: "任务未成功完成，请查看任务日志。", code: polled.status });
      setJob(polled.job ?? nextJob);
      setPhase("failed");
      return;
    }
    setJob(polled.job ?? nextJob);
    const latest = await api.getPublication(publicationId);
    const latestPublication = latest.ok ? latest.data : null;
    setPublication(latestPublication);
    setPhase("done");
    if (typeof onComplete === "function") onComplete({ job: polled.job ?? nextJob, publication: latestPublication });
  };
  if (!open) return null;
  const summary = challenge?.actionSummary || "";
  const target = challenge?.target ?? null;
  const impact = challenge?.impact ?? null;
  const isGateB = gate === "B";
  return /* @__PURE__ */ (0, import_jsx_runtime8.jsxs)("div", { role: "dialog", "aria-modal": "true", "data-pcw-confirm-dialog": gate, style: { border: "1px solid var(--dsw-alias-border-secondary, rgba(128,128,128,0.4))", borderRadius: 10, padding: 14, background: "var(--dsw-alias-bg-primary, transparent)", display: "flex", flexDirection: "column", gap: 8 }, children: [
    /* @__PURE__ */ (0, import_jsx_runtime8.jsx)("strong", { style: { fontSize: 14 }, children: isGateB ? "Gate B 最终确认" : "Gate A 确认" }),
    phase === "challenging" && /* @__PURE__ */ (0, import_jsx_runtime8.jsx)("div", { style: { fontSize: 12 }, children: "正在获取确认摘要…" }),
    error && /* @__PURE__ */ (0, import_jsx_runtime8.jsx)("div", { role: "alert", "data-pcw-confirm-error": error.code || "", style: { color: "var(--dsw-alias-label-danger, #c44)", fontSize: 12 }, children: error.message || "确认流程失败" }),
    challenge && /* @__PURE__ */ (0, import_jsx_runtime8.jsxs)("div", { style: { fontSize: 12, display: "flex", flexDirection: "column", gap: 6 }, children: [
      /* @__PURE__ */ (0, import_jsx_runtime8.jsxs)("div", { "data-pcw-confirm-summary": "", children: [
        "动作摘要：",
        summary
      ] }),
      target && /* @__PURE__ */ (0, import_jsx_runtime8.jsx)("pre", { "data-pcw-confirm-target": "", style: { margin: 0, fontSize: 11, whiteSpace: "pre-wrap" }, children: JSON.stringify(target, null, 2) }),
      impact && /* @__PURE__ */ (0, import_jsx_runtime8.jsx)("pre", { "data-pcw-confirm-impact": "", style: { margin: 0, fontSize: 11, whiteSpace: "pre-wrap" }, children: JSON.stringify(impact, null, 2) }),
      /* @__PURE__ */ (0, import_jsx_runtime8.jsxs)("div", { children: [
        "摘要有效期至：",
        new Date(challenge.expiresAt).toLocaleString()
      ] }),
      isGateB && /* @__PURE__ */ (0, import_jsx_runtime8.jsx)("div", { "data-pcw-confirm-warning": "", children: "Gate B 为不可逆发布前的最终确认，确认后将入队执行；请核对变更摘要。" })
    ] }),
    /* @__PURE__ */ (0, import_jsx_runtime8.jsxs)("div", { style: { display: "flex", gap: 8 }, children: [
      /* @__PURE__ */ (0, import_jsx_runtime8.jsx)("button", { type: "button", "data-pcw-confirm-submit": "", disabled: !challenge || phase === "confirming" || phase === "polling" || phase === "done", onClick: confirm, children: phase === "confirming" ? "确认中…" : phase === "polling" ? "任务执行中…" : isGateB ? "确认 Gate B" : "确认 Gate A" }),
      /* @__PURE__ */ (0, import_jsx_runtime8.jsx)("button", { type: "button", "data-pcw-confirm-close": "", onClick: onClose, disabled: phase === "polling" || phase === "confirming", children: "关闭" })
    ] }),
    job?.id && /* @__PURE__ */ (0, import_jsx_runtime8.jsx)(JobLog, { api, jobId: job.id, initialJob: job }),
    phase === "done" && publication && /* @__PURE__ */ (0, import_jsx_runtime8.jsxs)("div", { "data-pcw-confirm-done": "", style: { fontSize: 12 }, children: [
      "确认完成：发布记录状态 ",
      publication.status,
      publication.targetUrl ? ` · ${publication.targetUrl}` : ""
    ] })
  ] });
}

// src/client/components/WechatCopyPage.jsx
var React9 = __toESM(require("react"), 1);
var import_jsx_runtime9 = require("react/jsx-runtime");
async function fallbackCopy(text) {
  try {
    if (typeof navigator !== "undefined" && navigator.clipboard && typeof navigator.clipboard.writeText === "function") {
      await navigator.clipboard.writeText(String(text ?? ""));
      return true;
    }
  } catch {
  }
  try {
    if (typeof document !== "undefined" && typeof document.createElement === "function") {
      const ta = document.createElement("textarea");
      ta.value = String(text ?? "");
      ta.setAttribute("readonly", "");
      ta.style.position = "fixed";
      ta.style.opacity = "0";
      document.body.appendChild(ta);
      ta.select();
      const ok = typeof document.execCommand === "function" ? document.execCommand("copy") : false;
      document.body.removeChild(ta);
      return Boolean(ok);
    }
  } catch {
  }
  return false;
}
async function copyRichHtml(html, plainText) {
  try {
    if (typeof navigator !== "undefined" && navigator.clipboard && typeof navigator.clipboard.write === "function" && typeof ClipboardItem !== "undefined") {
      const item = new ClipboardItem({
        "text/html": new Blob([html || ""], { type: "text/html" }),
        "text/plain": new Blob([plainText || ""], { type: "text/plain" })
      });
      await navigator.clipboard.write([item]);
      return true;
    }
  } catch {
  }
  await fallbackCopy(plainText || "");
  return false;
}
function WechatCopyPage({ data }) {
  const [useShort, setUseShort] = React9.useState(false);
  const [notice, setNotice] = React9.useState("");
  const page = data || null;
  if (!page) {
    return /* @__PURE__ */ (0, import_jsx_runtime9.jsx)("div", { "data-pcw-wechat-copy": "", style: { fontSize: 12, opacity: 0.8 }, children: "公众号复制页：在“发布执行”选择微信公众号并生成导出包后，可在此预览/复制。" });
  }
  const hasShort = Boolean(page.shortTitle);
  const title = useShort && hasShort ? page.shortTitle : page.effectiveTitle;
  const onCopyHtml = async () => {
    let ok = false;
    try {
      ok = await copyRichHtml(page.html, page.plainText);
    } catch {
      ok = false;
    }
    setNotice(ok ? "已复制富文本内容" : "已尝试复制并回退纯文本；若剪贴板被浏览器限制，请在预览中手动复制");
  };
  const onCopyMarkdown = async () => {
    let ok = false;
    try {
      ok = await fallbackCopy(page.markdown);
    } catch {
      ok = false;
    }
    setNotice(ok ? "已复制 Markdown 内容" : "剪贴板不可用，已保留 Markdown 预览（请手动复制）");
  };
  return /* @__PURE__ */ (0, import_jsx_runtime9.jsxs)("div", { "data-pcw-wechat-copy": "", style: { display: "flex", flexDirection: "column", gap: 8, fontSize: 12 }, children: [
    /* @__PURE__ */ (0, import_jsx_runtime9.jsxs)("div", { style: { display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }, children: [
      /* @__PURE__ */ (0, import_jsx_runtime9.jsx)("strong", { children: "公众号复制页（仅本地导出/人工粘贴）" }),
      hasShort && /* @__PURE__ */ (0, import_jsx_runtime9.jsx)("button", { type: "button", "data-pcw-copy-toggle": "", onClick: () => setUseShort((value) => !value), children: useShort ? "当前使用短标题（点击切回原题）" : "当前使用原题（点击切换短标题）" }),
      /* @__PURE__ */ (0, import_jsx_runtime9.jsx)("button", { type: "button", "data-pcw-copy-rich": "", onClick: onCopyHtml, children: "复制富文本" }),
      /* @__PURE__ */ (0, import_jsx_runtime9.jsx)("button", { type: "button", "data-pcw-copy-md": "", onClick: onCopyMarkdown, children: "复制 Markdown" })
    ] }),
    /* @__PURE__ */ (0, import_jsx_runtime9.jsxs)("div", { children: [
      "标题：",
      title
    ] }),
    page.shortTitle && /* @__PURE__ */ (0, import_jsx_runtime9.jsxs)("div", { style: { opacity: 0.75 }, children: [
      "已保存短标题：",
      page.shortTitle,
      "（默认不替换原题）"
    ] }),
    page.warnings && page.warnings.length > 0 && /* @__PURE__ */ (0, import_jsx_runtime9.jsxs)("div", { style: { opacity: 0.75 }, children: [
      "预检提示：",
      page.warnings.join("、")
    ] }),
    notice && /* @__PURE__ */ (0, import_jsx_runtime9.jsx)("div", { "data-pcw-copy-notice": "", children: notice }),
    /* @__PURE__ */ (0, import_jsx_runtime9.jsxs)("div", { style: { display: "flex", gap: 12, flexWrap: "wrap", alignItems: "flex-start" }, children: [
      /* @__PURE__ */ (0, import_jsx_runtime9.jsxs)("div", { style: { width: 375, maxWidth: "100%", border: "1px solid var(--dsw-alias-border-secondary, rgba(128,128,128,0.3))", borderRadius: 12, padding: 12, background: "#FFFFFF" }, children: [
        /* @__PURE__ */ (0, import_jsx_runtime9.jsx)("div", { style: { fontSize: 15, fontWeight: 700, marginBottom: 8 }, children: title }),
        /* @__PURE__ */ (0, import_jsx_runtime9.jsx)("div", { "data-pcw-copy-preview": "", dangerouslySetInnerHTML: { __html: page.html || "" } })
      ] }),
      /* @__PURE__ */ (0, import_jsx_runtime9.jsxs)("div", { style: { flex: 1, minWidth: 220, display: "flex", flexDirection: "column", gap: 6 }, children: [
        /* @__PURE__ */ (0, import_jsx_runtime9.jsxs)("div", { children: [
          "图片包装（",
          page.images?.length ?? 0,
          " 张，内联 dataURL）："
        ] }),
        (page.images ?? []).map((image) => /* @__PURE__ */ (0, import_jsx_runtime9.jsxs)("div", { style: { fontSize: 11, opacity: 0.8 }, children: [
          image.order,
          ". ",
          image.localName,
          " · ",
          image.width || "?",
          "x",
          image.height || "?"
        ] }, image.index)),
        /* @__PURE__ */ (0, import_jsx_runtime9.jsxs)("div", { children: [
          "纯文本长度：",
          (page.plainText || "").length,
          " 字 · Markdown 长度：",
          (page.markdown || "").length,
          " 字"
        ] })
      ] })
    ] })
  ] });
}

// src/client/pages/PublishRun.jsx
var import_jsx_runtime10 = require("react/jsx-runtime");
function PublishRun({ api, state, articleId, publicationId, onSelectPublication, onRefreshState }) {
  const [channelId, setChannelId] = React10.useState("site-vitepress");
  const [preflight, setPreflight] = React10.useState(null);
  const [error, setError] = React10.useState(null);
  const [dialogGate, setDialogGate] = React10.useState(null);
  const [activeJobId, setActiveJobId] = React10.useState(null);
  const [busy, setBusy] = React10.useState(false);
  const [wechatCopyPage, setWechatCopyPage] = React10.useState(null);
  const [manualExport, setManualExport] = React10.useState(null);
  const [markUrl, setMarkUrl] = React10.useState("");
  const [markNote, setMarkNote] = React10.useState("");
  const [markResult, setMarkResult] = React10.useState(null);
  const article = (state?.data?.articles ?? []).find((item) => item.id === articleId) ?? null;
  const publications = article?.publications ?? [];
  const selectedPublication = publications.find((item) => item.id === publicationId) ?? publications[0] ?? null;
  const runPreflight = async (advance = false) => {
    if (!api || !articleId) return;
    setBusy(true);
    setError(null);
    const response = await api.preflightArticle(articleId, { channelIds: [channelId], advance });
    if (!response.ok) setError(response);
    else setPreflight(response.data);
    setBusy(false);
  };
  const requestPublish = async () => {
    if (!api || !articleId) return;
    setBusy(true);
    setError(null);
    const response = await api.requestPublication({ articleId, channelId });
    if (!response.ok) setError(response);
    else {
      onSelectPublication?.(response.data.publication.id);
      setActiveJobId(null);
      onRefreshState?.();
    }
    setBusy(false);
  };
  const prepareWechat = async () => {
    if (!api || !articleId) return;
    setBusy(true);
    setError(null);
    const prepared = await api.prepareArticle(articleId, { channelId: "wechat" });
    if (!prepared.ok) {
      setError(prepared);
      setBusy(false);
      return;
    }
    setActiveJobId(prepared.data?.jobId ?? null);
    const polled = await pollJob(prepared.data.jobId, { api, intervalMs: 300 });
    if (polled.status === "succeeded") {
      const result = polled.job?.result ?? null;
      setWechatCopyPage(result?.summary?.copyPage ?? null);
      onRefreshState?.();
    } else if (polled.status === "failed") {
      setError({ code: "wechat_prepare_failed", message: polled.job?.error || "公众号导出生成失败" });
    } else {
      setError({ code: "wechat_prepare_timeout", message: "公众号导出仍在生成，请稍后刷新任务日志" });
    }
    setBusy(false);
  };
  const prepareManual = async () => {
    if (!api || !articleId) return;
    setBusy(true);
    setError(null);
    setManualExport(null);
    const prepared = await api.prepareArticle(articleId, { channelId });
    if (!prepared.ok) {
      setError(prepared);
      setBusy(false);
      return;
    }
    setActiveJobId(prepared.data?.jobId ?? null);
    const polled = await pollJob(prepared.data.jobId, { api, intervalMs: 300 });
    if (polled.status === "succeeded") {
      setManualExport(polled.job?.result?.summary ?? null);
      onRefreshState?.();
    } else if (polled.status === "failed") setError({ code: "manual_export_failed", message: polled.job?.error || "手工导出包生成失败" });
    else setError({ code: "manual_export_timeout", message: "手工导出仍在生成，请稍后查看任务日志" });
    setBusy(false);
  };
  const markPublishedManual = async () => {
    if (!api || !articleId || channelId === "site-vitepress") return;
    setBusy(true);
    setError(null);
    setMarkResult(null);
    const response = await api.markPublished({ articleId, channelId, url: markUrl, ...markNote.trim() ? { note: markNote.trim() } : {} });
    if (!response.ok) setError(response);
    else {
      setMarkResult(response.data.publication);
      setMarkUrl("");
      setMarkNote("");
      onRefreshState?.();
    }
    setBusy(false);
  };
  const cancelPublication = async (publicationIdToCancel) => {
    if (!api || !publicationIdToCancel) return;
    setBusy(true);
    setError(null);
    const response = await api.cancelPublication(publicationIdToCancel);
    if (!response.ok) setError(response);
    else onRefreshState?.();
    setBusy(false);
  };
  return /* @__PURE__ */ (0, import_jsx_runtime10.jsxs)("div", { "data-pcw-view": "publish", style: { display: "flex", flexDirection: "column", gap: 12, fontSize: 12 }, children: [
    /* @__PURE__ */ (0, import_jsx_runtime10.jsx)("strong", { style: { fontSize: 15 }, children: "发布执行" }),
    !articleId && /* @__PURE__ */ (0, import_jsx_runtime10.jsx)("div", { style: { opacity: 0.8 }, children: "请先在文章流水线或总览选择文章。" }),
    article && /* @__PURE__ */ (0, import_jsx_runtime10.jsxs)("div", { style: { display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }, children: [
      /* @__PURE__ */ (0, import_jsx_runtime10.jsxs)("span", { children: [
        "文章：",
        article.title,
        "（",
        article.status,
        "）"
      ] }),
      /* @__PURE__ */ (0, import_jsx_runtime10.jsxs)("label", { children: [
        "渠道：",
        /* @__PURE__ */ (0, import_jsx_runtime10.jsx)("select", { value: channelId, onChange: (event) => setChannelId(event.target.value), "data-pcw-publish-channel": "", children: (state?.data?.channels ?? []).map((channel) => /* @__PURE__ */ (0, import_jsx_runtime10.jsx)("option", { value: channel.id, children: channel.id }, channel.id)) })
      ] }),
      /* @__PURE__ */ (0, import_jsx_runtime10.jsx)("button", { type: "button", disabled: busy, onClick: () => runPreflight(false), children: "运行预检" }),
      /* @__PURE__ */ (0, import_jsx_runtime10.jsx)("button", { type: "button", disabled: busy, onClick: () => runPreflight(true), children: "预检并尝试推进就绪" }),
      channelId === "site-vitepress" && /* @__PURE__ */ (0, import_jsx_runtime10.jsx)("button", { type: "button", disabled: busy, onClick: requestPublish, children: "发起发布请求" })
    ] }),
    (channelId === "jianshu" || channelId === "generic") && /* @__PURE__ */ (0, import_jsx_runtime10.jsxs)("div", { "data-pcw-publish-manual": "", style: { display: "flex", flexDirection: "column", gap: 8 }, children: [
      /* @__PURE__ */ (0, import_jsx_runtime10.jsx)("div", { style: { opacity: 0.85 }, children: "手工渠道：生成导出包后，在平台后台人工粘贴/发布，再回填最终文章 URL（状态 manual_done）；界面不提供平台账号/Cookie/密钥。" }),
      /* @__PURE__ */ (0, import_jsx_runtime10.jsx)("div", { children: /* @__PURE__ */ (0, import_jsx_runtime10.jsx)("button", { type: "button", disabled: busy || !articleId, onClick: prepareManual, "data-pcw-manual-prepare": "", children: "生成手工导出包" }) }),
      manualExport && /* @__PURE__ */ (0, import_jsx_runtime10.jsxs)("div", { "data-pcw-manual-result": "", style: { border: "1px solid var(--dsw-alias-border-secondary, rgba(128,128,128,0.3))", borderRadius: 8, padding: 8 }, children: [
        /* @__PURE__ */ (0, import_jsx_runtime10.jsxs)("div", { children: [
          "导出目录：",
          manualExport.exportDir
        ] }),
        /* @__PURE__ */ (0, import_jsx_runtime10.jsxs)("div", { children: [
          "图片：",
          manualExport.imageCount,
          " 张 · 文件：",
          (manualExport.files ?? []).join("、")
        ] }),
        /* @__PURE__ */ (0, import_jsx_runtime10.jsx)("div", { style: { opacity: 0.8 }, children: "请按导出包内 copy-checklist.md 的图片顺序清单与人工发布步骤操作。" })
      ] })
    ] }),
    channelId === "wechat" && /* @__PURE__ */ (0, import_jsx_runtime10.jsxs)("div", { style: { display: "flex", flexDirection: "column", gap: 8 }, children: [
      /* @__PURE__ */ (0, import_jsx_runtime10.jsx)("div", { "data-pcw-publish-wechat-note": "", style: { opacity: 0.85 }, children: "公众号仅导出（草稿推送后置）：请生成导出产物后人工粘贴发布并回填链接，界面不提供凭证或草稿推送入口。" }),
      /* @__PURE__ */ (0, import_jsx_runtime10.jsx)("div", { children: /* @__PURE__ */ (0, import_jsx_runtime10.jsx)("button", { type: "button", disabled: busy || !articleId, onClick: prepareWechat, "data-pcw-wechat-prepare": "", children: "生成公众号导出包" }) }),
      /* @__PURE__ */ (0, import_jsx_runtime10.jsx)(WechatCopyPage, { data: wechatCopyPage })
    ] }),
    articleId && channelId !== "site-vitepress" && /* @__PURE__ */ (0, import_jsx_runtime10.jsxs)("div", { "data-pcw-publish-mark": "", style: { display: "flex", flexDirection: "column", gap: 6, border: "1px solid var(--dsw-alias-border-secondary, rgba(128,128,128,0.3))", borderRadius: 8, padding: 8 }, children: [
      /* @__PURE__ */ (0, import_jsx_runtime10.jsx)("strong", { children: "发布后回填链接（manual_done）" }),
      /* @__PURE__ */ (0, import_jsx_runtime10.jsx)("div", { style: { opacity: 0.8 }, children: "人工在平台发布后，把最终文章 URL 回填到此处；仅接受 http/https 链接，不写入任何账号/密钥。" }),
      /* @__PURE__ */ (0, import_jsx_runtime10.jsxs)("div", { style: { display: "flex", gap: 6, flexWrap: "wrap", alignItems: "center" }, children: [
        /* @__PURE__ */ (0, import_jsx_runtime10.jsx)("input", { "aria-label": "已发布文章 URL", placeholder: "https://...", value: markUrl, onChange: (event) => setMarkUrl(event.target.value), "data-pcw-mark-url": "" }),
        /* @__PURE__ */ (0, import_jsx_runtime10.jsx)("input", { "aria-label": "备注（可选）", placeholder: "备注（可选）", value: markNote, onChange: (event) => setMarkNote(event.target.value), "data-pcw-mark-note": "" }),
        /* @__PURE__ */ (0, import_jsx_runtime10.jsx)("button", { type: "button", disabled: busy || !markUrl.trim(), onClick: markPublishedManual, "data-pcw-mark-submit": "", children: "回填发布链接" })
      ] }),
      markResult && /* @__PURE__ */ (0, import_jsx_runtime10.jsxs)("div", { role: "status", "data-pcw-mark-result": "", children: [
        "已回填：",
        markResult.targetUrl,
        "（",
        markResult.status,
        "）"
      ] })
    ] }),
    error && /* @__PURE__ */ (0, import_jsx_runtime10.jsx)("div", { role: "alert", "data-pcw-error": error.code || "", children: error.message || "操作失败" }),
    preflight && /* @__PURE__ */ (0, import_jsx_runtime10.jsxs)("div", { style: { display: "flex", flexDirection: "column", gap: 6 }, children: [
      /* @__PURE__ */ (0, import_jsx_runtime10.jsxs)("strong", { children: [
        "预检结果（版本 ",
        preflight.versionId || "无",
        "）"
      ] }),
      /* @__PURE__ */ (0, import_jsx_runtime10.jsx)(PreflightList, { results: preflight.results ?? [] })
    ] }),
    article && /* @__PURE__ */ (0, import_jsx_runtime10.jsxs)("div", { style: { display: "flex", flexDirection: "column", gap: 8 }, children: [
      /* @__PURE__ */ (0, import_jsx_runtime10.jsxs)("strong", { children: [
        "发布单（",
        publications.length,
        "）"
      ] }),
      publications.map((publication) => /* @__PURE__ */ (0, import_jsx_runtime10.jsxs)("div", { "data-pcw-publication": publication.id, style: { border: "1px solid var(--dsw-alias-border-secondary, rgba(128,128,128,0.3))", borderRadius: 8, padding: 10, display: "flex", flexDirection: "column", gap: 6 }, children: [
        /* @__PURE__ */ (0, import_jsx_runtime10.jsxs)("div", { style: { display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }, children: [
          /* @__PURE__ */ (0, import_jsx_runtime10.jsxs)("strong", { children: [
            publication.channelId,
            " · ",
            publication.status
          ] }),
          /* @__PURE__ */ (0, import_jsx_runtime10.jsxs)("span", { children: [
            "Gate A：",
            publication.gateAConfirmedAt ? "已确认" : "待确认"
          ] }),
          /* @__PURE__ */ (0, import_jsx_runtime10.jsxs)("span", { children: [
            "Gate B：",
            publication.gateBConfirmedAt ? "已确认" : "待确认"
          ] }),
          publication.gateAChallengeAvailable && /* @__PURE__ */ (0, import_jsx_runtime10.jsx)("button", { type: "button", onClick: () => {
            onSelectPublication?.(publication.id);
            setDialogGate("A");
          }, children: "Gate A 确认" }),
          publication.gateBChallengeAvailable && /* @__PURE__ */ (0, import_jsx_runtime10.jsx)("button", { type: "button", onClick: () => {
            onSelectPublication?.(publication.id);
            setDialogGate("B");
          }, children: "Gate B 确认" }),
          ["pending", "failed"].includes(publication.status) && /* @__PURE__ */ (0, import_jsx_runtime10.jsx)("button", { type: "button", disabled: busy, onClick: () => {
            onSelectPublication?.(publication.id);
            cancelPublication(publication.id);
          }, children: "取消发布" }),
          /* @__PURE__ */ (0, import_jsx_runtime10.jsx)("button", { type: "button", onClick: () => onSelectPublication?.(publication.id), children: "选择" })
        ] }),
        /* @__PURE__ */ (0, import_jsx_runtime10.jsxs)("div", { children: [
          "当前版本 ",
          publication.versionId,
          " · 尝试 #",
          publication.attemptNo,
          " · 部署 sha：",
          publication.deploySha || "—",
          " · 目标：",
          publication.targetUrl || "—",
          publication.error ? ` · 错误：${publication.error}` : "",
          publication.outcomeUnknown ? " · 结果不明（outcome_unknown）" : ""
        ] }),
        publication.gateAResult && /* @__PURE__ */ (0, import_jsx_runtime10.jsx)("pre", { style: { margin: 0, fontSize: 11, whiteSpace: "pre-wrap" }, children: JSON.stringify(publication.gateAResult, null, 2) }),
        publication.latestJobId && /* @__PURE__ */ (0, import_jsx_runtime10.jsx)(JobLog, { api, jobId: publication.latestJobId })
      ] }, publication.id)),
      publications.length === 0 && /* @__PURE__ */ (0, import_jsx_runtime10.jsx)("div", { style: { opacity: 0.75 }, children: "暂无发布记录；站点渠道需先完成预览并发起发布请求。" })
    ] }),
    activeJobId && /* @__PURE__ */ (0, import_jsx_runtime10.jsx)(JobLog, { api, jobId: activeJobId }),
    dialogGate && selectedPublication && /* @__PURE__ */ (0, import_jsx_runtime10.jsx)(
      ConfirmDialog,
      {
        api,
        publicationId: selectedPublication.id,
        gate: dialogGate,
        open: true,
        onClose: () => {
          setDialogGate(null);
          onRefreshState?.();
        },
        onComplete: ({ job }) => {
          setActiveJobId(job?.id ?? null);
          onRefreshState?.();
        }
      }
    )
  ] });
}

// src/client/pages/ChannelsSettings.jsx
var React12 = __toESM(require("react"), 1);

// src/client/components/ChannelSettings.jsx
var React11 = __toESM(require("react"), 1);
var import_jsx_runtime11 = require("react/jsx-runtime");
function PresenceBadge({ configured, source }) {
  return /* @__PURE__ */ (0, import_jsx_runtime11.jsxs)("span", { "data-pcw-credential-presence": configured ? "configured" : "missing", style: { fontSize: 11, padding: "2px 8px", borderRadius: 10, background: configured ? "rgba(40,160,90,0.15)" : "rgba(200,140,40,0.18)" }, children: [
    "语雀凭证：",
    configured ? "已配置" : "未配置",
    source && source !== "none" ? `（来源：${source}）` : ""
  ] });
}
function ChannelSettings({ channels = [], credentials = {} }) {
  const yuque = credentials?.yuque ?? { configured: false, source: "none" };
  return /* @__PURE__ */ (0, import_jsx_runtime11.jsxs)("div", { "data-pcw-channel-settings": "", style: { display: "flex", flexDirection: "column", gap: 10 }, children: [
    /* @__PURE__ */ (0, import_jsx_runtime11.jsxs)("div", { style: { display: "flex", gap: 10, alignItems: "center", flexWrap: "wrap" }, children: [
      /* @__PURE__ */ (0, import_jsx_runtime11.jsx)("strong", { style: { fontSize: 14 }, children: "渠道与设置" }),
      /* @__PURE__ */ (0, import_jsx_runtime11.jsx)(PresenceBadge, { configured: Boolean(yuque.configured), source: yuque.source }),
      /* @__PURE__ */ (0, import_jsx_runtime11.jsx)("span", { style: { fontSize: 12, opacity: 0.75 }, children: "凭证只显示已配置/未配置与来源，不显示凭证值；界面不提供凭证明文读取。" })
    ] }),
    channels.map((channel) => /* @__PURE__ */ (0, import_jsx_runtime11.jsxs)("div", { "data-pcw-channel": channel.id, style: { border: "1px solid var(--dsw-alias-border-secondary, rgba(128,128,128,0.3))", borderRadius: 8, padding: 10 }, children: [
      /* @__PURE__ */ (0, import_jsx_runtime11.jsxs)("div", { style: { display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }, children: [
        /* @__PURE__ */ (0, import_jsx_runtime11.jsx)("strong", { style: { fontSize: 13 }, children: channel.name || channel.id }),
        /* @__PURE__ */ (0, import_jsx_runtime11.jsxs)("span", { style: { fontSize: 12, opacity: 0.75 }, children: [
          channel.id,
          " · tier: ",
          channel.tier || channel.capabilities?.tier || "—"
        ] }),
        channel.id === "wechat" && /* @__PURE__ */ (0, import_jsx_runtime11.jsx)("span", { "data-pcw-wechat-note": "", style: { fontSize: 12, padding: "2px 8px", borderRadius: 10, background: "rgba(120,120,120,0.15)" }, children: "仅导出（草稿推送后置）" })
      ] }),
      channel.id === "wechat" && /* @__PURE__ */ (0, import_jsx_runtime11.jsx)("div", { style: { marginTop: 6, fontSize: 12, opacity: 0.85 }, children: "公众号仅支持本地导出与人工粘贴发布；无凭证录入，无草稿推送按钮（草稿推送能力后置）。" }),
      channel.id !== "wechat" && /* @__PURE__ */ (0, import_jsx_runtime11.jsxs)("div", { style: { marginTop: 6, fontSize: 12, opacity: 0.8 }, children: [
        "能力：",
        channel.capabilities?.canPublish ? "可发布" : "仅导出",
        "；配置字段：",
        Object.keys(channel.config ?? {}).join("、") || "（默认）"
      ] })
    ] }, channel.id))
  ] });
}

// src/client/pages/ChannelsSettings.jsx
var import_jsx_runtime12 = require("react/jsx-runtime");
function ChannelsSettings({ state, onRefresh }) {
  const channels = state?.data?.channels ?? [];
  const credentials = state?.data?.credentials ?? {};
  const backups = state?.data?.backups ?? [];
  return /* @__PURE__ */ (0, import_jsx_runtime12.jsxs)("div", { "data-pcw-view": "channels", style: { display: "flex", flexDirection: "column", gap: 12 }, children: [
    /* @__PURE__ */ (0, import_jsx_runtime12.jsxs)("div", { style: { display: "flex", gap: 8, alignItems: "center" }, children: [
      /* @__PURE__ */ (0, import_jsx_runtime12.jsx)("strong", { style: { fontSize: 15 }, children: "渠道与设置" }),
      /* @__PURE__ */ (0, import_jsx_runtime12.jsx)("button", { type: "button", onClick: onRefresh, children: "刷新" })
    ] }),
    /* @__PURE__ */ (0, import_jsx_runtime12.jsx)(ChannelSettings, { channels, credentials }),
    /* @__PURE__ */ (0, import_jsx_runtime12.jsxs)("div", { "data-pcw-backups": "", style: { fontSize: 12 }, children: [
      /* @__PURE__ */ (0, import_jsx_runtime12.jsxs)("strong", { children: [
        "备份快照（",
        backups.length,
        "）"
      ] }),
      /* @__PURE__ */ (0, import_jsx_runtime12.jsxs)("ul", { children: [
        backups.slice(0, 10).map((backup) => /* @__PURE__ */ (0, import_jsx_runtime12.jsxs)("li", { children: [
          backup.id,
          " · ",
          backup.reason,
          " · ",
          backup.createdAt || "—",
          " · ",
          backup.bytes ?? "—",
          " B"
        ] }, backup.id)),
        backups.length === 0 && /* @__PURE__ */ (0, import_jsx_runtime12.jsx)("li", { style: { opacity: 0.75 }, children: "暂无快照" })
      ] })
    ] })
  ] });
}

// src/client/index.jsx
var import_jsx_runtime13 = require("react/jsx-runtime");
var inject = ["slots"];
var PANEL_ID = "personal-content-workbench";
var VIEWS = [
  { id: "dashboard", label: "总览", Component: Dashboard },
  { id: "ideas", label: "选题池", Component: Ideas },
  { id: "pipeline", label: "文章流水线", Component: Pipeline },
  { id: "article", label: "文章详情", Component: ArticleDetail },
  { id: "publish", label: "发布执行", Component: PublishRun },
  { id: "channels", label: "渠道与设置", Component: ChannelsSettings }
];
function PcwIcon() {
  return /* @__PURE__ */ (0, import_jsx_runtime13.jsxs)(
    "svg",
    {
      width: "18",
      height: "18",
      viewBox: "0 0 24 24",
      fill: "none",
      stroke: "currentColor",
      strokeWidth: "1.8",
      strokeLinecap: "round",
      strokeLinejoin: "round",
      "aria-hidden": "true",
      children: [
        /* @__PURE__ */ (0, import_jsx_runtime13.jsx)("rect", { x: "3.5", y: "4", width: "17", height: "16", rx: "2.5" }),
        /* @__PURE__ */ (0, import_jsx_runtime13.jsx)("path", { d: "M8 9h8M8 12.5h8M8 16h5" })
      ]
    }
  );
}
function WorkbenchPanel({ initialView = "dashboard", pollIntervalMs = 2500, fetchImpl } = {}) {
  const api = React13.useMemo(() => createContentApi({ fetchImpl }), [fetchImpl]);
  const [view, setView] = React13.useState(initialView);
  const [selectedArticleId, setSelectedArticleId] = React13.useState(null);
  const [selectedPublicationId, setSelectedPublicationId] = React13.useState(null);
  const [reloadKey, setReloadKey] = React13.useState(0);
  const [state, setState] = React13.useState({ phase: "loading", data: null, etag: null, error: null, notModifiedCount: 0 });
  React13.useEffect(() => {
    let alive = true;
    let currentEtag = null;
    let hasData = false;
    const poller = createPoller({
      intervalMs: pollIntervalMs,
      poll: () => api.getState({ ifNoneMatch: currentEtag }),
      onResult: (response) => {
        if (!alive) return;
        if (response.ok && response.notModified) {
          setState((previous) => ({ ...previous, phase: "ready", notModifiedCount: previous.notModifiedCount + 1 }));
          return;
        }
        if (response.ok) {
          if (response.etag) currentEtag = response.etag;
          hasData = true;
          setState({ phase: "ready", data: response.data, etag: response.etag, error: null, notModifiedCount: 0 });
          return;
        }
        setState((previous) => ({
          ...previous,
          phase: hasData || previous.data ? "stale" : "error",
          error: response
        }));
      },
      onError: (error2) => {
        if (!alive) return;
        setState((previous) => ({
          ...previous,
          phase: hasData || previous.data ? "stale" : "error",
          error: { code: "network_error", message: "网络请求失败，请确认本地宿主正在运行。", details: { cause: String(error2?.message ?? error2) } }
        }));
      }
    });
    poller.start();
    return () => {
      alive = false;
      poller.stop();
    };
  }, [api, pollIntervalMs, reloadKey]);
  const refresh = () => setReloadKey((value) => value + 1);
  const openArticle = (articleId, nextView = "article") => {
    setSelectedArticleId(articleId);
    setView(nextView);
  };
  const openPublish = (articleId, publicationId) => {
    if (articleId) setSelectedArticleId(articleId);
    if (publicationId) setSelectedPublicationId(publicationId);
    setView("publish");
  };
  const ActiveComponent = VIEWS.find((item) => item.id === view)?.Component ?? Dashboard;
  const error = state.error;
  return /* @__PURE__ */ (0, import_jsx_runtime13.jsxs)(
    "div",
    {
      "data-pcw-panel": "main",
      style: {
        padding: "16px 20px",
        display: "flex",
        flexDirection: "column",
        gap: 12,
        color: "var(--dsw-alias-label-primary, inherit)",
        minHeight: 0
      },
      children: [
        /* @__PURE__ */ (0, import_jsx_runtime13.jsxs)("div", { style: { display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" }, children: [
          /* @__PURE__ */ (0, import_jsx_runtime13.jsx)("h2", { style: { margin: 0, fontSize: 18, fontWeight: 600 }, children: "内容工作台" }),
          /* @__PURE__ */ (0, import_jsx_runtime13.jsx)("span", { "data-pcw-state-phase": state.phase, style: { fontSize: 11, opacity: 0.75 }, children: state.phase === "loading" ? "正在加载状态…" : state.phase === "error" ? "状态加载失败" : state.phase === "stale" ? "状态刷新失败（展示上次数据）" : `revision ${state.data?.revision ?? "—"} · 未变更 ${state.notModifiedCount} 次` }),
          /* @__PURE__ */ (0, import_jsx_runtime13.jsx)("button", { type: "button", "data-pcw-refresh": "", onClick: refresh, children: "刷新状态" })
        ] }),
        error && /* @__PURE__ */ (0, import_jsx_runtime13.jsx)("div", { role: "alert", "data-pcw-error": error.code || "", style: { fontSize: 12, color: "var(--dsw-alias-label-danger, #c44)" }, children: error.message || "状态加载失败" }),
        /* @__PURE__ */ (0, import_jsx_runtime13.jsx)("nav", { "aria-label": "内容工作台视图", style: { display: "flex", gap: 6, flexWrap: "wrap" }, children: VIEWS.map((item) => /* @__PURE__ */ (0, import_jsx_runtime13.jsx)(
          "button",
          {
            type: "button",
            "data-pcw-nav": item.id,
            "aria-current": view === item.id ? "page" : void 0,
            onClick: () => setView(item.id),
            style: { fontWeight: view === item.id ? 700 : 400 },
            children: item.label
          },
          item.id
        )) }),
        /* @__PURE__ */ (0, import_jsx_runtime13.jsx)("div", { "data-pcw-view-container": "", style: { minHeight: 0 }, children: /* @__PURE__ */ (0, import_jsx_runtime13.jsx)(
          ActiveComponent,
          {
            api,
            state,
            onRefresh: refresh,
            onOpenArticle: openArticle,
            onOpenPublish: openPublish,
            articleId: selectedArticleId,
            publicationId: selectedPublicationId,
            onSelectPublication: setSelectedPublicationId,
            onRefreshState: refresh,
            onBack: () => setView("pipeline")
          }
        ) })
      ]
    }
  );
}
function apply(ctx) {
  const disposers = [];
  disposers.push(
    ctx.slots.inject(
      "main",
      () => ctx.slots.register({ name: "main", key: PANEL_ID }, WorkbenchPanel)
    )
  );
  disposers.push(
    ctx.slots.inject(
      "sidebar.panellist",
      () => ctx.slots.register(
        { name: "sidebar.panellist", id: PANEL_ID, order: 14, label: () => "内容工作台" },
        PcwIcon
      )
    )
  );
  const disposeAll = () => {
    for (const dispose of disposers.splice(0).reverse()) {
      if (typeof dispose === "function") dispose();
    }
  };
  if (typeof ctx.effect === "function") ctx.effect(() => disposeAll);
  return disposeAll;
}

      var built = module.exports;
      var plugin = built && built.default !== undefined ? built.default : built;
      return plugin;
    }
  });
})();
