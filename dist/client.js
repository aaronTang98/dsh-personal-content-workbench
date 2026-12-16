;(function () {
  var PACKAGE_NAME = "dsh-personal-content-workbench";
  var DIR_NAME = "dsh-personal-content-workbench-t1";
  function tailOf(name) {
    var parts = String(name).split('/');
    return parts[parts.length - 1];
  }
  function pcwModuleId() {
    var candidates = [];
    if (PACKAGE_NAME) candidates.push(PACKAGE_NAME);
    if (DIR_NAME) candidates.push(DIR_NAME);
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
      if (entry2 && typeof entry2.id === 'string' && (entry2.id === PACKAGE_NAME || entry2.id === DIR_NAME)) return entry2.id;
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
  WorkbenchPanel: () => WorkbenchPanel,
  apply: () => apply,
  inject: () => inject
});
module.exports = __toCommonJS(index_exports);
var React = __toESM(require("react"), 1);
var import_jsx_runtime = require("react/jsx-runtime");
var inject = ["slots"];
var PANEL_ID = "personal-content-workbench";
function PcwIcon() {
  return /* @__PURE__ */ (0, import_jsx_runtime.jsxs)(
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
        /* @__PURE__ */ (0, import_jsx_runtime.jsx)("rect", { x: "3.5", y: "4", width: "17", height: "16", rx: "2.5" }),
        /* @__PURE__ */ (0, import_jsx_runtime.jsx)("path", { d: "M8 9h8M8 12.5h8M8 16h5" })
      ]
    }
  );
}
function WorkbenchPanel() {
  const [state, setState] = React.useState({ phase: "loading", status: 0, json: null, error: "" });
  React.useEffect(() => {
    let alive = true;
    fetch("/content-api/ping", {
      method: "GET",
      headers: { accept: "application/json" },
      credentials: "same-origin",
      cache: "no-store"
    }).then(async (response) => {
      const json = await response.json().catch(() => null);
      if (!alive) return;
      setState({
        phase: response.ok && json && json.ok === true ? "ok" : "error",
        status: response.status,
        json,
        error: ""
      });
    }).catch((error) => {
      if (!alive) return;
      setState({ phase: "error", status: 0, json: null, error: String(error?.message ?? error) });
    });
    return () => {
      alive = false;
    };
  }, []);
  const pong = state.json?.data?.pong === true;
  const summary = state.phase === "loading" ? "\u6B63\u5728\u8FDE\u63A5 /content-api/ping \u2026" : state.phase === "ok" ? `ping \u6210\u529F\uFF08HTTP ${state.status}\uFF09\uFF1A${pong ? "pong: true" : "pong \u7F3A\u5931"}` : `ping \u5931\u8D25\uFF08HTTP ${state.status || "ERR"}\uFF09\uFF1A${state.error || state.json?.message || "\u672A\u77E5\u9519\u8BEF"}`;
  return /* @__PURE__ */ (0, import_jsx_runtime.jsxs)(
    "div",
    {
      "data-pcw-panel": "main",
      style: {
        padding: "20px 24px",
        display: "flex",
        flexDirection: "column",
        gap: 12,
        color: "var(--dsw-alias-label-primary, inherit)"
      },
      children: [
        /* @__PURE__ */ (0, import_jsx_runtime.jsx)("h2", { style: { margin: 0, fontSize: 18, fontWeight: 600 }, children: "\u5185\u5BB9\u5DE5\u4F5C\u53F0" }),
        /* @__PURE__ */ (0, import_jsx_runtime.jsx)("div", { "data-pcw-ping-status": state.phase, style: { fontSize: 13, opacity: 0.85 }, children: summary }),
        /* @__PURE__ */ (0, import_jsx_runtime.jsx)(
          "pre",
          {
            "data-pcw-ping-body": "",
            style: {
              margin: 0,
              padding: 12,
              borderRadius: 8,
              border: "1px solid var(--dsw-alias-border-secondary, rgba(128, 128, 128, 0.3))",
              fontSize: 12,
              whiteSpace: "pre-wrap",
              overflow: "auto"
            },
            children: JSON.stringify(state.json, null, 2)
          }
        )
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
        { name: "sidebar.panellist", id: PANEL_ID, order: 14, label: () => "\u5185\u5BB9\u5DE5\u4F5C\u53F0" },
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
