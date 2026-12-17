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
    meta: function () {
      return { stylesheets: { 'src/client/ui.css': { text: function () { return "/* src/client/ui.css */\n.pcw-root {\n  --pcw-accent: #F59E0B;\n  --pcw-bg: var(--dsw-alias-bg-base);\n  --pcw-surface: var(--dsw-alias-card-fill);\n  --pcw-surface-raised: var(--dsw-alias-bg-layer-1);\n  --pcw-surface-muted: var(--dsw-alias-bg-layer-2);\n  --pcw-border: var(--dsw-alias-border-l2);\n  --pcw-border-strong: var(--dsw-alias-border-l3);\n  --pcw-text: var(--dsw-alias-label-primary);\n  --pcw-text-secondary: var(--dsw-alias-label-secondary);\n  --pcw-text-tertiary: var(--dsw-alias-label-tertiary);\n  --pcw-hover: var(--dsw-alias-interactive-bg-hover);\n  --pcw-active: var(--dsw-alias-interactive-bg-active);\n  --pcw-primary: var(--dsw-alias-button-primary-fill);\n  --pcw-primary-hover: var(--dsw-alias-button-primary-hover);\n  --pcw-primary-text: var(--dsw-alias-label-primary-foreground);\n  --pcw-success: var(--dsw-alias-state-success-primary);\n  --pcw-warn: var(--dsw-alias-state-warn-primary);\n  --pcw-danger: var(--dsw-alias-state-error-primary);\n  --pcw-info: var(--dsw-alias-state-business-primary);\n  --pcw-radius-sm: var(--dsw-radius-sm);\n  --pcw-radius-md: var(--dsw-radius-md);\n  --pcw-radius-lg: var(--dsw-radius-lg);\n  --pcw-shadow: var(--dsw-shadow-lv1);\n  --pcw-focus: var(--dsw-focus-ring-color, var(--dsw-alias-state-business-primary));\n  color: var(--pcw-text);\n  background: var(--pcw-bg);\n  font-family: var(--dsw-font-family, var(--dsh-font-family-text));\n  font-size: var(--dsh-content-font-size, 14px);\n  line-height: 1.5;\n  min-height: 0;\n  display: flex;\n  flex-direction: column;\n  gap: 12px;\n  padding: 16px 20px 24px;\n  box-sizing: border-box;\n}\n.pcw-root * {\n  box-sizing: border-box;\n}\n.pcw-root :focus-visible {\n  outline: var(--dsw-focus-ring-width) solid var(--pcw-focus);\n  outline-offset: 2px;\n}\n.pcw-root h1,\n.pcw-root h2,\n.pcw-root h3 {\n  margin: 0;\n  color: var(--pcw-text);\n  font-weight: 600;\n}\n.pcw-root p {\n  margin: 0;\n}\n.pcw-root a {\n  color: var(--dsw-alias-link);\n  text-decoration: underline;\n  text-underline-offset: 2px;\n  overflow-wrap: anywhere;\n}\n.pcw-root button {\n  font: inherit;\n}\n.pcw-root input,\n.pcw-root select,\n.pcw-root textarea {\n  font: inherit;\n  color: var(--pcw-text);\n}\n.pcw-shell-head {\n  display: flex;\n  align-items: center;\n  gap: 10px;\n  flex-wrap: wrap;\n}\n.pcw-brand {\n  display: flex;\n  align-items: center;\n  gap: 8px;\n  min-width: 0;\n}\n.pcw-brand-icon {\n  display: inline-flex;\n  align-items: center;\n  justify-content: center;\n  width: 28px;\n  height: 28px;\n  border-radius: var(--pcw-radius-sm);\n  background: var(--pcw-surface-muted);\n  color: var(--pcw-text);\n  border: 1px solid var(--pcw-border);\n}\n.pcw-brand-dot {\n  width: 6px;\n  height: 6px;\n  border-radius: 50%;\n  background: var(--pcw-accent);\n  flex: none;\n}\n.pcw-shell-title {\n  font-size: 18px;\n}\n.pcw-shell-sub {\n  color: var(--pcw-text-secondary);\n  font-size: 12px;\n}\n.pcw-shell-status {\n  margin-left: auto;\n  display: flex;\n  align-items: center;\n  gap: 8px;\n  flex-wrap: wrap;\n}\n.pcw-phase {\n  font-size: 11px;\n  color: var(--pcw-text-tertiary);\n}\n.pcw-nav {\n  display: flex;\n  gap: 4px;\n  flex-wrap: wrap;\n  border-bottom: 1px solid var(--pcw-border);\n  padding-bottom: 6px;\n}\n.pcw-nav-item {\n  position: relative;\n}\n.pcw-nav-btn {\n  border: 0;\n  background: transparent;\n  cursor: pointer;\n  padding: 7px 10px;\n  border-radius: var(--pcw-radius-sm);\n  color: var(--pcw-text-secondary);\n  font-weight: 500;\n  display: inline-flex;\n  align-items: center;\n  gap: 6px;\n}\n.pcw-nav-btn:hover {\n  background: var(--pcw-hover);\n  color: var(--pcw-text);\n}\n.pcw-nav-btn[aria-current=page] {\n  color: var(--pcw-text);\n  font-weight: 600;\n  background: var(--pcw-surface-muted);\n}\n.pcw-nav-btn[aria-current=page]::after {\n  content: \"\";\n  position: absolute;\n  left: 10px;\n  right: 10px;\n  bottom: -7px;\n  height: 2px;\n  background: var(--pcw-accent);\n  border-radius: 2px;\n}\n.pcw-view-container {\n  min-height: 0;\n}\n.pcw-page-head {\n  display: flex;\n  align-items: flex-start;\n  justify-content: space-between;\n  gap: 12px;\n  flex-wrap: wrap;\n  margin-bottom: 12px;\n}\n.pcw-page-heading {\n  min-width: 0;\n  display: flex;\n  flex-direction: column;\n  gap: 4px;\n}\n.pcw-page-title {\n  font-size: 17px;\n  line-height: 1.3;\n}\n.pcw-page-summary {\n  color: var(--pcw-text-secondary);\n  font-size: 12px;\n}\n.pcw-page-actions {\n  display: flex;\n  gap: 8px;\n  flex-wrap: wrap;\n  align-items: center;\n}\n.pcw-view {\n  display: flex;\n  flex-direction: column;\n  gap: 12px;\n  min-width: 0;\n}\n.pcw-btn {\n  display: inline-flex;\n  align-items: center;\n  justify-content: center;\n  gap: 6px;\n  cursor: pointer;\n  border-radius: var(--pcw-radius-sm);\n  border: 1px solid var(--pcw-border-strong);\n  background: var(--pcw-surface-raised);\n  color: var(--pcw-text);\n  padding: 6px 12px;\n  font-weight: 500;\n  line-height: 1.35;\n  white-space: nowrap;\n  transition: background-color 120ms ease, border-color 120ms ease;\n}\n.pcw-btn:hover:not(:disabled) {\n  background: var(--pcw-hover);\n}\n.pcw-btn:disabled {\n  opacity: 0.55;\n  cursor: not-allowed;\n}\n.pcw-btn-primary {\n  background: var(--pcw-primary);\n  border-color: var(--pcw-primary);\n  color: var(--pcw-primary-text);\n}\n.pcw-btn-primary:hover:not(:disabled) {\n  background: var(--pcw-primary-hover);\n  border-color: var(--pcw-primary-hover);\n}\n.pcw-btn-danger {\n  background: var(--pcw-danger-bg);\n  border-color: var(--pcw-danger);\n  color: var(--pcw-danger);\n}\n.pcw-btn-ghost {\n  background: transparent;\n  border-color: transparent;\n  color: var(--pcw-text-secondary);\n}\n.pcw-btn-ghost:hover:not(:disabled) {\n  background: var(--pcw-hover);\n  color: var(--pcw-text);\n}\n.pcw-btn-sm {\n  padding: 3px 8px;\n  font-size: 11px;\n}\n.pcw-btn-lg {\n  padding: 8px 14px;\n}\n.pcw-badge {\n  display: inline-flex;\n  align-items: center;\n  gap: 5px;\n  border-radius: 999px;\n  padding: 2px 8px;\n  font-size: 11px;\n  line-height: 1.5;\n  font-weight: 500;\n  border: 1px solid transparent;\n  white-space: nowrap;\n}\n.pcw-badge-dot {\n  width: 5px;\n  height: 5px;\n  border-radius: 50%;\n  background: currentColor;\n}\n.pcw-badge-neutral {\n  background: var(--pcw-surface-muted);\n  color: var(--pcw-text-secondary);\n  border-color: var(--pcw-border);\n}\n.pcw-badge-success {\n  background: var(--pcw-success-bg);\n  color: var(--pcw-success);\n  border-color: var(--pcw-success);\n}\n.pcw-badge-warn {\n  background: var(--pcw-warn-bg);\n  color: var(--pcw-warn);\n  border-color: var(--pcw-warn);\n}\n.pcw-badge-danger {\n  background: var(--pcw-danger-bg);\n  color: var(--pcw-danger);\n  border-color: var(--pcw-danger);\n}\n.pcw-badge-info {\n  background: var(--pcw-info-bg);\n  color: var(--pcw-info);\n  border-color: var(--pcw-info);\n}\n.pcw-card {\n  background: var(--pcw-surface);\n  border: 1px solid var(--pcw-border);\n  border-radius: var(--pcw-radius-md);\n  padding: 12px 14px;\n  display: flex;\n  flex-direction: column;\n  gap: 10px;\n  min-width: 0;\n  box-shadow: var(--pcw-shadow);\n}\n.pcw-card-head {\n  display: flex;\n  align-items: flex-start;\n  justify-content: space-between;\n  gap: 10px;\n  flex-wrap: wrap;\n}\n.pcw-card-heading {\n  display: flex;\n  flex-direction: column;\n  gap: 2px;\n  min-width: 0;\n}\n.pcw-card-title {\n  font-size: 13px;\n  line-height: 1.4;\n}\n.pcw-card-subtitle {\n  color: var(--pcw-text-secondary);\n  font-size: 12px;\n}\n.pcw-card-actions {\n  display: flex;\n  gap: 6px;\n  flex-wrap: wrap;\n  align-items: center;\n}\n.pcw-card-body {\n  display: flex;\n  flex-direction: column;\n  gap: 8px;\n  min-width: 0;\n}\n.pcw-alert {\n  display: flex;\n  align-items: flex-start;\n  justify-content: space-between;\n  gap: 8px;\n  padding: 8px 10px;\n  border-radius: var(--pcw-radius-sm);\n  border: 1px solid var(--pcw-border);\n  background: var(--pcw-surface-muted);\n  font-size: 12px;\n  color: var(--pcw-text-secondary);\n}\n.pcw-alert-text {\n  min-width: 0;\n  overflow-wrap: anywhere;\n}\n.pcw-alert-danger {\n  background: var(--pcw-danger-bg);\n  border-color: var(--pcw-danger);\n  color: var(--pcw-danger);\n}\n.pcw-alert-warn {\n  background: var(--pcw-warn-bg);\n  border-color: var(--pcw-warn);\n  color: var(--pcw-warn);\n}\n.pcw-alert-success {\n  background: var(--pcw-success-bg);\n  border-color: var(--pcw-success);\n  color: var(--pcw-success);\n}\n.pcw-alert-info {\n  background: var(--pcw-info-bg);\n  border-color: var(--pcw-info);\n  color: var(--pcw-info);\n}\n.pcw-empty {\n  display: flex;\n  flex-direction: column;\n  align-items: center;\n  justify-content: center;\n  gap: 6px;\n  text-align: center;\n  padding: 26px 16px;\n  border: 1px dashed var(--pcw-border-strong);\n  border-radius: var(--pcw-radius-md);\n  background: var(--pcw-surface);\n  color: var(--pcw-text-secondary);\n}\n.pcw-empty-icon {\n  font-size: 20px;\n  color: var(--pcw-accent);\n  line-height: 1;\n}\n.pcw-empty-title {\n  color: var(--pcw-text);\n  font-size: 13px;\n}\n.pcw-empty-desc {\n  max-width: 52ch;\n  font-size: 12px;\n}\n.pcw-empty-action {\n  margin-top: 4px;\n  display: flex;\n  gap: 8px;\n  flex-wrap: wrap;\n  justify-content: center;\n}\n.pcw-skeleton {\n  display: flex;\n  flex-direction: column;\n  gap: 8px;\n  padding: 12px;\n  border: 1px solid var(--pcw-border);\n  border-radius: var(--pcw-radius-md);\n}\n.pcw-skeleton-line {\n  display: block;\n  height: 10px;\n  border-radius: 4px;\n  background: var(--dsw-alias-bg-skeleton);\n}\n.pcw-skeleton-line-1 {\n  width: 82%;\n}\n.pcw-skeleton-line-2 {\n  width: 64%;\n}\n.pcw-skeleton-line-3 {\n  width: 46%;\n}\n.pcw-spinner-wrap {\n  display: inline-flex;\n  align-items: center;\n  gap: 8px;\n  color: var(--pcw-text-secondary);\n  font-size: 12px;\n}\n.pcw-spinner {\n  width: 12px;\n  height: 12px;\n  border-radius: 50%;\n  border: 2px solid var(--pcw-border-strong);\n  border-top-color: var(--pcw-accent);\n  animation: pcw-spin 0.9s linear infinite;\n}\n@keyframes pcw-spin {\n  to {\n    transform: rotate(360deg);\n  }\n}\n@media (prefers-reduced-motion: reduce) {\n  .pcw-spinner {\n    animation: none;\n  }\n  .pcw-btn {\n    transition: none;\n  }\n}\n.pcw-input,\n.pcw-select,\n.pcw-textarea {\n  width: 100%;\n  min-height: 30px;\n  border: 1px solid var(--pcw-border-strong);\n  border-radius: var(--pcw-radius-sm);\n  background: var(--pcw-surface-raised);\n  color: var(--pcw-text);\n  padding: 5px 8px;\n  font-size: 12px;\n}\n.pcw-textarea {\n  min-height: 72px;\n  resize: vertical;\n}\n.pcw-field {\n  display: flex;\n  flex-direction: column;\n  gap: 4px;\n  min-width: 0;\n}\n.pcw-field-label {\n  font-size: 11px;\n  font-weight: 500;\n  color: var(--pcw-text-secondary);\n}\n.pcw-field-hint {\n  font-size: 11px;\n  color: var(--pcw-text-tertiary);\n}\n.pcw-form-inline {\n  display: flex;\n  flex-wrap: wrap;\n  gap: 8px;\n  align-items: flex-end;\n}\n.pcw-form-inline .pcw-field {\n  flex: 1 1 160px;\n}\n.pcw-form-grid {\n  display: grid;\n  grid-template-columns: repeat(auto-fit, minmax(180px, 1fr));\n  gap: 8px;\n  align-items: end;\n}\n.pcw-table-wrap {\n  overflow-x: auto;\n  max-width: 100%;\n}\n.pcw-table {\n  width: 100%;\n  border-collapse: collapse;\n  font-size: 12px;\n}\n.pcw-table th {\n  text-align: left;\n  font-weight: 600;\n  color: var(--pcw-text-secondary);\n  padding: 7px 8px;\n  border-bottom: 1px solid var(--pcw-border-strong);\n  white-space: nowrap;\n}\n.pcw-table td {\n  padding: 7px 8px;\n  border-bottom: 1px solid var(--pcw-border);\n  vertical-align: top;\n}\n.pcw-table tr:last-child td {\n  border-bottom: 0;\n}\n.pcw-table tbody tr:hover {\n  background: var(--pcw-hover);\n}\n.pcw-table .pcw-cell-truncate {\n  max-width: 280px;\n  overflow: hidden;\n  text-overflow: ellipsis;\n  white-space: nowrap;\n}\n.pcw-table .pcw-cell-actions {\n  white-space: nowrap;\n}\n.pcw-metrics {\n  display: grid;\n  grid-template-columns: repeat(4, minmax(0, 1fr));\n  gap: 10px;\n}\n.pcw-metric {\n  background: var(--pcw-surface);\n  border: 1px solid var(--pcw-border);\n  border-radius: var(--pcw-radius-md);\n  padding: 10px 12px;\n  display: flex;\n  flex-direction: column;\n  gap: 2px;\n  min-width: 0;\n}\n.pcw-metric-label {\n  font-size: 11px;\n  color: var(--pcw-text-tertiary);\n}\n.pcw-metric-value {\n  font-size: 20px;\n  font-weight: 600;\n  line-height: 1.2;\n}\n.pcw-metric-hint {\n  font-size: 11px;\n  color: var(--pcw-text-secondary);\n}\n.pcw-metric-attention {\n  border-color: var(--pcw-warn);\n}\n.pcw-metric-attention .pcw-metric-value {\n  color: var(--pcw-warn);\n}\n.pcw-grid-2 {\n  display: grid;\n  grid-template-columns: minmax(0, 1.15fr) minmax(0, 1fr);\n  gap: 12px;\n  align-items: start;\n}\n.pcw-stack {\n  display: flex;\n  flex-direction: column;\n  gap: 8px;\n  min-width: 0;\n}\n.pcw-row {\n  display: flex;\n  align-items: center;\n  gap: 8px;\n  flex-wrap: wrap;\n  min-width: 0;\n}\n.pcw-row-between {\n  display: flex;\n  align-items: center;\n  justify-content: space-between;\n  gap: 8px;\n  flex-wrap: wrap;\n}\n.pcw-muted {\n  color: var(--pcw-text-secondary);\n  font-size: 12px;\n}\n.pcw-caption {\n  color: var(--pcw-text-tertiary);\n  font-size: 11px;\n}\n.pcw-mono {\n  font-family:\n    ui-monospace,\n    SFMono-Regular,\n    Menlo,\n    Consolas,\n    monospace;\n  font-size: 11px;\n}\n.pcw-break {\n  overflow-wrap: anywhere;\n  word-break: break-word;\n}\n.pcw-list {\n  margin: 0;\n  padding: 0;\n  list-style: none;\n  display: flex;\n  flex-direction: column;\n  gap: 6px;\n}\n.pcw-list-item {\n  border: 1px solid var(--pcw-border);\n  border-radius: var(--pcw-radius-sm);\n  padding: 8px 10px;\n  background: var(--pcw-surface-raised);\n  display: flex;\n  flex-direction: column;\n  gap: 4px;\n}\n.pcw-link-btn {\n  border: 0;\n  background: transparent;\n  padding: 0;\n  color: var(--dsw-alias-link);\n  cursor: pointer;\n  text-align: left;\n  text-decoration: underline;\n  text-underline-offset: 2px;\n  font-weight: 500;\n}\n.pcw-link-btn:hover {\n  opacity: 0.82;\n}\n.pcw-kv {\n  display: grid;\n  grid-template-columns: max-content minmax(0, 1fr);\n  gap: 4px 10px;\n  font-size: 12px;\n  margin: 0;\n}\n.pcw-kv dt {\n  color: var(--pcw-text-tertiary);\n}\n.pcw-kv dd {\n  margin: 0;\n  min-width: 0;\n  overflow-wrap: anywhere;\n}\n.pcw-code {\n  margin: 0;\n  padding: 8px;\n  border-radius: var(--pcw-radius-sm);\n  background: var(--pcw-surface-muted);\n  border: 1px solid var(--pcw-border);\n  font-family:\n    ui-monospace,\n    SFMono-Regular,\n    Menlo,\n    Consolas,\n    monospace;\n  font-size: 11px;\n  white-space: pre-wrap;\n  overflow-wrap: anywhere;\n  max-height: 220px;\n  overflow: auto;\n}\n.pcw-details {\n  font-size: 12px;\n}\n.pcw-details summary {\n  cursor: pointer;\n  color: var(--pcw-text-secondary);\n}\n.pcw-progress {\n  width: 100%;\n  height: 6px;\n  accent-color: var(--pcw-accent);\n}\n.pcw-ideas-toolbar {\n  display: flex;\n  gap: 8px;\n  flex-wrap: wrap;\n  align-items: flex-end;\n}\n.pcw-ideas-toolbar .pcw-field {\n  flex: 1 1 180px;\n}\n.pcw-idea-detail td {\n  background: var(--pcw-surface-muted);\n}\n.pcw-pipeline-columns {\n  display: flex;\n  gap: 10px;\n  align-items: flex-start;\n  overflow-x: auto;\n  padding-bottom: 4px;\n  max-width: 100%;\n}\n.pcw-pipeline-column {\n  min-width: 168px;\n  width: 168px;\n  flex: 0 0 168px;\n  background: var(--pcw-surface);\n  border: 1px solid var(--pcw-border);\n  border-radius: var(--pcw-radius-md);\n  padding: 8px;\n  display: flex;\n  flex-direction: column;\n  gap: 6px;\n}\n.pcw-pipeline-col-head {\n  display: flex;\n  align-items: center;\n  justify-content: space-between;\n  gap: 6px;\n  font-size: 12px;\n  font-weight: 600;\n}\n.pcw-pipeline-card {\n  width: 100%;\n  text-align: left;\n  border: 1px solid var(--pcw-border);\n  border-radius: var(--pcw-radius-sm);\n  background: var(--pcw-surface-raised);\n  color: var(--pcw-text);\n  padding: 7px 8px;\n  cursor: pointer;\n  display: flex;\n  flex-direction: column;\n  gap: 4px;\n}\n.pcw-pipeline-card:hover {\n  border-color: var(--pcw-border-strong);\n  background: var(--pcw-hover);\n}\n.pcw-pipeline-mobile-filter {\n  display: none;\n}\n.pcw-detail-grid {\n  display: grid;\n  grid-template-columns: minmax(0, 1.6fr) minmax(0, 1fr);\n  gap: 12px;\n  align-items: start;\n}\n.pcw-publish-grid {\n  display: grid;\n  grid-template-columns: minmax(0, 1fr) minmax(0, 1fr);\n  gap: 12px;\n  align-items: start;\n}\n.pcw-revision-panel {\n  border-color: var(--pcw-warn);\n  background: var(--pcw-warn-bg);\n}\n.pcw-revision-panel .pcw-card-title {\n  color: var(--pcw-warn);\n}\n.pcw-task-card {\n  border: 1px solid var(--pcw-border);\n  border-radius: var(--pcw-radius-sm);\n  padding: 8px 10px;\n  background: var(--pcw-surface-raised);\n  display: flex;\n  flex-direction: column;\n  gap: 6px;\n}\n.pcw-link-row {\n  display: flex;\n  align-items: flex-start;\n  justify-content: space-between;\n  gap: 8px;\n  flex-wrap: wrap;\n}\n.pcw-confirm-inline {\n  display: inline-flex;\n  gap: 6px;\n  align-items: center;\n  flex-wrap: wrap;\n}\n.pcw-ai-prompt {\n  min-height: 180px;\n  font-family:\n    ui-monospace,\n    SFMono-Regular,\n    Menlo,\n    Consolas,\n    monospace;\n  font-size: 11px;\n}\n.pcw-channel-grid {\n  display: grid;\n  grid-template-columns: repeat(auto-fit, minmax(260px, 1fr));\n  gap: 10px;\n}\n.pcw-backup-list {\n  display: flex;\n  flex-direction: column;\n  gap: 6px;\n}\n.pcw-steps {\n  display: flex;\n  flex-direction: column;\n  gap: 8px;\n}\n.pcw-step {\n  border: 1px solid var(--pcw-border);\n  border-radius: var(--pcw-radius-sm);\n  padding: 10px;\n  background: var(--pcw-surface-raised);\n  display: flex;\n  flex-direction: column;\n  gap: 8px;\n}\n.pcw-step-title {\n  display: flex;\n  align-items: center;\n  gap: 8px;\n  font-size: 12px;\n  font-weight: 600;\n}\n.pcw-step-num {\n  width: 20px;\n  height: 20px;\n  border-radius: 50%;\n  background: var(--pcw-surface-muted);\n  color: var(--pcw-text-secondary);\n  display: inline-flex;\n  align-items: center;\n  justify-content: center;\n  font-size: 11px;\n  flex: none;\n}\n.pcw-preflight-checks {\n  display: flex;\n  flex-direction: column;\n  gap: 6px;\n}\n.pcw-check {\n  display: flex;\n  align-items: flex-start;\n  gap: 6px;\n  font-size: 12px;\n}\n.pcw-check-info {\n  color: var(--pcw-text-secondary);\n}\n.pcw-check-warn {\n  color: var(--pcw-warn);\n}\n.pcw-check-block {\n  color: var(--pcw-danger);\n  font-weight: 500;\n}\n.pcw-copy-layout {\n  display: flex;\n  gap: 12px;\n  flex-wrap: wrap;\n  align-items: flex-start;\n}\n.pcw-copy-canvas {\n  width: 375px;\n  max-width: 100%;\n  background: #ffffff;\n  color: #111111;\n  border-radius: var(--pcw-radius-md);\n  border: 1px solid var(--pcw-border-strong);\n  padding: 14px;\n  box-shadow: var(--pcw-shadow);\n}\n.pcw-copy-canvas-title {\n  font-size: 16px;\n  font-weight: 700;\n  line-height: 1.4;\n  margin-bottom: 10px;\n  color: #111111;\n}\n.pcw-copy-preview {\n  color: #111111;\n  font-size: 14px;\n  line-height: 1.7;\n  overflow-wrap: anywhere;\n}\n.pcw-copy-preview img {\n  max-width: 100%;\n  height: auto;\n}\n.pcw-copy-meta {\n  flex: 1 1 220px;\n  min-width: 0;\n  display: flex;\n  flex-direction: column;\n  gap: 6px;\n}\n.pcw-copy-image-row {\n  font-size: 11px;\n  color: var(--pcw-text-secondary);\n}\n.pcw-dialog-backdrop {\n  position: fixed;\n  inset: 0;\n  z-index: 50;\n  background: var(--dsw-alias-bg-overlay);\n  display: flex;\n  align-items: center;\n  justify-content: center;\n  padding: 16px;\n}\n.pcw-dialog {\n  width: min(560px, 100%);\n  max-height: 86vh;\n  overflow: auto;\n  background: var(--dsw-alias-bg-layer-1);\n  color: var(--pcw-text);\n  border: 1px solid var(--pcw-border-strong);\n  border-radius: var(--pcw-radius-lg);\n  box-shadow: var(--dsw-shadow-lv3);\n  padding: 16px;\n  display: flex;\n  flex-direction: column;\n  gap: 10px;\n}\n.pcw-dialog-title {\n  font-size: 15px;\n  font-weight: 600;\n}\n.pcw-dialog-actions {\n  display: flex;\n  gap: 8px;\n  flex-wrap: wrap;\n  justify-content: flex-end;\n  margin-top: 4px;\n}\n.pcw-toast {\n  position: sticky;\n  bottom: 8px;\n  z-index: 20;\n  display: flex;\n  align-items: center;\n  justify-content: space-between;\n  gap: 8px;\n  padding: 8px 10px;\n  border-radius: var(--pcw-radius-sm);\n  border: 1px solid var(--pcw-border-strong);\n  background: var(--dsw-alias-toast-bg);\n  color: var(--dsw-alias-toast-label);\n  box-shadow: var(--dsw-shadow-lv2);\n  font-size: 12px;\n}\n.pcw-toast-success {\n  border-color: var(--pcw-success);\n}\n.pcw-toast-danger {\n  border-color: var(--pcw-danger);\n}\n.pcw-toast-info {\n  border-color: var(--pcw-info);\n}\n.pcw-toast-text {\n  min-width: 0;\n  overflow-wrap: anywhere;\n}\n@media (max-width: 1000px) {\n  .pcw-metrics {\n    grid-template-columns: repeat(2, minmax(0, 1fr));\n  }\n  .pcw-detail-grid,\n  .pcw-publish-grid,\n  .pcw-grid-2 {\n    grid-template-columns: minmax(0, 1fr);\n  }\n}\n@media (max-width: 720px) {\n  .pcw-root {\n    padding: 12px;\n    gap: 10px;\n  }\n  .pcw-shell-status {\n    margin-left: 0;\n    width: 100%;\n  }\n  .pcw-nav {\n    flex-wrap: nowrap;\n    overflow-x: auto;\n    padding-bottom: 8px;\n  }\n  .pcw-nav-item {\n    flex: none;\n  }\n  .pcw-pipeline-columns {\n    display: none;\n  }\n  .pcw-pipeline-mobile-filter {\n    display: flex;\n    gap: 6px;\n    flex-wrap: wrap;\n  }\n  .pcw-pipeline-mobile-filter .pcw-btn[aria-pressed=true] {\n    background: var(--pcw-surface-muted);\n    border-color: var(--pcw-accent);\n    color: var(--pcw-text);\n    font-weight: 600;\n  }\n  .pcw-form-inline .pcw-field,\n  .pcw-ideas-toolbar .pcw-field {\n    flex-basis: 100%;\n  }\n  .pcw-copy-canvas {\n    width: 100%;\n  }\n  .pcw-page-title {\n    font-size: 16px;\n  }\n  .pcw-dialog {\n    padding: 12px;\n  }\n  .pcw-kv {\n    grid-template-columns: minmax(0, 1fr);\n  }\n}\n@media (max-width: 420px) {\n  .pcw-metrics {\n    grid-template-columns: minmax(0, 1fr);\n  }\n}\n.pcw-mb-4 {\n  margin-bottom: 4px;\n}\n.pcw-copy-hidden-textarea {\n  position: fixed;\n  left: -9999px;\n  top: 0;\n  width: 1px;\n  height: 1px;\n  opacity: 0;\n  pointer-events: none;\n}\n.pcw-root .pcw-nav-btn.pcw-btn {\n  border: 0;\n  background: transparent;\n  padding: 7px 10px;\n  color: var(--pcw-text-secondary);\n  font-weight: 500;\n  box-shadow: none;\n}\n.pcw-root .pcw-nav-btn.pcw-btn:hover {\n  background: var(--pcw-hover);\n  color: var(--pcw-text);\n}\n.pcw-root .pcw-nav-btn.pcw-btn[aria-current=page] {\n  background: var(--pcw-surface-muted);\n  color: var(--pcw-text);\n  font-weight: 600;\n}\n.pcw-root button.pcw-metric {\n  text-align: left;\n  cursor: pointer;\n  color: inherit;\n  font: inherit;\n}\n.pcw-root button.pcw-metric:hover {\n  border-color: var(--pcw-border-strong);\n  background: var(--pcw-hover);\n}\n.pcw-root {\n  --pcw-success-bg: color-mix(in srgb, var(--pcw-success) 12%, transparent);\n  --pcw-warn-bg: color-mix(in srgb, var(--pcw-warn) 14%, transparent);\n  --pcw-danger-bg: color-mix(in srgb, var(--pcw-danger) 12%, transparent);\n  --pcw-info-bg: color-mix(in srgb, var(--pcw-info) 12%, transparent);\n}\n.pcw-root .pcw-badge-success {\n  background: var(--pcw-success-bg);\n  border-color: color-mix(in srgb, var(--pcw-success) 38%, transparent);\n  color: var(--pcw-success);\n}\n.pcw-root .pcw-badge-warn {\n  background: var(--pcw-warn-bg);\n  border-color: color-mix(in srgb, var(--pcw-warn) 42%, transparent);\n  color: var(--pcw-warn);\n}\n.pcw-root .pcw-badge-danger {\n  background: var(--pcw-danger-bg);\n  border-color: color-mix(in srgb, var(--pcw-danger) 38%, transparent);\n  color: var(--pcw-danger);\n}\n.pcw-root .pcw-badge-info {\n  background: var(--pcw-info-bg);\n  border-color: color-mix(in srgb, var(--pcw-info) 38%, transparent);\n  color: var(--pcw-info);\n}\n.pcw-root .pcw-alert-danger {\n  background: var(--pcw-danger-bg);\n  border-color: color-mix(in srgb, var(--pcw-danger) 42%, transparent);\n  color: var(--pcw-danger);\n}\n.pcw-root .pcw-alert-warn {\n  background: var(--pcw-warn-bg);\n  border-color: color-mix(in srgb, var(--pcw-warn) 45%, transparent);\n  color: var(--pcw-warn);\n}\n.pcw-root .pcw-alert-success {\n  background: var(--pcw-success-bg);\n  border-color: color-mix(in srgb, var(--pcw-success) 42%, transparent);\n  color: var(--pcw-success);\n}\n.pcw-root .pcw-alert-info {\n  background: var(--pcw-info-bg);\n  border-color: color-mix(in srgb, var(--pcw-info) 42%, transparent);\n  color: var(--pcw-info);\n}\n.pcw-root .pcw-revision-panel {\n  background: var(--pcw-warn-bg);\n  border-color: color-mix(in srgb, var(--pcw-warn) 45%, transparent);\n}\n.pcw-root .pcw-dialog {\n  background: var(--dsw-alias-bg-layer-1);\n  color: var(--pcw-text);\n}\n.pcw-root .pcw-toast-success {\n  border-color: var(--pcw-success);\n}\n.pcw-root .pcw-toast-danger {\n  border-color: var(--pcw-danger);\n}\n.pcw-root .pcw-toast-info {\n  border-color: var(--pcw-info);\n}\n.pcw-root .pcw-btn-primary {\n  color: var(--pcw-primary-text);\n}\n.pcw-root .pcw-btn-danger {\n  color: var(--pcw-danger);\n}\n.pcw-root .pcw-metric {\n  color: var(--pcw-text);\n}\n.pcw-root .pcw-link-btn {\n  color: var(--dsw-alias-link);\n}\n.pcw-skip-link {\n  position: static;\n  padding: 2px 6px;\n  border-radius: var(--pcw-radius-sm);\n  background: var(--dsw-alias-bg-layer-1);\n  color: var(--pcw-text-secondary);\n  border: 1px solid var(--pcw-border-strong);\n  font-size: 11px;\n  text-decoration: underline;\n  text-underline-offset: 2px;\n}\n.pcw-raw-btn {\n  border: 0;\n  background: transparent;\n  padding: 0;\n  font: inherit;\n  color: inherit;\n  cursor: pointer;\n  text-align: left;\n}\n.pcw-root .pcw-raw-btn.pcw-pipeline-card {\n  width: 100%;\n  border: 1px solid var(--pcw-border);\n  border-radius: var(--pcw-radius-sm);\n  background: var(--pcw-surface-raised);\n  color: var(--pcw-text);\n  padding: 7px 8px;\n  display: flex;\n  flex-direction: column;\n  gap: 4px;\n}\n.pcw-root .pcw-raw-btn.pcw-pipeline-card:hover {\n  border-color: var(--pcw-border-strong);\n  background: var(--pcw-hover);\n}\n.pcw-root .pcw-raw-btn.pcw-metric {\n  background: var(--pcw-surface);\n  border: 1px solid var(--pcw-border);\n  border-radius: var(--pcw-radius-md);\n  padding: 10px 12px;\n  display: flex;\n  flex-direction: column;\n  gap: 2px;\n  color: var(--pcw-text);\n}\n.pcw-root .pcw-raw-btn.pcw-metric:hover {\n  border-color: var(--pcw-border-strong);\n  background: var(--pcw-hover);\n}\n.pcw-root .pcw-raw-btn.pcw-link-btn {\n  border: 0;\n  background: transparent;\n  padding: 0;\n  color: var(--dsw-alias-link);\n  cursor: pointer;\n  text-align: left;\n  text-decoration: underline;\n  text-underline-offset: 2px;\n  font-weight: 500;\n}\n.pcw-icon-btn {\n  display: inline-flex;\n  align-items: center;\n  justify-content: center;\n  min-width: 28px;\n  min-height: 28px;\n  padding: 2px 6px;\n  border: 1px solid transparent;\n  border-radius: var(--pcw-radius-sm);\n  background: transparent;\n  color: var(--pcw-text-secondary);\n  cursor: pointer;\n  font-size: 15px;\n  line-height: 1;\n}\n.pcw-icon-btn:hover {\n  background: var(--pcw-hover);\n  color: var(--pcw-text);\n}\n.pcw-icon-btn-sm {\n  min-width: 24px;\n  min-height: 24px;\n  font-size: 13px;\n}\n.pcw-error-state {\n  align-items: flex-start;\n  border-color: var(--pcw-danger);\n}\n.pcw-log-viewer {\n  max-height: 240px;\n  overflow: auto;\n}\n.pcw-copy-preview {\n  max-height: 520px;\n  overflow: auto;\n}\n@media (pointer: coarse) {\n  .pcw-input,\n  .pcw-select,\n  .pcw-textarea {\n    font-size: 16px;\n  }\n}\n.pcw-root .pcw-revision-panel .pcw-card-title {\n  color: var(--pcw-text);\n}\n.pcw-root .pcw-badge-success,\n.pcw-root .pcw-alert-success {\n  color: color-mix(in srgb, var(--pcw-success) 40%, var(--pcw-text));\n}\n.pcw-root .pcw-badge-warn,\n.pcw-root .pcw-alert-warn {\n  color: color-mix(in srgb, var(--pcw-warn) 42%, var(--pcw-text));\n}\n.pcw-root .pcw-badge-danger,\n.pcw-root .pcw-alert-danger {\n  color: color-mix(in srgb, var(--pcw-danger) 45%, var(--pcw-text));\n}\n.pcw-root .pcw-badge-info,\n.pcw-root .pcw-alert-info {\n  color: color-mix(in srgb, var(--pcw-info) 45%, var(--pcw-text));\n}\n.pcw-root a {\n  color: color-mix(in srgb, var(--dsw-alias-link) 72%, var(--pcw-text));\n}\n.pcw-root .pcw-link-btn {\n  color: color-mix(in srgb, var(--dsw-alias-link) 72%, var(--pcw-text));\n}\n.pcw-root a.pcw-skip-link {\n  position: static;\n  padding: 2px 6px;\n  border-radius: var(--pcw-radius-sm);\n  background: var(--dsw-alias-bg-layer-1);\n  color: var(--pcw-text-secondary);\n  border: 1px solid var(--pcw-border-strong);\n  font-size: 11px;\n  text-decoration: underline;\n  text-underline-offset: 2px;\n}\n.pcw-root .pcw-btn-danger {\n  color: color-mix(in srgb, var(--pcw-danger) 32%, var(--pcw-text));\n}"; } } } };
    },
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
var React16 = __toESM(require("react"), 1);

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
var React4 = __toESM(require("react"), 1);

// src/client/ui.jsx
var React3 = __toESM(require("react"), 1);

// src/client/components/Button.jsx
var React = __toESM(require("react"), 1);
var import_jsx_runtime = require("react/jsx-runtime");
function Button({
  variant = "secondary",
  size = "md",
  className = "",
  type = "button",
  loading = false,
  disabled = false,
  children,
  ...rest
}) {
  const isRaw = variant === "raw";
  const classes = isRaw ? `pcw-raw-btn ${className}`.trim() : `pcw-btn pcw-btn-${variant} pcw-btn-${size} ${className}`.trim();
  const isDisabled = Boolean(disabled || loading);
  return /* @__PURE__ */ (0, import_jsx_runtime.jsx)(
    "button",
    {
      type,
      className: classes,
      disabled: isDisabled,
      "aria-busy": loading ? "true" : void 0,
      "data-pcw-busy": loading ? "true" : void 0,
      ...rest,
      children: loading ? "处理中…" : children
    }
  );
}

// src/client/components/IconButton.jsx
var React2 = __toESM(require("react"), 1);
var import_jsx_runtime2 = require("react/jsx-runtime");
function IconButton({ label, className = "", type = "button", disabled = false, loading = false, children, ...rest }) {
  if (!label || typeof label !== "string" || label.trim() === "") {
    throw new Error("IconButton requires a non-empty accessible label");
  }
  return /* @__PURE__ */ (0, import_jsx_runtime2.jsx)(
    "button",
    {
      type,
      className: `pcw-icon-btn ${className}`.trim(),
      "aria-label": label,
      title: rest.title ?? label,
      disabled: Boolean(disabled || loading),
      "aria-busy": loading ? "true" : void 0,
      ...rest,
      children
    }
  );
}

// src/client/ui-helpers.js
var ARTICLE_STATUS = {
  idea: "想法",
  outline: "大纲",
  drafting: "写作",
  in_review: "审校",
  ready: "就绪",
  publishing: "发布中",
  published: "已发布",
  needs_revision: "需修订",
  archived: "归档"
};
var TASK_STATUS = { todo: "待办", doing: "进行中", blocked: "阻塞", review: "评审", done: "完成" };
var PUBLICATION_STATUS = {
  pending: "待确认",
  draft_pushed: "草稿已推（后置）",
  published: "已发布",
  failed: "失败",
  stale: "已过期",
  not_applicable: "不适用",
  manual_done: "手工完成",
  cancelled: "不适用"
};
var IDEA_STATUS = { idea: "想法", writing: "写作中", ready: "可发布", published: "已发布", dropped: "放弃" };
var TIER_LABEL = { auto: "自动发布", draft: "草稿", export: "导出", manual: "手工" };
var CHANNEL_LABEL = { "site-vitepress": "站点 VitePress", wechat: "微信公众号", jianshu: "简书", generic: "通用渠道" };
var GATE_LABEL = { site: "站点", export: "导出", manual: "人工", draft_push: "草稿推送（后置）" };
var LINK_KIND_LABEL = { external: "外部链接", requirement: "需求", engineering: "工程" };
var SEVERITY_LABEL = { block: "阻断", warn: "提醒", info: "信息" };
function labelOf(map, value, fallback = "未知") {
  if (value === null || value === void 0 || value === "") return fallback;
  return map[value] ?? (fallback === void 0 ? "其他" : fallback);
}
function articleStatusLabel(value) {
  return labelOf(ARTICLE_STATUS, value);
}
function taskStatusLabel(value) {
  return labelOf(TASK_STATUS, value);
}
function publicationStatusLabel(value) {
  return labelOf(PUBLICATION_STATUS, value);
}
function ideaStatusLabel(value) {
  return labelOf(IDEA_STATUS, value, "未知状态");
}
function tierLabel(value) {
  return labelOf(TIER_LABEL, value, "—");
}
function channelLabel(value) {
  return labelOf(CHANNEL_LABEL, value, "未知渠道");
}
function linkKindLabel(value) {
  return labelOf(LINK_KIND_LABEL, value, "其他");
}
function severityLabel(value) {
  return labelOf(SEVERITY_LABEL, value, "信息");
}
function statusTone(value) {
  if (["published", "ready", "manual_done", "done", "configured", "succeeded"].includes(value)) return "success";
  if (["failed", "blocked", "stale", "error", "needs_revision"].includes(value)) return "danger";
  if (["pending", "in_review", "review", "publishing", "doing", "drafting", "warn"].includes(value)) return "warn";
  if (["info", "outline", "idea"].includes(value)) return "info";
  return "neutral";
}
function formatTime(value) {
  if (!value) return "—";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return String(value);
  return date.toLocaleString("zh-CN", { hour12: false });
}
function formatBytes(bytes) {
  const value = Number(bytes);
  if (!Number.isFinite(value) || value < 0) return "—";
  if (value < 1024) return `${value} B`;
  if (value < 1024 * 1024) return `${(value / 1024).toFixed(1)} KB`;
  return `${(value / (1024 * 1024)).toFixed(1)} MB`;
}
function shortHash(value, size = 12) {
  if (!value) return "—";
  const text = String(value);
  return text.length <= size ? text : `${text.slice(0, size)}…`;
}
var VERSION_SOURCE_LABEL = { yuque: "语雀", manual: "手动", refresh: "刷新", import: "导入" };
var JOB_TYPE_LABEL = { "wechat.prepare": "公众号导出", "manual-export.prepare": "手工导出", "site.preview_build": "站点预览", "site.sync_build": "站点同步构建", "site.deploy": "站点部署", "yuque.refresh": "语雀刷新" };
var JOB_STATUS_LABEL = { queued: "排队中", running: "运行中", succeeded: "已完成", failed: "失败", cancelled: "已取消", interrupted: "已中断" };
var BACKUP_REASON_LABEL = { startup: "启动备份", "pre-migrate": "迁移前备份", manual: "手动快照", "pre-restore": "恢复前快照" };
function sourceLabel(value) {
  return labelOf(VERSION_SOURCE_LABEL, value, "—");
}
function jobTypeLabel(value) {
  return labelOf(JOB_TYPE_LABEL, value, "后台任务");
}
function jobStatusLabel(value) {
  return labelOf(JOB_STATUS_LABEL, value, "未知状态");
}
function backupReasonLabel(value) {
  return labelOf(BACKUP_REASON_LABEL, value, "手动快照");
}
function snapshotFormatLabel() {
  return "本地快照";
}
var CREDENTIAL_SOURCE_LABEL = { dsh: "DSH 凭证服务", file: "本地凭证文件", "legacy-file": "本地凭证文件", legacy: "本地凭证文件", none: "无", env: "环境变量" };
var CONFIG_FIELD_LABEL = { preset: "预设", blogRepoDir: "站点仓库目录", siteBaseUrl: "站点基础地址", pagesRepoUrl: "发布仓库地址", branch: "分支", theme: "主题", template: "模板", coverTemplate: "封面模板" };
function credentialSourceLabel(value) {
  return labelOf(CREDENTIAL_SOURCE_LABEL, value, value ? "其他来源" : "无");
}
function configFieldLabel(key) {
  return CONFIG_FIELD_LABEL[key] ?? "其他配置";
}
function authorLabel(value) {
  return !value || value === "ui:local" ? "本地用户" : String(value);
}

// src/client/ui.jsx
var import_jsx_runtime3 = require("react/jsx-runtime");
var PcwUiContext = React3.createContext({ notify: () => {
} });
function usePcwUi() {
  return React3.useContext(PcwUiContext);
}
function Badge({ tone = "neutral", children, dot = false, className = "", ...rest }) {
  return /* @__PURE__ */ (0, import_jsx_runtime3.jsxs)("span", { className: `pcw-badge pcw-badge-${tone} ${className}`.trim(), ...rest, children: [
    dot && /* @__PURE__ */ (0, import_jsx_runtime3.jsx)("span", { className: "pcw-badge-dot", "aria-hidden": "true" }),
    children
  ] });
}
function StatusBadge({ value, label, tone, ...rest }) {
  return /* @__PURE__ */ (0, import_jsx_runtime3.jsx)(Badge, { tone: tone ?? statusTone(value), ...rest, children: label ?? value ?? "未知" });
}
function Spinner({ label = "加载中…" }) {
  return /* @__PURE__ */ (0, import_jsx_runtime3.jsxs)("span", { className: "pcw-spinner-wrap", role: "status", children: [
    /* @__PURE__ */ (0, import_jsx_runtime3.jsx)("span", { className: "pcw-spinner", "aria-hidden": "true" }),
    /* @__PURE__ */ (0, import_jsx_runtime3.jsx)("span", { children: label })
  ] });
}
function Skeleton({ lines = 3, label = "正在加载" }) {
  return /* @__PURE__ */ (0, import_jsx_runtime3.jsx)("div", { className: "pcw-skeleton", role: "status", "aria-label": label, "data-pcw-skeleton": "", "aria-busy": "true", children: Array.from({ length: lines }).map((_, index) => /* @__PURE__ */ (0, import_jsx_runtime3.jsx)("span", { className: `pcw-skeleton-line pcw-skeleton-line-${index % 3 + 1}` }, index)) });
}
function EmptyState({ title, description, action, icon = "○", name = "empty" }) {
  return /* @__PURE__ */ (0, import_jsx_runtime3.jsxs)("div", { className: "pcw-empty", role: "status", "data-pcw-empty": name, children: [
    /* @__PURE__ */ (0, import_jsx_runtime3.jsx)("span", { className: "pcw-empty-icon", "aria-hidden": "true", children: icon }),
    /* @__PURE__ */ (0, import_jsx_runtime3.jsx)("strong", { className: "pcw-empty-title", children: title }),
    description && /* @__PURE__ */ (0, import_jsx_runtime3.jsx)("div", { className: "pcw-empty-desc", children: description }),
    action && /* @__PURE__ */ (0, import_jsx_runtime3.jsx)("div", { className: "pcw-empty-action", "data-pcw-empty-action": "", children: action })
  ] });
}
function ErrorBanner({ error, onRetry, retryLabel = "重试", fullPage = false, errorState = false, staleBanner = false }) {
  if (!error) return null;
  return /* @__PURE__ */ (0, import_jsx_runtime3.jsxs)(
    "div",
    {
      className: fullPage ? "pcw-card pcw-error-state" : "pcw-alert pcw-alert-danger",
      role: "alert",
      "data-pcw-error": error.code || "",
      "data-pcw-error-code": error.code || "",
      "data-pcw-stale-banner": staleBanner ? "" : void 0,
      "data-pcw-error-state": errorState || fullPage ? "" : void 0,
      children: [
        /* @__PURE__ */ (0, import_jsx_runtime3.jsx)("span", { className: "pcw-alert-text", children: error.message || "操作失败，请稍后重试。" }),
        onRetry && /* @__PURE__ */ (0, import_jsx_runtime3.jsx)(Button, { size: "sm", variant: fullPage ? "primary" : "ghost", "data-pcw-retry": "", onClick: onRetry, children: retryLabel })
      ]
    }
  );
}
function Card({ as: Tag = "section", title, subtitle, actions, children, className = "", ...rest }) {
  return /* @__PURE__ */ (0, import_jsx_runtime3.jsxs)(Tag, { className: `pcw-card ${className}`.trim(), ...rest, children: [
    (title || subtitle || actions) && /* @__PURE__ */ (0, import_jsx_runtime3.jsxs)("div", { className: "pcw-card-head", children: [
      /* @__PURE__ */ (0, import_jsx_runtime3.jsxs)("div", { className: "pcw-card-heading", children: [
        title && /* @__PURE__ */ (0, import_jsx_runtime3.jsx)("h3", { className: "pcw-card-title", children: title }),
        subtitle && /* @__PURE__ */ (0, import_jsx_runtime3.jsx)("div", { className: "pcw-card-subtitle", children: subtitle })
      ] }),
      actions && /* @__PURE__ */ (0, import_jsx_runtime3.jsx)("div", { className: "pcw-card-actions", children: actions })
    ] }),
    /* @__PURE__ */ (0, import_jsx_runtime3.jsx)("div", { className: "pcw-card-body", children })
  ] });
}
function PageHeader({ title, summary, actions, level = 2 }) {
  const Heading = level === 1 ? "h1" : "h2";
  return /* @__PURE__ */ (0, import_jsx_runtime3.jsxs)("header", { className: "pcw-page-head", children: [
    /* @__PURE__ */ (0, import_jsx_runtime3.jsxs)("div", { className: "pcw-page-heading", children: [
      /* @__PURE__ */ (0, import_jsx_runtime3.jsx)(Heading, { className: "pcw-page-title", children: title }),
      summary && /* @__PURE__ */ (0, import_jsx_runtime3.jsx)("p", { className: "pcw-page-summary", children: summary })
    ] }),
    actions && /* @__PURE__ */ (0, import_jsx_runtime3.jsx)("div", { className: "pcw-page-actions", children: actions })
  ] });
}
function Field({ label, hint, htmlFor, children, className = "" }) {
  return /* @__PURE__ */ (0, import_jsx_runtime3.jsxs)("div", { className: `pcw-field ${className}`.trim(), children: [
    /* @__PURE__ */ (0, import_jsx_runtime3.jsx)("label", { className: "pcw-field-label", htmlFor, children: label }),
    children,
    hint && /* @__PURE__ */ (0, import_jsx_runtime3.jsx)("span", { className: "pcw-field-hint", children: hint })
  ] });
}
function TextInput({ className = "", ...rest }) {
  return /* @__PURE__ */ (0, import_jsx_runtime3.jsx)("input", { className: `pcw-input ${className}`.trim(), ...rest });
}
function Select({ className = "", children, ...rest }) {
  return /* @__PURE__ */ (0, import_jsx_runtime3.jsx)("select", { className: `pcw-select ${className}`.trim(), ...rest, children });
}
function Textarea({ className = "", ...rest }) {
  return /* @__PURE__ */ (0, import_jsx_runtime3.jsx)("textarea", { className: `pcw-textarea ${className}`.trim(), ...rest });
}
function Toast({ toast, onDismiss }) {
  if (!toast) return null;
  const tone = toast.tone || "info";
  return /* @__PURE__ */ (0, import_jsx_runtime3.jsxs)("div", { className: `pcw-toast pcw-toast-${tone}`, role: tone === "danger" || tone === "error" ? "alert" : "status", "aria-live": "polite", "data-pcw-toast": tone, "data-pcw-toast-kind": tone, children: [
    /* @__PURE__ */ (0, import_jsx_runtime3.jsx)("span", { className: "pcw-toast-text", children: toast.message }),
    /* @__PURE__ */ (0, import_jsx_runtime3.jsx)(IconButton, { label: "关闭提示", className: "pcw-icon-btn-sm", "data-pcw-toast-close": "", onClick: onDismiss, children: "×" })
  ] });
}
function InlineNotice({ tone = "info", children, role = "status", ...rest }) {
  return /* @__PURE__ */ (0, import_jsx_runtime3.jsx)("div", { className: `pcw-alert pcw-alert-${tone}`, role, ...rest, children: /* @__PURE__ */ (0, import_jsx_runtime3.jsx)("span", { className: "pcw-alert-text", children }) });
}
function useMediaQuery(query) {
  const getMatch = () => typeof window !== "undefined" && typeof window.matchMedia === "function" ? window.matchMedia(query).matches : false;
  const [matches, setMatches] = React3.useState(getMatch);
  React3.useEffect(() => {
    if (typeof window === "undefined" || typeof window.matchMedia !== "function") return void 0;
    const media = window.matchMedia(query);
    const onChange = () => setMatches(media.matches);
    onChange();
    if (typeof media.addEventListener === "function") {
      media.addEventListener("change", onChange);
      return () => media.removeEventListener("change", onChange);
    }
    if (typeof media.addListener === "function") {
      media.addListener(onChange);
      return () => media.removeListener(onChange);
    }
    return void 0;
  }, [query]);
  return matches;
}
function CodeBlock({ children, className = "", ...rest }) {
  return /* @__PURE__ */ (0, import_jsx_runtime3.jsx)("pre", { className: `pcw-code ${className}`.trim(), ...rest, children });
}
function LogViewer({ text, emptyText = "（暂无日志）", className = "", ...rest }) {
  return /* @__PURE__ */ (0, import_jsx_runtime3.jsx)("pre", { className: `pcw-code pcw-log-viewer ${className}`.trim(), ...rest, children: text || emptyText });
}
function DescriptionList({ items = [], className = "" }) {
  return /* @__PURE__ */ (0, import_jsx_runtime3.jsx)("dl", { className: `pcw-kv ${className}`.trim(), children: items.map((item) => /* @__PURE__ */ (0, import_jsx_runtime3.jsxs)(React3.Fragment, { children: [
    /* @__PURE__ */ (0, import_jsx_runtime3.jsx)("dt", { children: item.label }),
    /* @__PURE__ */ (0, import_jsx_runtime3.jsx)("dd", { className: item.mono ? "pcw-mono pcw-break" : "pcw-break", children: item.value })
  ] }, item.label)) });
}
function Table({ caption, children, className = "", ...rest }) {
  return /* @__PURE__ */ (0, import_jsx_runtime3.jsx)("div", { className: "pcw-table-wrap", "data-pcw-table-scroll": "", children: /* @__PURE__ */ (0, import_jsx_runtime3.jsxs)("table", { className: `pcw-table ${className}`.trim(), ...rest, children: [
    caption && /* @__PURE__ */ (0, import_jsx_runtime3.jsx)("caption", { className: "pcw-caption", children: caption }),
    children
  ] }) });
}

// src/client/pages/Dashboard.jsx
var import_jsx_runtime4 = require("react/jsx-runtime");
function Metric({ label, value, hint, attention, onClick }) {
  const body = /* @__PURE__ */ (0, import_jsx_runtime4.jsxs)(import_jsx_runtime4.Fragment, { children: [
    /* @__PURE__ */ (0, import_jsx_runtime4.jsx)("span", { className: "pcw-metric-label", children: label }),
    /* @__PURE__ */ (0, import_jsx_runtime4.jsx)("span", { className: "pcw-metric-value", children: value }),
    hint && /* @__PURE__ */ (0, import_jsx_runtime4.jsx)("span", { className: "pcw-metric-hint", children: hint })
  ] });
  return onClick ? /* @__PURE__ */ (0, import_jsx_runtime4.jsx)(Button, { variant: "raw", className: `pcw-metric ${attention ? "pcw-metric-attention" : ""}`, onClick, children: body }) : /* @__PURE__ */ (0, import_jsx_runtime4.jsx)("div", { className: `pcw-metric ${attention ? "pcw-metric-attention" : ""}`, children: body });
}
function Dashboard({ state, onRefresh, onOpenArticle, onOpenPublish }) {
  const data = state?.data;
  if (!data) {
    return /* @__PURE__ */ (0, import_jsx_runtime4.jsxs)("div", { "data-pcw-view": "dashboard", className: "pcw-view", children: [
      /* @__PURE__ */ (0, import_jsx_runtime4.jsx)(PageHeader, { title: "总览", summary: "正在读取内容工作台状态…" }),
      /* @__PURE__ */ (0, import_jsx_runtime4.jsx)(Skeleton, { lines: 5, label: "正在加载总览" })
    ] });
  }
  const ideas = data.ideas ?? [];
  const articles = data.articles ?? [];
  const tasks = data.tasks ?? [];
  const channels = data.channels ?? [];
  const jobs = data.jobs ?? {};
  const activeJobs = jobs.active ?? [];
  const recentJobs = (jobs.recent ?? []).slice(0, 8);
  const backups = data.backups ?? [];
  const revisionArticles = articles.filter((article) => article.status === "needs_revision" || article.sourceUpdated);
  const activeTasks = tasks.filter((task) => task.status !== "done");
  const blockedTasks = tasks.filter((task) => task.status === "blocked");
  const failedJobs = recentJobs.filter((job) => job.status === "failed");
  const empty = ideas.length === 0 && articles.length === 0 && recentJobs.length === 0;
  const nextStep = revisionArticles.length > 0 ? `${revisionArticles.length} 篇文章需要修订` : blockedTasks.length > 0 ? `${blockedTasks.length} 个任务被阻塞` : failedJobs.length > 0 ? `${failedJobs.length} 个最近任务失败` : activeJobs.length > 0 ? `${activeJobs.length} 个任务正在运行` : "暂无需要立即处理的事项";
  return /* @__PURE__ */ (0, import_jsx_runtime4.jsxs)("div", { "data-pcw-view": "dashboard", className: "pcw-view", children: [
    /* @__PURE__ */ (0, import_jsx_runtime4.jsx)(
      PageHeader,
      {
        title: "总览",
        summary: `${articles.length} 篇文章 · ${ideas.length} 个选题 · ${activeTasks.length} 个待处理任务 · ${channels.length} 个渠道`,
        actions: /* @__PURE__ */ (0, import_jsx_runtime4.jsx)(Button, { variant: "ghost", onClick: onRefresh, children: "刷新状态" })
      }
    ),
    empty ? /* @__PURE__ */ (0, import_jsx_runtime4.jsxs)(Card, { title: "从这里开始", children: [
      /* @__PURE__ */ (0, import_jsx_runtime4.jsx)(
        EmptyState,
        {
          name: "dashboard-empty",
          icon: "○",
          title: "内容工作台还没有数据",
          description: "按三步开始：① 在 DSH 会话让 AI 导入或创建选题；② 关联语雀文档并刷新文章版本；③ 打开发布执行做预检与发布。",
          action: /* @__PURE__ */ (0, import_jsx_runtime4.jsxs)(import_jsx_runtime4.Fragment, { children: [
            /* @__PURE__ */ (0, import_jsx_runtime4.jsx)(Button, { variant: "primary", onClick: () => onOpenArticle?.(null, "ideas"), children: "去选题池" }),
            /* @__PURE__ */ (0, import_jsx_runtime4.jsx)(Button, { onClick: () => onOpenArticle?.(null, "pipeline"), children: "去流水线" }),
            /* @__PURE__ */ (0, import_jsx_runtime4.jsx)(Button, { variant: "ghost", onClick: onRefresh, children: "刷新状态" })
          ] })
        }
      ),
      /* @__PURE__ */ (0, import_jsx_runtime4.jsxs)("ol", { className: "pcw-steps", children: [
        /* @__PURE__ */ (0, import_jsx_runtime4.jsxs)("li", { className: "pcw-step", children: [
          /* @__PURE__ */ (0, import_jsx_runtime4.jsxs)("span", { className: "pcw-step-title", children: [
            /* @__PURE__ */ (0, import_jsx_runtime4.jsx)("span", { className: "pcw-step-num", children: "1" }),
            "导入或创建选题"
          ] }),
          /* @__PURE__ */ (0, import_jsx_runtime4.jsx)("span", { className: "pcw-muted", children: "在 DSH 会话中使用内容工具导入选题池，或直接创建文章。" })
        ] }),
        /* @__PURE__ */ (0, import_jsx_runtime4.jsxs)("li", { className: "pcw-step", children: [
          /* @__PURE__ */ (0, import_jsx_runtime4.jsxs)("span", { className: "pcw-step-title", children: [
            /* @__PURE__ */ (0, import_jsx_runtime4.jsx)("span", { className: "pcw-step-num", children: "2" }),
            "关联语雀文档并刷新版本"
          ] }),
          /* @__PURE__ */ (0, import_jsx_runtime4.jsx)("span", { className: "pcw-muted", children: "在文章详情查看版本与修订任务；源更新后会出现修订提示。" })
        ] }),
        /* @__PURE__ */ (0, import_jsx_runtime4.jsxs)("li", { className: "pcw-step", children: [
          /* @__PURE__ */ (0, import_jsx_runtime4.jsxs)("span", { className: "pcw-step-title", children: [
            /* @__PURE__ */ (0, import_jsx_runtime4.jsx)("span", { className: "pcw-step-num", children: "3" }),
            "预检与发布"
          ] }),
          /* @__PURE__ */ (0, import_jsx_runtime4.jsx)("span", { className: "pcw-muted", children: "站点走 Gate A/B 确认；公众号与手工渠道本地导出后人工粘贴并回填链接。" })
        ] })
      ] })
    ] }) : /* @__PURE__ */ (0, import_jsx_runtime4.jsxs)(import_jsx_runtime4.Fragment, { children: [
      /* @__PURE__ */ (0, import_jsx_runtime4.jsxs)("div", { className: "pcw-metrics", children: [
        /* @__PURE__ */ (0, import_jsx_runtime4.jsx)(Metric, { label: "文章", value: articles.length, hint: `${revisionArticles.length} 篇需修订`, attention: revisionArticles.length > 0, onClick: () => onOpenArticle?.(articles[0]?.id ?? null, "pipeline") }),
        /* @__PURE__ */ (0, import_jsx_runtime4.jsx)(Metric, { label: "待处理任务", value: activeTasks.length, hint: blockedTasks.length > 0 ? `${blockedTasks.length} 个阻塞` : "含修订与内容任务", attention: blockedTasks.length > 0 }),
        /* @__PURE__ */ (0, import_jsx_runtime4.jsx)(Metric, { label: "活动任务", value: activeJobs.length, hint: failedJobs.length > 0 ? `${failedJobs.length} 个最近失败` : "发布/导出异步任务", attention: failedJobs.length > 0 }),
        /* @__PURE__ */ (0, import_jsx_runtime4.jsx)(Metric, { label: "选题", value: ideas.length, hint: "可进入流水线的选题" }),
        /* @__PURE__ */ (0, import_jsx_runtime4.jsx)(Metric, { label: "渠道", value: channels.length, hint: "站点 / 公众号 / 手工" }),
        /* @__PURE__ */ (0, import_jsx_runtime4.jsx)(Metric, { label: "备份快照", value: backups.length, hint: "数据备份与恢复" })
      ] }),
      /* @__PURE__ */ (0, import_jsx_runtime4.jsxs)("div", { className: "pcw-grid-2", children: [
        /* @__PURE__ */ (0, import_jsx_runtime4.jsx)(Card, { title: "最近文章", subtitle: `${nextStep}`, actions: /* @__PURE__ */ (0, import_jsx_runtime4.jsx)(Button, { size: "sm", variant: "ghost", onClick: onRefresh, children: "刷新" }), children: articles.length === 0 ? /* @__PURE__ */ (0, import_jsx_runtime4.jsx)(EmptyState, { name: "dashboard-articles-empty", title: "暂无文章", description: "先在选题池导入选题，或在流水线中创建文章。" }) : /* @__PURE__ */ (0, import_jsx_runtime4.jsx)("ul", { className: "pcw-list", children: articles.slice(0, 8).map((article) => /* @__PURE__ */ (0, import_jsx_runtime4.jsxs)("li", { className: "pcw-list-item", children: [
          /* @__PURE__ */ (0, import_jsx_runtime4.jsxs)("div", { className: "pcw-row-between", children: [
            /* @__PURE__ */ (0, import_jsx_runtime4.jsx)(Button, { variant: "raw", className: "pcw-link-btn", onClick: () => onOpenArticle?.(article.id), children: article.title }),
            /* @__PURE__ */ (0, import_jsx_runtime4.jsxs)("div", { className: "pcw-row", children: [
              article.sourceUpdated && article.status !== "needs_revision" && /* @__PURE__ */ (0, import_jsx_runtime4.jsx)(Badge, { tone: "danger", dot: true, children: "源已更新" }),
              /* @__PURE__ */ (0, import_jsx_runtime4.jsx)(StatusBadge, { value: article.status, label: articleStatusLabel(article.status) })
            ] })
          ] }),
          /* @__PURE__ */ (0, import_jsx_runtime4.jsxs)("div", { className: "pcw-caption", children: [
            "更新于 ",
            article.updatedAt ? new Date(article.updatedAt).toLocaleString("zh-CN", { hour12: false }) : "—",
            article.staleChannels?.length ? ` · ${article.staleChannels.length} 个渠道过期` : ""
          ] })
        ] }, article.id)) }) }),
        /* @__PURE__ */ (0, import_jsx_runtime4.jsx)(Card, { title: "最近任务", subtitle: "发布、导出与同步活动", children: recentJobs.length === 0 ? /* @__PURE__ */ (0, import_jsx_runtime4.jsx)(EmptyState, { name: "dashboard-jobs-empty", title: "暂无任务", description: "发布执行或导出包生成后，任务状态会出现在这里。" }) : /* @__PURE__ */ (0, import_jsx_runtime4.jsx)("ul", { className: "pcw-list", children: recentJobs.map((job) => /* @__PURE__ */ (0, import_jsx_runtime4.jsxs)("li", { className: "pcw-list-item", children: [
          /* @__PURE__ */ (0, import_jsx_runtime4.jsxs)("div", { className: "pcw-row-between", children: [
            /* @__PURE__ */ (0, import_jsx_runtime4.jsxs)("div", { className: "pcw-row", children: [
              /* @__PURE__ */ (0, import_jsx_runtime4.jsx)("span", { children: jobTypeLabel(job.type) }),
              /* @__PURE__ */ (0, import_jsx_runtime4.jsx)(StatusBadge, { value: job.status, label: jobStatusLabel(job.status) })
            ] }),
            /* @__PURE__ */ (0, import_jsx_runtime4.jsx)(Button, { size: "sm", variant: "ghost", onClick: () => onOpenPublish?.(job.articleId, job.publicationId), disabled: !job.articleId, children: "查看发布" })
          ] }),
          /* @__PURE__ */ (0, import_jsx_runtime4.jsxs)("div", { className: "pcw-caption", children: [
            job.articleTitle || (job.articleId ? "已关联文章" : "未关联文章"),
            job.publicationId ? ` · 渠道 ${channelLabel(job.channelId)}` : "",
            job.error ? ` · ${job.error}` : ""
          ] })
        ] }, job.id)) }) })
      ] }),
      tasks.length > 0 && /* @__PURE__ */ (0, import_jsx_runtime4.jsx)(Card, { title: "任务概览", subtitle: "修订任务与内容任务按状态统计", children: /* @__PURE__ */ (0, import_jsx_runtime4.jsx)("div", { className: "pcw-row", children: Object.entries({ todo: "待办", doing: "进行中", blocked: "阻塞", review: "评审", done: "完成" }).map(([status, label]) => {
        const count = tasks.filter((task) => task.status === status).length;
        if (!count) return null;
        return /* @__PURE__ */ (0, import_jsx_runtime4.jsxs)(Badge, { tone: statusTone(status), children: [
          taskStatusLabel(status),
          " ",
          count
        ] }, status);
      }) }) })
    ] })
  ] });
}

// src/client/pages/Ideas.jsx
var React5 = __toESM(require("react"), 1);
var import_jsx_runtime5 = require("react/jsx-runtime");
function Ideas({ state, onRefresh }) {
  const ideas = state?.data?.ideas ?? [];
  const [expandedId, setExpandedId] = React5.useState(null);
  return /* @__PURE__ */ (0, import_jsx_runtime5.jsxs)("div", { "data-pcw-view": "ideas", className: "pcw-view", children: [
    /* @__PURE__ */ (0, import_jsx_runtime5.jsx)(
      PageHeader,
      {
        title: "选题池",
        summary: `共 ${ideas.length} 个选题`,
        actions: /* @__PURE__ */ (0, import_jsx_runtime5.jsx)(Button, { variant: "ghost", onClick: () => onRefresh?.(), children: "刷新" })
      }
    ),
    ideas.length === 0 ? /* @__PURE__ */ (0, import_jsx_runtime5.jsx)(Card, { children: /* @__PURE__ */ (0, import_jsx_runtime5.jsx)(
      EmptyState,
      {
        name: "ideas-empty",
        icon: "○",
        title: "还没有选题",
        description: "可以在 DSH 会话中让 AI 从 topic-pool.md 导入选题，或先在会话中创建选题，然后点击刷新状态。",
        action: /* @__PURE__ */ (0, import_jsx_runtime5.jsx)(Button, { variant: "primary", onClick: () => onRefresh?.(), children: "刷新状态" })
      }
    ) }) : /* @__PURE__ */ (0, import_jsx_runtime5.jsx)(Card, { children: /* @__PURE__ */ (0, import_jsx_runtime5.jsx)(import_jsx_runtime5.Fragment, { children: /* @__PURE__ */ (0, import_jsx_runtime5.jsxs)(Table, { children: [
      /* @__PURE__ */ (0, import_jsx_runtime5.jsx)("thead", { children: /* @__PURE__ */ (0, import_jsx_runtime5.jsxs)("tr", { children: [
        /* @__PURE__ */ (0, import_jsx_runtime5.jsx)("th", { scope: "col", children: "标题" }),
        /* @__PURE__ */ (0, import_jsx_runtime5.jsx)("th", { scope: "col", children: "栏目" }),
        /* @__PURE__ */ (0, import_jsx_runtime5.jsx)("th", { scope: "col", children: "状态" }),
        /* @__PURE__ */ (0, import_jsx_runtime5.jsx)("th", { scope: "col", children: "核心角度" }),
        /* @__PURE__ */ (0, import_jsx_runtime5.jsx)("th", { scope: "col", children: "素材 / 切入点" }),
        /* @__PURE__ */ (0, import_jsx_runtime5.jsx)("th", { scope: "col", children: "视觉设计" }),
        /* @__PURE__ */ (0, import_jsx_runtime5.jsx)("th", { scope: "col", children: "操作" })
      ] }) }),
      /* @__PURE__ */ (0, import_jsx_runtime5.jsx)("tbody", { children: ideas.map((idea) => {
        const expanded = expandedId === idea.id;
        return /* @__PURE__ */ (0, import_jsx_runtime5.jsxs)(React5.Fragment, { children: [
          /* @__PURE__ */ (0, import_jsx_runtime5.jsxs)("tr", { "data-pcw-idea": idea.id, children: [
            /* @__PURE__ */ (0, import_jsx_runtime5.jsx)("td", { className: "pcw-cell-truncate", title: idea.title, children: idea.title }),
            /* @__PURE__ */ (0, import_jsx_runtime5.jsx)("td", { children: idea.column || "—" }),
            /* @__PURE__ */ (0, import_jsx_runtime5.jsx)("td", { children: /* @__PURE__ */ (0, import_jsx_runtime5.jsx)(StatusBadge, { value: idea.status, label: ideaStatusLabel(idea.status) }) }),
            /* @__PURE__ */ (0, import_jsx_runtime5.jsx)("td", { className: "pcw-cell-truncate", title: idea.angle || "", children: idea.angle || "—" }),
            /* @__PURE__ */ (0, import_jsx_runtime5.jsx)("td", { className: "pcw-cell-truncate", title: idea.sourceRefs || "", children: idea.sourceRefs || "—" }),
            /* @__PURE__ */ (0, import_jsx_runtime5.jsx)("td", { className: "pcw-cell-truncate", title: idea.visualNote || "", children: idea.visualNote || "—" }),
            /* @__PURE__ */ (0, import_jsx_runtime5.jsx)("td", { className: "pcw-cell-actions", children: /* @__PURE__ */ (0, import_jsx_runtime5.jsx)(Button, { size: "sm", variant: "ghost", "aria-expanded": expanded, onClick: () => setExpandedId(expanded ? null : idea.id), children: expanded ? "收起" : "展开详情" }) })
          ] }),
          expanded && /* @__PURE__ */ (0, import_jsx_runtime5.jsx)("tr", { className: "pcw-idea-detail", children: /* @__PURE__ */ (0, import_jsx_runtime5.jsx)("td", { colSpan: 7, children: /* @__PURE__ */ (0, import_jsx_runtime5.jsxs)("dl", { className: "pcw-kv", children: [
            /* @__PURE__ */ (0, import_jsx_runtime5.jsx)("dt", { children: "标题" }),
            /* @__PURE__ */ (0, import_jsx_runtime5.jsx)("dd", { children: idea.title }),
            /* @__PURE__ */ (0, import_jsx_runtime5.jsx)("dt", { children: "栏目" }),
            /* @__PURE__ */ (0, import_jsx_runtime5.jsx)("dd", { children: idea.column || "—" }),
            /* @__PURE__ */ (0, import_jsx_runtime5.jsx)("dt", { children: "状态" }),
            /* @__PURE__ */ (0, import_jsx_runtime5.jsx)("dd", { children: ideaStatusLabel(idea.status) }),
            /* @__PURE__ */ (0, import_jsx_runtime5.jsx)("dt", { children: "核心角度" }),
            /* @__PURE__ */ (0, import_jsx_runtime5.jsx)("dd", { children: idea.angle || "—" }),
            /* @__PURE__ */ (0, import_jsx_runtime5.jsx)("dt", { children: "素材 / 切入点" }),
            /* @__PURE__ */ (0, import_jsx_runtime5.jsx)("dd", { children: idea.sourceRefs || "—" }),
            /* @__PURE__ */ (0, import_jsx_runtime5.jsx)("dt", { children: "视觉设计" }),
            /* @__PURE__ */ (0, import_jsx_runtime5.jsx)("dd", { children: idea.visualNote || "—" })
          ] }) }) })
        ] }, idea.id);
      }) })
    ] }) }) })
  ] });
}

// src/client/pages/Pipeline.jsx
var React6 = __toESM(require("react"), 1);
var import_jsx_runtime6 = require("react/jsx-runtime");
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
function ArticleCard({ article, onOpen }) {
  return /* @__PURE__ */ (0, import_jsx_runtime6.jsxs)(Button, { variant: "raw", "data-pcw-article-card": article.id, title: article.title, "aria-label": article.title, className: "pcw-pipeline-card", onClick: () => onOpen?.(article.id), children: [
    /* @__PURE__ */ (0, import_jsx_runtime6.jsx)("span", { className: "pcw-break", children: article.title }),
    /* @__PURE__ */ (0, import_jsx_runtime6.jsxs)("span", { className: "pcw-row", children: [
      article.sourceUpdated && /* @__PURE__ */ (0, import_jsx_runtime6.jsx)(Badge, { tone: "danger", dot: true, children: "源已更新" }),
      article.status === "needs_revision" && /* @__PURE__ */ (0, import_jsx_runtime6.jsx)(Badge, { tone: "danger", children: "需修订" }),
      Array.isArray(article.channelIds) && article.channelIds.filter((id) => id !== "site-vitepress").slice(0, 1).map((id) => /* @__PURE__ */ (0, import_jsx_runtime6.jsx)(Badge, { tone: "neutral", children: channelLabel(id) }, id))
    ] })
  ] });
}
function Pipeline({ state, onOpenArticle, onRefresh }) {
  const articles = state?.data?.articles ?? [];
  const narrow = useMediaQuery("(max-width: 720px)");
  const [mobileStatus, setMobileStatus] = React6.useState("idea");
  const mobileItems = articles.filter((article) => article.status === mobileStatus);
  return /* @__PURE__ */ (0, import_jsx_runtime6.jsxs)("div", { "data-pcw-view": "pipeline", className: "pcw-view", children: [
    /* @__PURE__ */ (0, import_jsx_runtime6.jsx)(
      PageHeader,
      {
        title: "文章流水线",
        summary: `共 ${articles.length} 篇文章，按状态查看进度与需修订项`,
        actions: /* @__PURE__ */ (0, import_jsx_runtime6.jsx)(Button, { variant: "ghost", onClick: () => onRefresh?.(), children: "刷新" })
      }
    ),
    articles.length === 0 ? /* @__PURE__ */ (0, import_jsx_runtime6.jsx)(Card, { children: /* @__PURE__ */ (0, import_jsx_runtime6.jsx)(
      EmptyState,
      {
        name: "pipeline-empty",
        icon: "○",
        title: "还没有文章",
        description: "先从选题池导入选题，或在 DSH 会话中让 AI 基于选题创建文章，再回到流水线查看。",
        action: /* @__PURE__ */ (0, import_jsx_runtime6.jsx)(Button, { variant: "primary", onClick: () => onRefresh?.(), children: "刷新状态" })
      }
    ) }) : /* @__PURE__ */ (0, import_jsx_runtime6.jsxs)(import_jsx_runtime6.Fragment, { children: [
      /* @__PURE__ */ (0, import_jsx_runtime6.jsx)("div", { className: "pcw-pipeline-mobile-filter", role: "group", "aria-label": "按状态筛选文章", children: COLUMNS.map(([status, label]) => {
        const count = articles.filter((article) => article.status === status).length;
        return /* @__PURE__ */ (0, import_jsx_runtime6.jsxs)(Button, { size: "sm", "aria-pressed": mobileStatus === status, onClick: () => setMobileStatus(status), children: [
          label,
          "（",
          count,
          "）"
        ] }, status);
      }) }),
      narrow && /* @__PURE__ */ (0, import_jsx_runtime6.jsx)("div", { className: "pcw-stack", "data-pcw-pipeline-mobile": "", children: mobileItems.length === 0 ? /* @__PURE__ */ (0, import_jsx_runtime6.jsx)(EmptyState, { name: "pipeline-column-empty", title: `「${articleStatusLabel(mobileStatus)}」列暂无文章`, description: "切换其他状态查看；文章状态变化后会出现在对应列。" }) : mobileItems.map((article) => /* @__PURE__ */ (0, import_jsx_runtime6.jsx)(ArticleCard, { article, onOpen: onOpenArticle }, article.id)) }),
      /* @__PURE__ */ (0, import_jsx_runtime6.jsx)("div", { className: "pcw-pipeline-columns", children: COLUMNS.map(([status, label]) => {
        const items = articles.filter((article) => article.status === status);
        return /* @__PURE__ */ (0, import_jsx_runtime6.jsxs)("div", { "data-pcw-pipeline-column": status, className: "pcw-pipeline-column", children: [
          /* @__PURE__ */ (0, import_jsx_runtime6.jsxs)("div", { className: "pcw-pipeline-col-head", children: [
            /* @__PURE__ */ (0, import_jsx_runtime6.jsx)("span", { children: label }),
            /* @__PURE__ */ (0, import_jsx_runtime6.jsx)(Badge, { tone: status === "needs_revision" ? "danger" : "neutral", children: items.length })
          ] }),
          items.length === 0 ? /* @__PURE__ */ (0, import_jsx_runtime6.jsx)("div", { className: "pcw-caption", children: "暂无文章" }) : items.map((article) => /* @__PURE__ */ (0, import_jsx_runtime6.jsx)(ArticleCard, { article, onOpen: onOpenArticle }, article.id))
        ] }, status);
      }) })
    ] })
  ] });
}

// src/client/pages/ArticleDetail.jsx
var React10 = __toESM(require("react"), 1);

// src/client/components/AiAssistEntry.jsx
var React7 = __toESM(require("react"), 1);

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
var import_jsx_runtime7 = require("react/jsx-runtime");
function AiAssistEntry({ article, tasks = [], versions = [], hostBridge = null }) {
  const [promptVisible, setPromptVisible] = React7.useState(false);
  const [status, setStatus] = React7.useState("");
  const prompt = React7.useMemo(() => buildAiAssistPrompt({ article, tasks, versions }), [article, tasks, versions]);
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
  return /* @__PURE__ */ (0, import_jsx_runtime7.jsxs)(Card, { title: "AI 辅助", subtitle: "准备提示词，不内嵌生成；AI 不能确认或发布。", "data-pcw-ai-assist": "", children: [
    /* @__PURE__ */ (0, import_jsx_runtime7.jsx)("p", { className: "pcw-muted", children: "准备含文章上下文、可用内容动作与“发布需人工确认”约束的提示词；宿主未提供可验证会话接口时自动降级为复制提示词/显示只读提示词。工作台不内嵌 AI 生成，不保存密钥，也不允许 AI 代为确认/发布。" }),
    /* @__PURE__ */ (0, import_jsx_runtime7.jsxs)("div", { className: "pcw-row", children: [
      /* @__PURE__ */ (0, import_jsx_runtime7.jsx)(Button, { variant: "primary", size: "sm", "data-pcw-ai-open": "", onClick: openSession, children: "打开 DSH 会话" }),
      /* @__PURE__ */ (0, import_jsx_runtime7.jsx)(Button, { size: "sm", "data-pcw-ai-copy": "", onClick: copyPrompt, children: "复制提示词" }),
      /* @__PURE__ */ (0, import_jsx_runtime7.jsx)(Button, { size: "sm", variant: "ghost", "data-pcw-ai-prompt-toggle": "", onClick: () => setPromptVisible((v) => !v), "aria-expanded": promptVisible, children: promptVisible ? "收起提示词" : "查看提示词" })
    ] }),
    status && /* @__PURE__ */ (0, import_jsx_runtime7.jsx)(InlineNotice, { tone: "info", "data-pcw-ai-status": "", role: "status", children: status }),
    promptVisible && /* @__PURE__ */ (0, import_jsx_runtime7.jsx)(Textarea, { className: "pcw-ai-prompt", "data-pcw-ai-prompt": "", readOnly: true, value: prompt, rows: 10, "aria-label": "AI 辅助提示词（只读）" })
  ] });
}

// src/client/components/ConfirmDialog.jsx
var React9 = __toESM(require("react"), 1);

// src/client/components/JobLog.jsx
var React8 = __toESM(require("react"), 1);
var import_jsx_runtime8 = require("react/jsx-runtime");
function JobLog({ api, jobId, initialJob = null }) {
  const [job, setJob] = React8.useState(initialJob);
  const [log, setLog] = React8.useState(null);
  const [error, setError] = React8.useState(null);
  const [loading, setLoading] = React8.useState(false);
  const load = React8.useCallback(async () => {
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
  React8.useEffect(() => {
    load();
  }, [load]);
  return /* @__PURE__ */ (0, import_jsx_runtime8.jsxs)("div", { "data-pcw-job-log": jobId ?? "", className: "pcw-card", children: [
    /* @__PURE__ */ (0, import_jsx_runtime8.jsxs)("div", { className: "pcw-row-between", children: [
      /* @__PURE__ */ (0, import_jsx_runtime8.jsxs)("div", { className: "pcw-row", children: [
        /* @__PURE__ */ (0, import_jsx_runtime8.jsx)("strong", { className: "pcw-card-title", children: "任务日志" }),
        job && /* @__PURE__ */ (0, import_jsx_runtime8.jsxs)("span", { className: "pcw-caption", children: [
          "状态：",
          jobStatusLabel(job.status),
          job.progress !== void 0 ? `（${job.progress}%）` : ""
        ] })
      ] }),
      /* @__PURE__ */ (0, import_jsx_runtime8.jsx)(Button, { size: "sm", onClick: load, disabled: loading, children: loading ? "加载中…" : "刷新日志" })
    ] }),
    job?.progress !== void 0 && /* @__PURE__ */ (0, import_jsx_runtime8.jsx)("progress", { className: "pcw-progress", max: "100", value: Number(job.progress) || 0, "aria-label": "任务进度" }),
    error && /* @__PURE__ */ (0, import_jsx_runtime8.jsx)(InlineNotice, { tone: "danger", role: "alert", "data-pcw-job-log-error": "", children: error.message || "日志加载失败" }),
    loading && !log && /* @__PURE__ */ (0, import_jsx_runtime8.jsx)(Skeleton, { lines: 3, label: "正在加载任务日志" }),
    /* @__PURE__ */ (0, import_jsx_runtime8.jsx)(LogViewer, { "data-pcw-job-log-text": "", text: log?.text, emptyText: "（暂无日志）" })
  ] });
}

// src/client/components/ConfirmDialog.jsx
var import_jsx_runtime9 = require("react/jsx-runtime");
function ActionDialog({ action = "action", title, message, confirmLabel = "确认", cancelLabel = "取消", danger = false, busy = false, onConfirm, onCancel }) {
  const dialogRef = React9.useRef(null);
  const previousFocus = React9.useRef(null);
  React9.useEffect(() => {
    if (typeof document === "undefined") return void 0;
    previousFocus.current = document.activeElement;
    const node = dialogRef.current;
    const first = node ? node.querySelector("button") : null;
    if (first && typeof first.focus === "function") first.focus();
    return () => {
      const prev = previousFocus.current;
      if (prev && typeof prev.focus === "function") prev.focus();
    };
  }, []);
  React9.useEffect(() => {
    if (typeof document === "undefined") return void 0;
    const onKeyDown = (event) => {
      const node = dialogRef.current;
      if (event.key === "Escape" && !busy) {
        event.preventDefault();
        if (typeof onCancel === "function") onCancel();
        return;
      }
      if (event.key !== "Tab" || !node) return;
      const items = [...node.querySelectorAll('button, [href], input, select, textarea, [tabindex]:not([tabindex="-1"])')].filter((item) => !item.disabled);
      if (items.length === 0) return;
      const firstItem = items[0];
      const lastItem = items[items.length - 1];
      if (event.shiftKey && document.activeElement === firstItem) {
        event.preventDefault();
        lastItem.focus();
      } else if (!event.shiftKey && document.activeElement === lastItem) {
        event.preventDefault();
        firstItem.focus();
      }
    };
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [busy, onCancel]);
  if (!title) return null;
  const titleId = "pcw-action-dialog-title";
  const descId = "pcw-action-dialog-desc";
  return /* @__PURE__ */ (0, import_jsx_runtime9.jsx)("div", { className: "pcw-dialog-backdrop", onMouseDown: (event) => {
    if (event.target === event.currentTarget && !busy && typeof onCancel === "function") onCancel();
  }, children: /* @__PURE__ */ (0, import_jsx_runtime9.jsxs)("div", { className: "pcw-dialog", role: "dialog", "aria-modal": "true", "aria-labelledby": titleId, "aria-describedby": message ? descId : void 0, "data-pcw-action-dialog": action, "data-pcw-action": action, ref: dialogRef, children: [
    /* @__PURE__ */ (0, import_jsx_runtime9.jsx)("h2", { className: "pcw-dialog-title", id: titleId, children: title }),
    message && /* @__PURE__ */ (0, import_jsx_runtime9.jsx)("div", { className: "pcw-muted", id: descId, children: message }),
    /* @__PURE__ */ (0, import_jsx_runtime9.jsxs)("div", { className: "pcw-dialog-actions", children: [
      /* @__PURE__ */ (0, import_jsx_runtime9.jsx)(Button, { variant: "ghost", "data-pcw-action-cancel": "", disabled: busy, onClick: onCancel, children: cancelLabel }),
      /* @__PURE__ */ (0, import_jsx_runtime9.jsx)(Button, { variant: danger ? "danger" : "primary", "data-pcw-action-confirm": "", loading: busy, onClick: onConfirm, children: confirmLabel })
    ] })
  ] }) });
}
function ConfirmDialog({ api, publicationId, gate = "A", open, onClose, onComplete, pollIntervalMs = 300 }) {
  const { notify } = usePcwUi();
  const [phase, setPhase] = React9.useState("idle");
  const [challenge, setChallenge] = React9.useState(null);
  const [job, setJob] = React9.useState(null);
  const [publication2, setPublication] = React9.useState(null);
  const [error, setError] = React9.useState(null);
  const dialogRef = React9.useRef(null);
  const previousFocus = React9.useRef(null);
  React9.useEffect(() => {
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
  React9.useEffect(() => {
    if (!open || typeof document === "undefined") return void 0;
    previousFocus.current = document.activeElement;
    const node = dialogRef.current;
    const focusable = node ? node.querySelector("[data-pcw-confirm-submit]") ?? node.querySelector("button") : null;
    if (focusable && typeof focusable.focus === "function") focusable.focus();
    const onKeyDown = (event) => {
      if (event.key === "Escape") {
        if (phase !== "polling" && phase !== "confirming" && typeof onClose === "function") onClose();
        return;
      }
      if (event.key !== "Tab" || !node) return;
      const items = [...node.querySelectorAll('button, [href], input, select, textarea, [tabindex]:not([tabindex="-1"])')].filter((item) => !item.disabled && item.getAttribute("aria-hidden") !== "true");
      if (items.length === 0) return;
      const first = items[0];
      const last = items[items.length - 1];
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    };
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("keydown", onKeyDown);
      const previous = previousFocus.current;
      if (previous && typeof previous.focus === "function") previous.focus();
    };
  }, [open, phase, onClose]);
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
    notify(`Gate ${gate} 确认完成`, "success");
    if (typeof onComplete === "function") onComplete({ job: polled.job ?? nextJob, publication: latestPublication });
  };
  if (!open) return null;
  const summary = challenge?.actionSummary || "";
  const target = challenge?.target ?? null;
  const impact = challenge?.impact ?? { gate, publicationId, action: summary || (gate === "B" ? "最终确认并执行发布" : "确认预检与站点同步"), note: "请核对确认摘要、目标与当前版本；确认后按 Gate 流程执行。" };
  const isGateB = gate === "B";
  const titleId = "pcw-confirm-title";
  const descId = "pcw-confirm-desc";
  const busy = phase === "confirming" || phase === "polling";
  return /* @__PURE__ */ (0, import_jsx_runtime9.jsx)("div", { className: "pcw-dialog-backdrop", onMouseDown: (event) => {
    if (event.target === event.currentTarget && !busy && typeof onClose === "function") onClose();
  }, children: /* @__PURE__ */ (0, import_jsx_runtime9.jsxs)(
    "div",
    {
      className: "pcw-dialog",
      role: "dialog",
      "aria-modal": "true",
      "aria-labelledby": titleId,
      "aria-describedby": descId,
      "data-pcw-confirm-dialog": gate,
      "data-pcw-confirm-kind": gate,
      "data-pcw-gate-dialog-status": phase,
      ref: dialogRef,
      children: [
        /* @__PURE__ */ (0, import_jsx_runtime9.jsx)("h2", { className: "pcw-dialog-title", id: titleId, children: isGateB ? "Gate B 最终确认" : "Gate A 确认" }),
        /* @__PURE__ */ (0, import_jsx_runtime9.jsx)("div", { className: "pcw-muted", id: descId, children: isGateB ? "发布前最后一次人工确认；确认后将执行发布任务。" : "确认预检结果与目标后进入站点发布确认流程。" }),
        phase === "challenging" && /* @__PURE__ */ (0, import_jsx_runtime9.jsx)(Spinner, { label: "正在获取确认摘要…" }),
        error && /* @__PURE__ */ (0, import_jsx_runtime9.jsx)(InlineNotice, { tone: "danger", role: "alert", "data-pcw-confirm-error": error.code || "", children: error.message || "确认流程失败" }),
        challenge && /* @__PURE__ */ (0, import_jsx_runtime9.jsxs)("div", { className: "pcw-stack", children: [
          /* @__PURE__ */ (0, import_jsx_runtime9.jsxs)("div", { className: "pcw-alert pcw-alert-info", "data-pcw-confirm-summary": "", children: [
            "动作摘要：",
            summary
          ] }),
          target && /* @__PURE__ */ (0, import_jsx_runtime9.jsxs)("details", { className: "pcw-details", children: [
            /* @__PURE__ */ (0, import_jsx_runtime9.jsx)("summary", { children: "查看目标" }),
            /* @__PURE__ */ (0, import_jsx_runtime9.jsx)("pre", { className: "pcw-code", "data-pcw-confirm-target": "", children: JSON.stringify(target, null, 2) })
          ] }),
          impact && /* @__PURE__ */ (0, import_jsx_runtime9.jsxs)("details", { className: "pcw-details", children: [
            /* @__PURE__ */ (0, import_jsx_runtime9.jsx)("summary", { children: "查看影响范围" }),
            /* @__PURE__ */ (0, import_jsx_runtime9.jsx)("pre", { className: "pcw-code", "data-pcw-confirm-impact": "", children: JSON.stringify(impact, null, 2) })
          ] }),
          /* @__PURE__ */ (0, import_jsx_runtime9.jsxs)("div", { className: "pcw-caption", children: [
            "摘要有效期至：",
            formatTime(challenge.expiresAt)
          ] }),
          isGateB && /* @__PURE__ */ (0, import_jsx_runtime9.jsx)(InlineNotice, { tone: "warn", "data-pcw-confirm-warning": "", children: "Gate B 为不可逆发布前的最终确认，确认后将入队执行；请核对变更摘要。" })
        ] }),
        /* @__PURE__ */ (0, import_jsx_runtime9.jsxs)("div", { className: "pcw-dialog-actions", children: [
          /* @__PURE__ */ (0, import_jsx_runtime9.jsx)(Button, { variant: "ghost", "data-pcw-confirm-close": "", onClick: onClose, disabled: busy, children: "关闭" }),
          /* @__PURE__ */ (0, import_jsx_runtime9.jsx)(
            Button,
            {
              variant: isGateB ? "primary" : "primary",
              "data-pcw-confirm-submit": "",
              disabled: !challenge || phase === "confirming" || phase === "polling" || phase === "done",
              "aria-busy": busy ? "true" : void 0,
              "data-pcw-busy": busy ? "true" : void 0,
              onClick: confirm,
              children: phase === "confirming" ? "确认中…" : phase === "polling" ? "任务执行中…" : isGateB ? "确认 Gate B" : "确认 Gate A"
            }
          )
        ] }),
        job?.id && /* @__PURE__ */ (0, import_jsx_runtime9.jsx)(JobLog, { api, jobId: job.id, initialJob: job }),
        phase === "done" && publication2 && /* @__PURE__ */ (0, import_jsx_runtime9.jsxs)(InlineNotice, { tone: "success", role: "status", "data-pcw-confirm-done": "", "data-pcw-success": "", children: [
          "确认完成：发布记录状态 ",
          publicationStatusLabel(publication2.status),
          publication2.targetUrl ? ` · ${publication2.targetUrl}` : ""
        ] })
      ]
    }
  ) });
}

// src/client/pages/ArticleDetail.jsx
var import_jsx_runtime10 = require("react/jsx-runtime");
var LINK_KINDS = [
  { id: "external", label: "外部链接" },
  { id: "requirement", label: "需求" },
  { id: "engineering", label: "工程" }
];
var TASK_NEXT = { todo: "doing", doing: "review", review: "done", blocked: "doing", done: "todo" };
var TASK_STATUSES = ["todo", "doing", "blocked", "review", "done"];
function ArticleDetail({ api, state, articleId, onBack, onOpenPublish }) {
  const { notify } = usePcwUi();
  const [detail, setDetail] = React10.useState(null);
  const [loadingDetail, setLoadingDetail] = React10.useState(Boolean(api && articleId));
  const [error, setError] = React10.useState(null);
  const [linkForm, setLinkForm] = React10.useState({ kind: "external", label: "", url: "" });
  const [linkFeedback, setLinkFeedback] = React10.useState("");
  const [taskFeedback, setTaskFeedback] = React10.useState("");
  const [pendingDeleteLinkId, setPendingDeleteLinkId] = React10.useState(null);
  const busyRef = React10.useRef(false);
  const [busy, setBusy] = React10.useState(false);
  const articleFromState = (state?.data?.articles ?? []).find((article2) => article2.id === articleId) ?? null;
  const reload = React10.useCallback(async () => {
    if (!api || !articleId) return;
    const response = await api.getArticle(articleId);
    if (response.ok) {
      setError(null);
      setDetail(response.data);
    } else setError(response);
  }, [api, articleId]);
  React10.useEffect(() => {
    if (!api || !articleId) {
      setDetail(articleFromState);
      setLoadingDetail(false);
      return void 0;
    }
    let alive = true;
    setLoadingDetail(true);
    api.getArticle(articleId).then((response) => {
      if (!alive) return;
      setLoadingDetail(false);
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
    return /* @__PURE__ */ (0, import_jsx_runtime10.jsx)("div", { "data-pcw-view": "article", className: "pcw-view", children: /* @__PURE__ */ (0, import_jsx_runtime10.jsx)(Card, { title: "文章详情", children: /* @__PURE__ */ (0, import_jsx_runtime10.jsx)(
      EmptyState,
      {
        name: "article-unselected",
        icon: "○",
        title: "还没有选择文章",
        description: "从流水线或总览选择一篇文章，查看版本、发布记录、修订任务、外部链接与评论。",
        action: /* @__PURE__ */ (0, import_jsx_runtime10.jsx)(Button, { variant: "primary", onClick: () => onBack?.(), children: "去流水线" })
      }
    ) }) });
  }
  if (loadingDetail && !detail) {
    return /* @__PURE__ */ (0, import_jsx_runtime10.jsx)("div", { "data-pcw-view": "article", className: "pcw-view", children: /* @__PURE__ */ (0, import_jsx_runtime10.jsx)(Card, { title: "文章详情", children: /* @__PURE__ */ (0, import_jsx_runtime10.jsx)(Skeleton, { lines: 6, label: "正在加载文章详情" }) }) });
  }
  const article = detail ?? articleFromState;
  if (!article) {
    return /* @__PURE__ */ (0, import_jsx_runtime10.jsx)("div", { "data-pcw-view": "article", className: "pcw-view", children: /* @__PURE__ */ (0, import_jsx_runtime10.jsx)(Card, { title: "文章详情", children: /* @__PURE__ */ (0, import_jsx_runtime10.jsx)(InlineNotice, { tone: "info", children: "文章详情加载中…" }) }) });
  }
  const tasks = article.tasks ?? [];
  const reviseTasks = tasks.filter((task) => task.type === "revise");
  const affectedChannels = [...new Set(reviseTasks.flatMap((task) => task.channelIds ?? []).filter(Boolean))];
  const addLink = async () => {
    if (!api || busy) return;
    if (busyRef.current) return;
    busyRef.current = true;
    setBusy(true);
    setLinkFeedback("");
    setError(null);
    const response = await api.addArticleLink(article.id, { kind: linkForm.kind, label: linkForm.label, url: linkForm.url });
    if (response.ok) {
      setLinkForm({ kind: linkForm.kind, label: "", url: "" });
      setLinkFeedback("外部链接已添加");
      notify("外部链接已添加", "success");
      await reload();
    } else {
      setError(response);
      setLinkFeedback(response.message || "添加失败");
    }
    busyRef.current = false;
    setBusy(false);
  };
  const removeLink = async (linkId) => {
    if (!api || busy) return;
    if (busyRef.current) return;
    busyRef.current = true;
    setBusy(true);
    setError(null);
    const response = await api.deleteLink(linkId);
    if (response.ok) {
      setPendingDeleteLinkId(null);
      setLinkFeedback("外部链接已删除");
      notify("外部链接已删除", "success");
      await reload();
    } else setError(response);
    busyRef.current = false;
    setBusy(false);
  };
  const updateTaskStatus = async (task, status) => {
    if (!api || busy) return;
    if (busyRef.current) return;
    busyRef.current = true;
    setBusy(true);
    setTaskFeedback("");
    setError(null);
    const response = await api.updateTask(task.id, { status, ifRevision: task.revision });
    if (response.ok) {
      setTaskFeedback(`任务已更新为 ${taskStatusLabel(status)}`);
      notify(`任务已更新为 ${taskStatusLabel(status)}`, "success");
      await reload();
    } else setError(response);
    busyRef.current = false;
    setBusy(false);
  };
  const needsRevision = article.status === "needs_revision" || article.sourceUpdated || reviseTasks.length > 0;
  return /* @__PURE__ */ (0, import_jsx_runtime10.jsxs)("div", { "data-pcw-view": "article", "data-pcw-article-detail": article.id, className: "pcw-view", "data-pcw-busy": busy ? "true" : void 0, "aria-busy": busy ? "true" : void 0, children: [
    /* @__PURE__ */ (0, import_jsx_runtime10.jsxs)("div", { className: "pcw-page-head", children: [
      /* @__PURE__ */ (0, import_jsx_runtime10.jsxs)("div", { className: "pcw-page-heading", children: [
        /* @__PURE__ */ (0, import_jsx_runtime10.jsx)("div", { className: "pcw-row", children: /* @__PURE__ */ (0, import_jsx_runtime10.jsx)(Button, { variant: "ghost", size: "sm", onClick: onBack, children: "返回流水线" }) }),
        /* @__PURE__ */ (0, import_jsx_runtime10.jsx)("h2", { className: "pcw-page-title", children: article.title }),
        /* @__PURE__ */ (0, import_jsx_runtime10.jsxs)("div", { className: "pcw-row", children: [
          /* @__PURE__ */ (0, import_jsx_runtime10.jsx)(StatusBadge, { value: article.status, label: articleStatusLabel(article.status), "data-pcw-article-status": "" }),
          (article.sourceUpdated || article.status === "needs_revision") && /* @__PURE__ */ (0, import_jsx_runtime10.jsx)(Badge, { tone: "danger", dot: true, "data-pcw-revision-hint": "", children: "源已更新 / 需修订" }),
          /* @__PURE__ */ (0, import_jsx_runtime10.jsxs)("span", { className: "pcw-caption", children: [
            "slug：",
            article.slug || "—"
          ] })
        ] })
      ] }),
      /* @__PURE__ */ (0, import_jsx_runtime10.jsx)("div", { className: "pcw-page-actions", children: /* @__PURE__ */ (0, import_jsx_runtime10.jsx)(Button, { variant: "primary", onClick: () => onOpenPublish?.(article.id), children: "打开发布执行" }) })
    ] }),
    pendingDeleteLinkId && (() => {
      const link = (article.externalLinks ?? []).find((item) => item.id === pendingDeleteLinkId);
      if (!link) return null;
      return /* @__PURE__ */ (0, import_jsx_runtime10.jsx)(
        ActionDialog,
        {
          action: "delete-link",
          title: "删除外部链接",
          message: `确认删除「${link.label || link.url}」？删除后列表会更新，取消不会发送请求。`,
          confirmLabel: "确认删除链接",
          danger: true,
          busy,
          onCancel: () => setPendingDeleteLinkId(null),
          onConfirm: () => removeLink(link.id)
        }
      );
    })(),
    /* @__PURE__ */ (0, import_jsx_runtime10.jsx)(ErrorBanner, { error, onRetry: reload }),
    /* @__PURE__ */ (0, import_jsx_runtime10.jsx)(Card, { children: /* @__PURE__ */ (0, import_jsx_runtime10.jsx)(DescriptionList, { items: [
      { label: "slug", value: article.slug || "—" },
      { label: "语雀 doc id", value: article.yuqueDocId || "—", mono: true },
      { label: "canonical URL", value: article.canonicalUrl ? /* @__PURE__ */ (0, import_jsx_runtime10.jsx)("a", { href: article.canonicalUrl, target: "_blank", rel: "noreferrer", children: article.canonicalUrl }) : "—" },
      { label: "更新时间", value: formatTime(article.updatedAt) }
    ] }) }),
    needsRevision && /* @__PURE__ */ (0, import_jsx_runtime10.jsxs)(Card, { className: "pcw-revision-panel", "data-pcw-revision-panel": "", "data-channel-ids": affectedChannels.join(","), title: "修订提示", subtitle: "源更新或旧发布已过期，需要处理受影响渠道", children: [
      /* @__PURE__ */ (0, import_jsx_runtime10.jsxs)("div", { children: [
        "文章需修订：受影响渠道 ",
        affectedChannels.length > 0 ? affectedChannels.map((id) => channelLabel(id)).join("、") : "（无指定渠道）"
      ] }),
      reviseTasks.map((task) => /* @__PURE__ */ (0, import_jsx_runtime10.jsxs)("div", { className: "pcw-muted", title: `${task.fromVersionId || ""} → ${task.relatedVersionId || ""}`, children: [
        "旧版本 → 新版本 · 渠道 ",
        (task.channelIds ?? []).map((id) => channelLabel(id)).join("、") || "—"
      ] }, task.id)),
      /* @__PURE__ */ (0, import_jsx_runtime10.jsx)("div", { children: /* @__PURE__ */ (0, import_jsx_runtime10.jsx)(Button, { variant: "primary", size: "sm", onClick: () => onOpenPublish?.(article.id), children: "前往发布执行" }) })
    ] }),
    /* @__PURE__ */ (0, import_jsx_runtime10.jsxs)("div", { className: "pcw-detail-grid", children: [
      /* @__PURE__ */ (0, import_jsx_runtime10.jsxs)("div", { className: "pcw-stack", children: [
        /* @__PURE__ */ (0, import_jsx_runtime10.jsx)(Card, { title: `版本（${(article.versions ?? []).length}）`, subtitle: "按时间倒序，当前版本含 hash 标记", children: (article.versions ?? []).length === 0 ? /* @__PURE__ */ (0, import_jsx_runtime10.jsx)(EmptyState, { name: "article-versions-empty", title: "暂无版本", description: "刷新语雀源后会生成新版本。", icon: "○" }) : /* @__PURE__ */ (0, import_jsx_runtime10.jsx)("ul", { className: "pcw-list", children: (article.versions ?? []).map((version) => /* @__PURE__ */ (0, import_jsx_runtime10.jsxs)("li", { className: "pcw-list-item", children: [
          /* @__PURE__ */ (0, import_jsx_runtime10.jsxs)("div", { className: "pcw-row-between", children: [
            /* @__PURE__ */ (0, import_jsx_runtime10.jsxs)("div", { className: "pcw-row", children: [
              /* @__PURE__ */ (0, import_jsx_runtime10.jsxs)(Badge, { tone: "info", children: [
                "v",
                version.versionNo
              ] }),
              /* @__PURE__ */ (0, import_jsx_runtime10.jsx)("span", { className: "pcw-mono", title: version.contentHash || "", children: shortHash(version.contentHash) }),
              version.id === article.currentVersionId && /* @__PURE__ */ (0, import_jsx_runtime10.jsx)(Badge, { tone: "success", dot: true, children: "当前版本" })
            ] }),
            /* @__PURE__ */ (0, import_jsx_runtime10.jsx)("span", { className: "pcw-caption", children: formatTime(version.createdAt) })
          ] }),
          /* @__PURE__ */ (0, import_jsx_runtime10.jsxs)("div", { className: "pcw-muted", children: [
            sourceLabel(version.source),
            " · ",
            version.summary || "（无摘要）"
          ] })
        ] }, version.id)) }) }),
        /* @__PURE__ */ (0, import_jsx_runtime10.jsx)(Card, { title: `发布记录（${(article.publications ?? []).length}）`, subtitle: "单篇文章 × 单渠道的确认门与发布结果", children: (article.publications ?? []).length === 0 ? /* @__PURE__ */ (0, import_jsx_runtime10.jsx)(EmptyState, { name: "article-publications-empty", title: "暂无发布记录", description: "打开发布执行运行预检，站点渠道需完成预览后发起发布请求。", icon: "○" }) : /* @__PURE__ */ (0, import_jsx_runtime10.jsx)("ul", { className: "pcw-list", children: (article.publications ?? []).map((publication2) => /* @__PURE__ */ (0, import_jsx_runtime10.jsxs)("li", { className: "pcw-list-item", children: [
          /* @__PURE__ */ (0, import_jsx_runtime10.jsxs)("div", { className: "pcw-row-between", children: [
            /* @__PURE__ */ (0, import_jsx_runtime10.jsxs)("div", { className: "pcw-row", children: [
              /* @__PURE__ */ (0, import_jsx_runtime10.jsx)("strong", { children: channelLabel(publication2.channelId) }),
              /* @__PURE__ */ (0, import_jsx_runtime10.jsx)("span", { className: "pcw-caption", title: publication2.channelId, children: "发布记录" }),
              /* @__PURE__ */ (0, import_jsx_runtime10.jsx)(StatusBadge, { value: publication2.status, label: publicationStatusLabel(publication2.status) })
            ] }),
            /* @__PURE__ */ (0, import_jsx_runtime10.jsx)("span", { className: "pcw-caption", children: publication2.targetUrl ? /* @__PURE__ */ (0, import_jsx_runtime10.jsx)("a", { href: publication2.targetUrl, target: "_blank", rel: "noreferrer", children: publication2.targetUrl }) : "目标待定" })
          ] }),
          /* @__PURE__ */ (0, import_jsx_runtime10.jsxs)("div", { className: "pcw-muted", children: [
            "Gate A：",
            publication2.gateAConfirmedAt ? "已确认" : "未确认",
            " / Gate B：",
            publication2.gateBConfirmedAt ? "已确认" : "未确认",
            publication2.deploySha ? ` · 部署 sha ${shortHash(publication2.deploySha)}` : "",
            publication2.error ? ` · 错误：${publication2.error}` : "",
            publication2.outcomeUnknown ? " · 结果不明，请核对目标实际状态后再重试" : ""
          ] })
        ] }, publication2.id)) }) }),
        /* @__PURE__ */ (0, import_jsx_runtime10.jsxs)(Card, { title: `修订任务与内容任务（${tasks.length}）`, subtitle: "看板分组展示；流转成功会提示并刷新", "data-pcw-task-board": "", children: [
          taskFeedback && /* @__PURE__ */ (0, import_jsx_runtime10.jsx)(InlineNotice, { tone: "success", role: "status", "data-pcw-success": "", children: taskFeedback }),
          tasks.length === 0 ? /* @__PURE__ */ (0, import_jsx_runtime10.jsx)(EmptyState, { name: "article-tasks-empty", title: "暂无任务", description: "文章进入审校或修订流程后，任务会出现在这里。", icon: "○" }) : /* @__PURE__ */ (0, import_jsx_runtime10.jsx)("div", { className: "pcw-stack", children: TASK_STATUSES.map((status) => {
            const items = tasks.filter((task) => task.status === status);
            if (items.length === 0) return null;
            return /* @__PURE__ */ (0, import_jsx_runtime10.jsxs)("div", { children: [
              /* @__PURE__ */ (0, import_jsx_runtime10.jsxs)("div", { className: "pcw-row pcw-mb-4", children: [
                /* @__PURE__ */ (0, import_jsx_runtime10.jsx)(Badge, { tone: statusTone(status), children: taskStatusLabel(status) }),
                /* @__PURE__ */ (0, import_jsx_runtime10.jsxs)("span", { className: "pcw-caption", children: [
                  items.length,
                  " 个"
                ] })
              ] }),
              /* @__PURE__ */ (0, import_jsx_runtime10.jsx)("div", { className: "pcw-stack", children: items.map((task) => /* @__PURE__ */ (0, import_jsx_runtime10.jsxs)("div", { "data-pcw-task": task.id, "data-channel-ids": (task.channelIds ?? []).join(","), className: "pcw-task-card", children: [
                /* @__PURE__ */ (0, import_jsx_runtime10.jsxs)("div", { className: "pcw-row-between", children: [
                  /* @__PURE__ */ (0, import_jsx_runtime10.jsxs)("div", { className: "pcw-row", children: [
                    /* @__PURE__ */ (0, import_jsx_runtime10.jsx)("strong", { children: task.title }),
                    /* @__PURE__ */ (0, import_jsx_runtime10.jsx)(Badge, { tone: task.type === "revise" ? "warn" : "info", children: task.type === "revise" ? "修订" : "内容" }),
                    /* @__PURE__ */ (0, import_jsx_runtime10.jsx)(StatusBadge, { value: task.status, label: taskStatusLabel(task.status) })
                  ] }),
                  /* @__PURE__ */ (0, import_jsx_runtime10.jsxs)("span", { className: "pcw-caption", children: [
                    "负责人 ",
                    task.owner || "未分配"
                  ] })
                ] }),
                /* @__PURE__ */ (0, import_jsx_runtime10.jsxs)("div", { className: "pcw-muted", children: [
                  task.blockedReason ? `阻塞：${task.blockedReason} · ` : "",
                  Array.isArray(task.channelIds) && task.channelIds.length > 0 ? `渠道 ${task.channelIds.map((id) => channelLabel(id)).join("、")}` : "渠道 —",
                  task.fromVersionId || task.relatedVersionId ? /* @__PURE__ */ (0, import_jsx_runtime10.jsx)("span", { title: `${task.fromVersionId || ""} → ${task.relatedVersionId || ""}`, children: " · 旧版本 → 新版本" }) : null
                ] }),
                /* @__PURE__ */ (0, import_jsx_runtime10.jsxs)("div", { className: "pcw-row", children: [
                  /* @__PURE__ */ (0, import_jsx_runtime10.jsx)(Field, { label: `任务状态 ${task.title}`, htmlFor: `pcw-task-status-${task.id}`, children: /* @__PURE__ */ (0, import_jsx_runtime10.jsx)(
                    Select,
                    {
                      id: `pcw-task-status-${task.id}`,
                      value: task.status,
                      onChange: (event) => updateTaskStatus(task, event.target.value),
                      disabled: busy,
                      "data-pcw-task-status": "",
                      children: TASK_STATUSES.map((item) => /* @__PURE__ */ (0, import_jsx_runtime10.jsx)("option", { value: item, children: taskStatusLabel(item) }, item))
                    }
                  ) }),
                  /* @__PURE__ */ (0, import_jsx_runtime10.jsx)(
                    Button,
                    {
                      size: "sm",
                      variant: "primary",
                      disabled: busy,
                      "data-pcw-task-update": "",
                      onClick: () => updateTaskStatus(task, TASK_NEXT[task.status] ?? "doing"),
                      children: "流转任务状态"
                    }
                  )
                ] })
              ] }, task.id)) })
            ] }, status);
          }) })
        ] })
      ] }),
      /* @__PURE__ */ (0, import_jsx_runtime10.jsxs)("div", { className: "pcw-stack", children: [
        /* @__PURE__ */ (0, import_jsx_runtime10.jsxs)(Card, { title: `外部链接（${(article.externalLinks ?? []).length}）`, subtitle: "关联参考、需求与工程资料", "data-pcw-links-panel": "", children: [
          linkFeedback && /* @__PURE__ */ (0, import_jsx_runtime10.jsx)(InlineNotice, { tone: "success", role: "status", "data-pcw-success": "", children: linkFeedback }),
          (article.externalLinks ?? []).length === 0 ? /* @__PURE__ */ (0, import_jsx_runtime10.jsx)(EmptyState, { name: "article-links-empty", title: "暂无外部链接", description: "可在下方添加参考或需求地址。", icon: "○" }) : /* @__PURE__ */ (0, import_jsx_runtime10.jsx)("ul", { className: "pcw-list", children: (article.externalLinks ?? []).map((link) => /* @__PURE__ */ (0, import_jsx_runtime10.jsx)("li", { className: "pcw-list-item", children: /* @__PURE__ */ (0, import_jsx_runtime10.jsxs)("div", { className: "pcw-link-row", children: [
            /* @__PURE__ */ (0, import_jsx_runtime10.jsxs)("div", { className: "pcw-stack", children: [
              /* @__PURE__ */ (0, import_jsx_runtime10.jsxs)("div", { className: "pcw-row", children: [
                /* @__PURE__ */ (0, import_jsx_runtime10.jsx)(Badge, { tone: "neutral", children: linkKindLabel(link.kind) }),
                /* @__PURE__ */ (0, import_jsx_runtime10.jsx)("strong", { children: link.label || linkKindLabel(link.kind) })
              ] }),
              /* @__PURE__ */ (0, import_jsx_runtime10.jsx)("span", { className: "pcw-break", children: /* @__PURE__ */ (0, import_jsx_runtime10.jsx)("a", { href: link.url, target: "_blank", rel: "noreferrer", children: link.url }) })
            ] }),
            /* @__PURE__ */ (0, import_jsx_runtime10.jsx)(Button, { size: "sm", variant: "ghost", disabled: busy, "data-pcw-link-delete": "", onClick: () => setPendingDeleteLinkId(link.id), children: "删除链接" })
          ] }) }, link.id)) }),
          /* @__PURE__ */ (0, import_jsx_runtime10.jsxs)("div", { className: "pcw-form-grid", children: [
            /* @__PURE__ */ (0, import_jsx_runtime10.jsx)(Field, { label: "链接类型", htmlFor: "pcw-link-kind", children: /* @__PURE__ */ (0, import_jsx_runtime10.jsx)(Select, { id: "pcw-link-kind", "aria-label": "链接类型", value: linkForm.kind, onChange: (event) => setLinkForm({ ...linkForm, kind: event.target.value }), children: LINK_KINDS.map((kind) => /* @__PURE__ */ (0, import_jsx_runtime10.jsx)("option", { value: kind.id, children: kind.label }, kind.id)) }) }),
            /* @__PURE__ */ (0, import_jsx_runtime10.jsx)(Field, { label: "链接名称", htmlFor: "pcw-link-label", children: /* @__PURE__ */ (0, import_jsx_runtime10.jsx)(TextInput, { id: "pcw-link-label", "aria-label": "链接名称", placeholder: "例如：参考文章", value: linkForm.label, onChange: (event) => setLinkForm({ ...linkForm, label: event.target.value }) }) }),
            /* @__PURE__ */ (0, import_jsx_runtime10.jsx)(Field, { label: "链接地址", htmlFor: "pcw-link-url", children: /* @__PURE__ */ (0, import_jsx_runtime10.jsx)(TextInput, { id: "pcw-link-url", "aria-label": "链接地址", type: "url", placeholder: "https://...", value: linkForm.url, onChange: (event) => setLinkForm({ ...linkForm, url: event.target.value }) }) })
          ] }),
          /* @__PURE__ */ (0, import_jsx_runtime10.jsx)("div", { children: /* @__PURE__ */ (0, import_jsx_runtime10.jsx)(Button, { size: "sm", disabled: busy || !linkForm.url.trim(), onClick: addLink, children: "添加外部链接" }) })
        ] }),
        /* @__PURE__ */ (0, import_jsx_runtime10.jsx)(Card, { title: `评论（${(article.comments ?? []).length}）`, subtitle: "来自任务与文章协作的只读记录", children: (article.comments ?? []).length === 0 ? /* @__PURE__ */ (0, import_jsx_runtime10.jsx)(EmptyState, { name: "article-comments-empty", title: "暂无评论", description: "协作任务与文章评论会显示在这里。", icon: "○" }) : /* @__PURE__ */ (0, import_jsx_runtime10.jsx)("ul", { className: "pcw-list", children: (article.comments ?? []).map((comment) => /* @__PURE__ */ (0, import_jsx_runtime10.jsxs)("li", { className: "pcw-list-item", children: [
          /* @__PURE__ */ (0, import_jsx_runtime10.jsxs)("span", { className: "pcw-caption", children: [
            authorLabel(comment.authorId),
            " · ",
            formatTime(comment.createdAt)
          ] }),
          /* @__PURE__ */ (0, import_jsx_runtime10.jsx)("span", { className: "pcw-break", children: comment.body })
        ] }, comment.id)) }) }),
        /* @__PURE__ */ (0, import_jsx_runtime10.jsx)(AiAssistEntry, { article, tasks, versions: article.versions ?? [] })
      ] })
    ] })
  ] });
}

// src/client/pages/PublishRun.jsx
var React13 = __toESM(require("react"), 1);

// src/client/components/PreflightList.jsx
var React11 = __toESM(require("react"), 1);
var import_jsx_runtime11 = require("react/jsx-runtime");
function CheckRow({ check, index }) {
  const tone = check.severity === "block" ? "danger" : check.severity === "warn" ? "warn" : "info";
  return /* @__PURE__ */ (0, import_jsx_runtime11.jsxs)("li", { className: `pcw-check pcw-check-${tone}`, "data-pcw-check-id": check.id, "data-pcw-check-severity": check.severity, children: [
    /* @__PURE__ */ (0, import_jsx_runtime11.jsx)(Badge, { tone, children: severityLabel(check.severity) }),
    /* @__PURE__ */ (0, import_jsx_runtime11.jsx)("span", { className: "pcw-break", title: check.id, children: check.message })
  ] });
}
function PreflightList({ results = [], compact = false }) {
  if (!Array.isArray(results) || results.length === 0) {
    return /* @__PURE__ */ (0, import_jsx_runtime11.jsx)("div", { "data-pcw-preflight-empty": "", children: /* @__PURE__ */ (0, import_jsx_runtime11.jsx)(EmptyState, { name: "publish-preflight-empty", title: "尚未运行预检", description: "选择文章与渠道后点击运行预检；阻断项会优先显示。", icon: "✓" }) });
  }
  return /* @__PURE__ */ (0, import_jsx_runtime11.jsx)("div", { "data-pcw-preflight-list": "", className: "pcw-stack", children: results.map((result) => {
    const checks = result.checks ?? [];
    const blocks = checks.filter((check) => check.severity === "block");
    const warns = checks.filter((check) => check.severity === "warn");
    const infos = checks.filter((check) => check.severity !== "block" && check.severity !== "warn");
    return /* @__PURE__ */ (0, import_jsx_runtime11.jsxs)(
      Card,
      {
        title: `${channelLabel(result.channelId)} · 预检结果`,
        "data-pcw-preflight-channel": result.channelId,
        children: [
          /* @__PURE__ */ (0, import_jsx_runtime11.jsxs)("div", { className: "pcw-row", children: [
            Object.entries(result.gateStatus ?? {}).map(([gate, pass]) => /* @__PURE__ */ (0, import_jsx_runtime11.jsxs)(Badge, { tone: pass ? "success" : "danger", "data-pcw-gate": gate, children: [
              GATE_LABEL[gate] ?? gate,
              "：",
              pass ? "通过" : "阻断"
            ] }, gate)),
            blocks.length > 0 && /* @__PURE__ */ (0, import_jsx_runtime11.jsxs)(Badge, { tone: "danger", dot: true, children: [
              "阻断 ",
              blocks.length
            ] }),
            warns.length > 0 && /* @__PURE__ */ (0, import_jsx_runtime11.jsxs)(Badge, { tone: "warn", children: [
              "提醒 ",
              warns.length
            ] })
          ] }),
          !compact && /* @__PURE__ */ (0, import_jsx_runtime11.jsxs)(import_jsx_runtime11.Fragment, { children: [
            blocks.length > 0 && /* @__PURE__ */ (0, import_jsx_runtime11.jsxs)("div", { children: [
              /* @__PURE__ */ (0, import_jsx_runtime11.jsx)("div", { className: "pcw-caption pcw-mb-4", children: "阻断项（需先处理）" }),
              /* @__PURE__ */ (0, import_jsx_runtime11.jsx)("ul", { className: "pcw-list", children: blocks.map((check, index) => /* @__PURE__ */ (0, import_jsx_runtime11.jsx)(CheckRow, { check, index }, `${check.id}-${index}`)) })
            ] }),
            warns.length > 0 && /* @__PURE__ */ (0, import_jsx_runtime11.jsxs)("div", { children: [
              /* @__PURE__ */ (0, import_jsx_runtime11.jsx)("div", { className: "pcw-caption pcw-mb-4", children: "提醒" }),
              /* @__PURE__ */ (0, import_jsx_runtime11.jsx)("ul", { className: "pcw-list", children: warns.map((check, index) => /* @__PURE__ */ (0, import_jsx_runtime11.jsx)(CheckRow, { check, index }, `${check.id}-${index}`)) })
            ] }),
            infos.length > 0 && /* @__PURE__ */ (0, import_jsx_runtime11.jsxs)("div", { children: [
              /* @__PURE__ */ (0, import_jsx_runtime11.jsx)("div", { className: "pcw-caption pcw-mb-4", children: "信息" }),
              /* @__PURE__ */ (0, import_jsx_runtime11.jsx)("ul", { className: "pcw-list", children: infos.map((check, index) => /* @__PURE__ */ (0, import_jsx_runtime11.jsx)(CheckRow, { check, index }, `${check.id}-${index}`)) })
            ] }),
            checks.length === 0 && /* @__PURE__ */ (0, import_jsx_runtime11.jsx)("div", { className: "pcw-muted", children: "本次预检没有额外检查项。" })
          ] })
        ]
      },
      result.channelId
    );
  }) });
}

// src/client/components/WechatCopyPage.jsx
var React12 = __toESM(require("react"), 1);
var import_jsx_runtime12 = require("react/jsx-runtime");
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
      ta.className = "pcw-copy-hidden-textarea";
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
  const { notify } = usePcwUi();
  const [useShort, setUseShort] = React12.useState(false);
  const [notice, setNotice] = React12.useState("");
  const page = data || null;
  if (!page) {
    return /* @__PURE__ */ (0, import_jsx_runtime12.jsxs)("div", { "data-pcw-wechat-copy": "", className: "pcw-empty", "data-pcw-empty": "wechat-copy-unselected", role: "status", children: [
      /* @__PURE__ */ (0, import_jsx_runtime12.jsx)("span", { className: "pcw-empty-icon", "aria-hidden": "true", children: "文" }),
      /* @__PURE__ */ (0, import_jsx_runtime12.jsx)("strong", { className: "pcw-empty-title", children: "公众号复制页" }),
      /* @__PURE__ */ (0, import_jsx_runtime12.jsx)("span", { className: "pcw-empty-desc", children: "在“发布执行”选择微信公众号并生成导出包后，可在此预览与复制富文本 / Markdown。" })
    ] });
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
    const message = ok ? "已复制富文本内容" : "已尝试复制并回退纯文本；若剪贴板被浏览器限制，请在预览中手动复制";
    setNotice(message);
    notify(message, "success");
  };
  const onCopyMarkdown = async () => {
    let ok = false;
    try {
      ok = await fallbackCopy(page.markdown);
    } catch {
      ok = false;
    }
    const message = ok ? "已复制 Markdown 内容" : "剪贴板不可用，已保留 Markdown 预览（请手动复制）";
    setNotice(message);
    notify(message, "success");
  };
  return /* @__PURE__ */ (0, import_jsx_runtime12.jsxs)("div", { "data-pcw-wechat-copy": "", className: "pcw-stack", children: [
    /* @__PURE__ */ (0, import_jsx_runtime12.jsxs)("div", { className: "pcw-row-between", children: [
      /* @__PURE__ */ (0, import_jsx_runtime12.jsxs)("div", { className: "pcw-row", children: [
        /* @__PURE__ */ (0, import_jsx_runtime12.jsx)("strong", { className: "pcw-card-title", children: "公众号复制页（仅本地导出/人工粘贴）" }),
        /* @__PURE__ */ (0, import_jsx_runtime12.jsx)(Badge, { tone: "warn", children: "仅导出" })
      ] }),
      /* @__PURE__ */ (0, import_jsx_runtime12.jsxs)("div", { className: "pcw-row", children: [
        hasShort && /* @__PURE__ */ (0, import_jsx_runtime12.jsx)(Button, { size: "sm", "data-pcw-copy-toggle": "", onClick: () => setUseShort((value) => !value), "aria-pressed": useShort, children: useShort ? "当前使用短标题（点击切回原题）" : "当前使用原题（点击切换短标题）" }),
        /* @__PURE__ */ (0, import_jsx_runtime12.jsx)(Button, { size: "sm", variant: "primary", "data-pcw-copy-rich": "", onClick: onCopyHtml, children: "复制富文本" }),
        /* @__PURE__ */ (0, import_jsx_runtime12.jsx)(Button, { size: "sm", "data-pcw-copy-md": "", onClick: onCopyMarkdown, children: "复制 Markdown" })
      ] })
    ] }),
    /* @__PURE__ */ (0, import_jsx_runtime12.jsxs)("div", { className: "pcw-muted", children: [
      "标题：",
      title
    ] }),
    page.shortTitle && /* @__PURE__ */ (0, import_jsx_runtime12.jsxs)("div", { className: "pcw-caption", children: [
      "已保存短标题：",
      page.shortTitle,
      "（默认不替换原题）"
    ] }),
    page.warnings && page.warnings.length > 0 && /* @__PURE__ */ (0, import_jsx_runtime12.jsxs)(InlineNotice, { tone: "warn", children: [
      "预检提示：",
      page.warnings.join("、")
    ] }),
    notice && /* @__PURE__ */ (0, import_jsx_runtime12.jsx)(InlineNotice, { tone: "info", role: "status", "data-pcw-copy-notice": "", "data-pcw-success": "", children: notice }),
    /* @__PURE__ */ (0, import_jsx_runtime12.jsxs)("div", { className: "pcw-copy-layout", children: [
      /* @__PURE__ */ (0, import_jsx_runtime12.jsxs)("div", { className: "pcw-copy-canvas", children: [
        /* @__PURE__ */ (0, import_jsx_runtime12.jsx)("div", { className: "pcw-copy-canvas-title", children: title }),
        /* @__PURE__ */ (0, import_jsx_runtime12.jsx)("div", { "data-pcw-copy-preview": "", className: "pcw-copy-preview", dangerouslySetInnerHTML: { __html: page.html || "" } })
      ] }),
      /* @__PURE__ */ (0, import_jsx_runtime12.jsxs)("div", { className: "pcw-copy-meta", children: [
        /* @__PURE__ */ (0, import_jsx_runtime12.jsxs)("div", { className: "pcw-muted", children: [
          "图片包装（",
          page.images?.length ?? 0,
          " 张，内联 dataURL）："
        ] }),
        /* @__PURE__ */ (0, import_jsx_runtime12.jsxs)("ul", { className: "pcw-list", children: [
          (page.images ?? []).map((image) => /* @__PURE__ */ (0, import_jsx_runtime12.jsxs)("li", { className: "pcw-copy-image-row", children: [
            image.order,
            ". ",
            image.localName,
            " · ",
            image.width || "?",
            "x",
            image.height || "?"
          ] }, image.index)),
          (page.images ?? []).length === 0 && /* @__PURE__ */ (0, import_jsx_runtime12.jsx)("li", { className: "pcw-caption", children: "无图片，使用纯文本排版即可。" })
        ] }),
        /* @__PURE__ */ (0, import_jsx_runtime12.jsxs)("div", { className: "pcw-caption", children: [
          "纯文本长度：",
          (page.plainText || "").length,
          " 字 · Markdown 长度：",
          (page.markdown || "").length,
          " 字"
        ] }),
        /* @__PURE__ */ (0, import_jsx_runtime12.jsx)("div", { className: "pcw-caption", children: "复制后请到公众号后台人工粘贴；回填最终文章链接后记录为“手工完成”。" })
      ] })
    ] })
  ] });
}

// src/client/pages/PublishRun.jsx
var import_jsx_runtime13 = require("react/jsx-runtime");
var DEFAULT_CHANNELS = ["site-vitepress", "wechat", "jianshu", "generic"];
function PublishRun({ api, state, articleId, publicationId, onSelectPublication, onRefreshState, onBack }) {
  const { notify } = usePcwUi();
  const busyRef = React13.useRef(false);
  const [channelId, setChannelId] = React13.useState("site-vitepress");
  const [preflight, setPreflight] = React13.useState(null);
  const [error, setError] = React13.useState(null);
  const [dialogGate, setDialogGate] = React13.useState(null);
  const [activeJobId, setActiveJobId] = React13.useState(null);
  const [busy, setBusy] = React13.useState(false);
  const [wechatCopyPage, setWechatCopyPage] = React13.useState(null);
  const [manualExport, setManualExport] = React13.useState(null);
  const [markUrl, setMarkUrl] = React13.useState("");
  const [markNote, setMarkNote] = React13.useState("");
  const [markResult, setMarkResult] = React13.useState(null);
  const [pendingCancelId, setPendingCancelId] = React13.useState(null);
  const articles = state?.data?.articles ?? [];
  const article = articles.find((item) => item.id === articleId) ?? null;
  const publications = article?.publications ?? [];
  const selectedPublication = publications.find((item) => item.id === publicationId) ?? publications[0] ?? null;
  const channels = (state?.data?.channels ?? []).map((channel) => channel.id);
  const channelOptions = channels.length > 0 ? [.../* @__PURE__ */ new Set([...channels, ...DEFAULT_CHANNELS])] : DEFAULT_CHANNELS;
  const markUrlValid = /^https?:\/\/\S+$/i.test(markUrl.trim());
  const runPreflight = async (advance = false) => {
    if (!api || !articleId || busyRef.current) return;
    busyRef.current = true;
    setBusy(true);
    setError(null);
    const response = await api.preflightArticle(articleId, { channelIds: [channelId], advance });
    if (!response.ok) setError(response);
    else {
      setPreflight(response.data);
      notify(advance ? "预检完成，已尝试进入就绪" : "预检完成", "success");
    }
    busyRef.current = false;
    setBusy(false);
  };
  const requestPublish = async () => {
    if (!api || !articleId || busyRef.current) return;
    busyRef.current = true;
    setBusy(true);
    setError(null);
    const response = await api.requestPublication({ articleId, channelId });
    if (!response.ok) setError(response);
    else {
      onSelectPublication?.(response.data.publication.id);
      setActiveJobId(null);
      notify("发布请求已创建（待确认）", "success");
      onRefreshState?.();
    }
    busyRef.current = false;
    setBusy(false);
  };
  const prepareWechat = async () => {
    if (!api || !articleId || busyRef.current) return;
    busyRef.current = true;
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
      notify("公众号导出包已生成", "success");
      onRefreshState?.();
    } else if (polled.status === "failed") {
      setError({ code: "wechat_prepare_failed", message: polled.job?.error || "公众号导出生成失败" });
    } else {
      setError({ code: "wechat_prepare_timeout", message: "公众号导出仍在生成，请稍后刷新任务日志" });
    }
    busyRef.current = false;
    setBusy(false);
  };
  const prepareManual = async () => {
    if (!api || !articleId || busyRef.current) return;
    busyRef.current = true;
    setBusy(true);
    setError(null);
    setManualExport(null);
    const prepared = await api.prepareArticle(articleId, { channelId });
    if (!prepared.ok) {
      setError(prepared);
      busyRef.current = false;
      setBusy(false);
      return;
    }
    setActiveJobId(prepared.data?.jobId ?? null);
    const polled = await pollJob(prepared.data.jobId, { api, intervalMs: 300 });
    if (polled.status === "succeeded") {
      setManualExport(polled.job?.result?.summary ?? null);
      notify("手工导出包已生成", "success");
      onRefreshState?.();
    } else if (polled.status === "failed") setError({ code: "manual_export_failed", message: polled.job?.error || "手工导出包生成失败" });
    else setError({ code: "manual_export_timeout", message: "手工导出仍在生成，请稍后查看任务日志" });
    busyRef.current = false;
    setBusy(false);
  };
  const markPublishedManual = async () => {
    if (!api || !articleId || channelId === "site-vitepress" || !markUrlValid || busyRef.current) return;
    busyRef.current = true;
    setBusy(true);
    setError(null);
    setMarkResult(null);
    const response = await api.markPublished({ articleId, channelId, url: markUrl.trim(), ...markNote.trim() ? { note: markNote.trim() } : {} });
    if (!response.ok) setError(response);
    else {
      setMarkResult(response.data.publication);
      setMarkUrl("");
      setMarkNote("");
      notify("发布链接已回填", "success");
      onRefreshState?.();
    }
    busyRef.current = false;
    setBusy(false);
  };
  const cancelPublication = async (publicationIdToCancel) => {
    if (!api || !publicationIdToCancel || busyRef.current) return;
    busyRef.current = true;
    setBusy(true);
    setError(null);
    const response = await api.cancelPublication(publicationIdToCancel);
    if (!response.ok) setError(response);
    else {
      setPendingCancelId(null);
      notify("发布已取消", "success");
      onRefreshState?.();
    }
    busyRef.current = false;
    setBusy(false);
  };
  return /* @__PURE__ */ (0, import_jsx_runtime13.jsxs)("div", { "data-pcw-view": "publish", className: "pcw-view", "data-pcw-busy": busy ? "true" : void 0, "aria-busy": busy ? "true" : void 0, children: [
    /* @__PURE__ */ (0, import_jsx_runtime13.jsx)(
      PageHeader,
      {
        title: "发布执行",
        summary: article ? `${article.title} · ${articleStatusLabel(article.status)} · 单篇文章 × 单渠道` : "选择文章后按渠道完成预检、确认、导出与回填",
        actions: /* @__PURE__ */ (0, import_jsx_runtime13.jsx)(Button, { variant: "ghost", onClick: onRefreshState, children: "刷新" })
      }
    ),
    !articleId && /* @__PURE__ */ (0, import_jsx_runtime13.jsx)(Card, { children: /* @__PURE__ */ (0, import_jsx_runtime13.jsx)(
      EmptyState,
      {
        name: "publish-unselected",
        icon: "○",
        title: "还没有选择文章",
        description: "请先在文章流水线或总览选择文章，再回来运行预检或生成导出包。",
        action: /* @__PURE__ */ (0, import_jsx_runtime13.jsx)(Button, { variant: "primary", onClick: () => onBack?.(), children: "去流水线" })
      }
    ) }),
    article && /* @__PURE__ */ (0, import_jsx_runtime13.jsxs)(Card, { children: [
      /* @__PURE__ */ (0, import_jsx_runtime13.jsxs)("div", { className: "pcw-row-between", children: [
        /* @__PURE__ */ (0, import_jsx_runtime13.jsxs)("div", { className: "pcw-row", children: [
          /* @__PURE__ */ (0, import_jsx_runtime13.jsx)("strong", { children: article.title }),
          /* @__PURE__ */ (0, import_jsx_runtime13.jsx)(StatusBadge, { value: article.status, label: articleStatusLabel(article.status) }),
          article.sourceUpdated && /* @__PURE__ */ (0, import_jsx_runtime13.jsx)(Badge, { tone: "danger", dot: true, children: "源已更新" })
        ] }),
        /* @__PURE__ */ (0, import_jsx_runtime13.jsx)(Field, { label: "发布渠道", htmlFor: "pcw-publish-channel", children: /* @__PURE__ */ (0, import_jsx_runtime13.jsx)(Select, { id: "pcw-publish-channel", value: channelId, onChange: (event) => setChannelId(event.target.value), "data-pcw-publish-channel": "", children: channelOptions.map((id) => /* @__PURE__ */ (0, import_jsx_runtime13.jsx)("option", { value: id, children: channelLabel(id) }, id)) }) })
      ] }),
      channelId === "site-vitepress" ? /* @__PURE__ */ (0, import_jsx_runtime13.jsxs)("div", { className: "pcw-row", children: [
        /* @__PURE__ */ (0, import_jsx_runtime13.jsx)(Button, { disabled: busy, loading: busy, onClick: () => runPreflight(false), children: "运行预检" }),
        /* @__PURE__ */ (0, import_jsx_runtime13.jsx)(Button, { disabled: busy, loading: busy, onClick: () => runPreflight(true), children: "预检并尝试进入就绪" }),
        /* @__PURE__ */ (0, import_jsx_runtime13.jsx)(Button, { variant: "primary", disabled: busy, loading: busy, onClick: requestPublish, children: "发起发布请求" }),
        busy && /* @__PURE__ */ (0, import_jsx_runtime13.jsx)(Spinner, { label: "正在处理…" })
      ] }) : /* @__PURE__ */ (0, import_jsx_runtime13.jsxs)("div", { className: "pcw-row", children: [
        /* @__PURE__ */ (0, import_jsx_runtime13.jsx)(Button, { disabled: busy, loading: busy, onClick: () => runPreflight(false), children: "运行预检" }),
        busy && /* @__PURE__ */ (0, import_jsx_runtime13.jsx)(Spinner, { label: "正在处理…" })
      ] })
    ] }),
    article && channelId === "site-vitepress" && /* @__PURE__ */ (0, import_jsx_runtime13.jsxs)("div", { className: "pcw-steps", children: [
      /* @__PURE__ */ (0, import_jsx_runtime13.jsxs)("div", { className: "pcw-step", children: [
        /* @__PURE__ */ (0, import_jsx_runtime13.jsxs)("div", { className: "pcw-step-title", children: [
          /* @__PURE__ */ (0, import_jsx_runtime13.jsx)("span", { className: "pcw-step-num", children: "1" }),
          "运行预检并确认当前版本"
        ] }),
        /* @__PURE__ */ (0, import_jsx_runtime13.jsx)("div", { className: "pcw-muted", children: "预检会检查渠道门禁、站点快照与人工确认条件；阻断项优先展示。" })
      ] }),
      /* @__PURE__ */ (0, import_jsx_runtime13.jsxs)("div", { className: "pcw-step", children: [
        /* @__PURE__ */ (0, import_jsx_runtime13.jsxs)("div", { className: "pcw-step-title", children: [
          /* @__PURE__ */ (0, import_jsx_runtime13.jsx)("span", { className: "pcw-step-num", children: "2" }),
          "发起发布请求（待确认）"
        ] }),
        /* @__PURE__ */ (0, import_jsx_runtime13.jsx)("div", { className: "pcw-muted", children: "发布记录进入待确认后，按顺序完成 Gate A 与 Gate B 人工确认，才会执行发布任务。" })
      ] })
    ] }),
    (channelId === "jianshu" || channelId === "generic") && /* @__PURE__ */ (0, import_jsx_runtime13.jsxs)(Card, { "data-pcw-publish-manual": "", title: "手工渠道导出（手工完成）", subtitle: "生成导出包后在平台后台人工粘贴/发布，再回填最终文章 URL；回填后记录为手工完成。界面不提供平台账号/Cookie/密钥。", children: [
      /* @__PURE__ */ (0, import_jsx_runtime13.jsxs)("div", { className: "pcw-row", children: [
        /* @__PURE__ */ (0, import_jsx_runtime13.jsx)(Button, { variant: "primary", disabled: busy || !articleId, loading: busy, onClick: prepareManual, "data-pcw-manual-prepare": "", children: "生成手工导出包" }),
        busy && /* @__PURE__ */ (0, import_jsx_runtime13.jsx)(Spinner, { label: "正在生成导出包…" })
      ] }),
      !manualExport && /* @__PURE__ */ (0, import_jsx_runtime13.jsx)("div", { "data-pcw-empty": "publish-export-empty", className: "pcw-muted", children: "尚未生成手工导出包；点击上方按钮生成。" }),
      manualExport && /* @__PURE__ */ (0, import_jsx_runtime13.jsxs)("div", { "data-pcw-manual-result": "", className: "pcw-stack", "data-pcw-success": "", children: [
        /* @__PURE__ */ (0, import_jsx_runtime13.jsxs)(InlineNotice, { tone: "success", children: [
          "导出目录：",
          manualExport.exportDir
        ] }),
        /* @__PURE__ */ (0, import_jsx_runtime13.jsxs)("div", { className: "pcw-muted", children: [
          "图片：",
          manualExport.imageCount,
          " 张 · 文件：",
          (manualExport.files ?? []).join("、")
        ] }),
        /* @__PURE__ */ (0, import_jsx_runtime13.jsx)("div", { className: "pcw-caption", children: "请按导出包内 copy-checklist.md 的图片顺序清单与人工发布步骤操作。" })
      ] })
    ] }),
    channelId === "wechat" && /* @__PURE__ */ (0, import_jsx_runtime13.jsxs)(Card, { title: "微信公众号（仅导出）", subtitle: "生成导出产物后人工粘贴发布并回填链接；界面不提供凭证或草稿推送入口。", children: [
      /* @__PURE__ */ (0, import_jsx_runtime13.jsx)(InlineNotice, { tone: "warn", "data-pcw-publish-wechat-note": "", children: "公众号仅导出（草稿推送后置）：请生成导出产物后人工粘贴发布并回填链接，界面不提供凭证或草稿推送入口。" }),
      /* @__PURE__ */ (0, import_jsx_runtime13.jsxs)("div", { className: "pcw-row", children: [
        /* @__PURE__ */ (0, import_jsx_runtime13.jsx)(Button, { variant: "primary", disabled: busy || !articleId, loading: busy, onClick: prepareWechat, "data-pcw-wechat-prepare": "", children: "生成公众号导出包" }),
        busy && /* @__PURE__ */ (0, import_jsx_runtime13.jsx)(Spinner, { label: "正在生成公众号导出包…" })
      ] }),
      /* @__PURE__ */ (0, import_jsx_runtime13.jsx)(WechatCopyPage, { data: wechatCopyPage })
    ] }),
    article && channelId !== "site-vitepress" && /* @__PURE__ */ (0, import_jsx_runtime13.jsxs)(Card, { "data-pcw-publish-mark": "", title: "发布后回填链接（手工完成）", subtitle: "人工在平台发布后，把最终文章 URL 回填到此处；仅接受 http/https 链接，不写入任何账号/密钥。", children: [
      /* @__PURE__ */ (0, import_jsx_runtime13.jsxs)("div", { className: "pcw-form-grid", children: [
        /* @__PURE__ */ (0, import_jsx_runtime13.jsx)(Field, { label: "已发布文章 URL", htmlFor: "pcw-mark-url", hint: "必填，以 http:// 或 https:// 开头", children: /* @__PURE__ */ (0, import_jsx_runtime13.jsx)(TextInput, { id: "pcw-mark-url", type: "url", placeholder: "https://...", value: markUrl, onChange: (event) => setMarkUrl(event.target.value), "data-pcw-mark-url": "" }) }),
        /* @__PURE__ */ (0, import_jsx_runtime13.jsx)(Field, { label: "备注（可选）", htmlFor: "pcw-mark-note", children: /* @__PURE__ */ (0, import_jsx_runtime13.jsx)(TextInput, { id: "pcw-mark-note", placeholder: "备注（可选）", value: markNote, onChange: (event) => setMarkNote(event.target.value), "data-pcw-mark-note": "" }) }),
        /* @__PURE__ */ (0, import_jsx_runtime13.jsx)("div", { children: /* @__PURE__ */ (0, import_jsx_runtime13.jsx)(Button, { variant: "primary", disabled: busy || !markUrlValid, loading: busy, onClick: markPublishedManual, "data-pcw-mark-submit": "", children: "回填发布链接" }) })
      ] }),
      markUrl.trim() && !markUrlValid && /* @__PURE__ */ (0, import_jsx_runtime13.jsx)(InlineNotice, { tone: "warn", children: "请输入合法的 http/https 链接。" }),
      markResult && /* @__PURE__ */ (0, import_jsx_runtime13.jsxs)(InlineNotice, { tone: "success", role: "status", "data-pcw-mark-result": "", "data-pcw-success": "", children: [
        "已回填：",
        markResult.targetUrl,
        "（",
        publicationStatusLabel(markResult.status),
        "）"
      ] })
    ] }),
    error && /* @__PURE__ */ (0, import_jsx_runtime13.jsx)(ErrorBanner, { error, onRetry: articleId ? () => {
      setError(null);
      runPreflight(false);
    } : void 0 }),
    preflight && /* @__PURE__ */ (0, import_jsx_runtime13.jsx)(Card, { title: "预检结果（当前版本）", subtitle: "按渠道分组；阻断 / 提醒 / 信息分组展示", "data-pcw-preflight-version": preflight.versionId || "", children: /* @__PURE__ */ (0, import_jsx_runtime13.jsx)(PreflightList, { results: preflight.results ?? [] }) }),
    article && /* @__PURE__ */ (0, import_jsx_runtime13.jsx)(Card, { title: `发布单（${publications.length}）`, subtitle: "单篇文章 × 单渠道的发布记录、确认门与最新任务日志", children: publications.length === 0 ? /* @__PURE__ */ (0, import_jsx_runtime13.jsx)(EmptyState, { name: "publish-publications-empty", title: "暂无发布记录", description: "站点渠道需先运行预检并完成预览，再发起发布请求；手工/公众号渠道直接生成导出包。", icon: "○" }) : /* @__PURE__ */ (0, import_jsx_runtime13.jsx)("div", { className: "pcw-stack", children: publications.map((publication2) => {
      const selected = selectedPublication?.id === publication2.id;
      return /* @__PURE__ */ (0, import_jsx_runtime13.jsxs)("div", { "data-pcw-publication": publication2.id, className: "pcw-list-item", children: [
        /* @__PURE__ */ (0, import_jsx_runtime13.jsxs)("div", { className: "pcw-row-between", children: [
          /* @__PURE__ */ (0, import_jsx_runtime13.jsxs)("div", { className: "pcw-row", children: [
            /* @__PURE__ */ (0, import_jsx_runtime13.jsx)("strong", { children: channelLabel(publication2.channelId) }),
            /* @__PURE__ */ (0, import_jsx_runtime13.jsx)(StatusBadge, { value: publication2.status, label: publicationStatusLabel(publication2.status) }),
            selected && /* @__PURE__ */ (0, import_jsx_runtime13.jsx)(Badge, { tone: "info", children: "当前选中" })
          ] }),
          /* @__PURE__ */ (0, import_jsx_runtime13.jsxs)("div", { className: "pcw-row", children: [
            /* @__PURE__ */ (0, import_jsx_runtime13.jsxs)(Badge, { tone: publication2.gateAConfirmedAt ? "success" : "neutral", children: [
              "Gate A：",
              publication2.gateAConfirmedAt ? "已确认" : "待确认"
            ] }),
            /* @__PURE__ */ (0, import_jsx_runtime13.jsxs)(Badge, { tone: publication2.gateBConfirmedAt ? "success" : "neutral", children: [
              "Gate B：",
              publication2.gateBConfirmedAt ? "已确认" : "待确认"
            ] })
          ] })
        ] }),
        /* @__PURE__ */ (0, import_jsx_runtime13.jsxs)("dl", { className: "pcw-kv", children: [
          /* @__PURE__ */ (0, import_jsx_runtime13.jsx)("dt", { children: "当前版本" }),
          /* @__PURE__ */ (0, import_jsx_runtime13.jsx)("dd", { className: "pcw-mono", title: publication2.versionId, children: "已绑定当前版本" }),
          /* @__PURE__ */ (0, import_jsx_runtime13.jsx)("dt", { children: "尝试次数" }),
          /* @__PURE__ */ (0, import_jsx_runtime13.jsxs)("dd", { children: [
            "#",
            publication2.attemptNo ?? 1
          ] }),
          /* @__PURE__ */ (0, import_jsx_runtime13.jsx)("dt", { children: "部署 sha" }),
          /* @__PURE__ */ (0, import_jsx_runtime13.jsx)("dd", { className: "pcw-mono", children: publication2.deploySha || "—" }),
          /* @__PURE__ */ (0, import_jsx_runtime13.jsx)("dt", { children: "目标 URL" }),
          /* @__PURE__ */ (0, import_jsx_runtime13.jsx)("dd", { children: publication2.targetUrl ? /* @__PURE__ */ (0, import_jsx_runtime13.jsx)("a", { href: publication2.targetUrl, target: "_blank", rel: "noreferrer", children: publication2.targetUrl }) : "—" }),
          /* @__PURE__ */ (0, import_jsx_runtime13.jsx)("dt", { children: "更新时间" }),
          /* @__PURE__ */ (0, import_jsx_runtime13.jsx)("dd", { children: formatTime(publication2.updatedAt) })
        ] }),
        publication2.error && /* @__PURE__ */ (0, import_jsx_runtime13.jsxs)(InlineNotice, { tone: "danger", role: "alert", children: [
          "错误：",
          publication2.error
        ] }),
        publication2.outcomeUnknown && /* @__PURE__ */ (0, import_jsx_runtime13.jsx)(InlineNotice, { tone: "warn", children: "结果不明：请核对目标实际状态后再重试。" }),
        /* @__PURE__ */ (0, import_jsx_runtime13.jsxs)("div", { className: "pcw-row", children: [
          publication2.gateAChallengeAvailable && /* @__PURE__ */ (0, import_jsx_runtime13.jsx)(Button, { variant: "primary", size: "sm", disabled: busy, onClick: () => {
            onSelectPublication?.(publication2.id);
            setDialogGate("A");
          }, children: "Gate A 确认" }),
          publication2.gateBChallengeAvailable && /* @__PURE__ */ (0, import_jsx_runtime13.jsx)(Button, { variant: "primary", size: "sm", disabled: busy, onClick: () => {
            onSelectPublication?.(publication2.id);
            setDialogGate("B");
          }, children: "Gate B 确认" }),
          ["pending", "failed"].includes(publication2.status) && /* @__PURE__ */ (0, import_jsx_runtime13.jsx)(Button, { size: "sm", variant: "danger", disabled: busy, "data-pcw-publication-cancel": "", onClick: () => setPendingCancelId(publication2.id), children: "取消发布" }),
          /* @__PURE__ */ (0, import_jsx_runtime13.jsx)(Button, { size: "sm", variant: "ghost", onClick: () => onSelectPublication?.(publication2.id), children: "选择" })
        ] }),
        publication2.gateAResult && /* @__PURE__ */ (0, import_jsx_runtime13.jsxs)("details", { className: "pcw-details", children: [
          /* @__PURE__ */ (0, import_jsx_runtime13.jsx)("summary", { children: "Gate A 结果摘要" }),
          /* @__PURE__ */ (0, import_jsx_runtime13.jsx)(CodeBlock, { children: JSON.stringify(publication2.gateAResult, null, 2) })
        ] }),
        publication2.latestJobId && /* @__PURE__ */ (0, import_jsx_runtime13.jsxs)("details", { "data-pcw-job-log-details": "", children: [
          /* @__PURE__ */ (0, import_jsx_runtime13.jsx)("summary", { children: "查看任务日志" }),
          /* @__PURE__ */ (0, import_jsx_runtime13.jsx)(JobLog, { api, jobId: publication2.latestJobId })
        ] })
      ] }, publication2.id);
    }) }) }),
    pendingCancelId && (() => {
      const pub = publications.find((item) => item.id === pendingCancelId);
      if (!pub) return null;
      return /* @__PURE__ */ (0, import_jsx_runtime13.jsx)(
        ActionDialog,
        {
          action: "cancel-publication",
          title: "取消发布",
          message: `确认取消「${channelLabel(pub.channelId)}」这条发布记录？取消后当前待确认请求会作废，可重新发起；不会执行发布。`,
          confirmLabel: "确认取消发布",
          danger: true,
          busy,
          onCancel: () => setPendingCancelId(null),
          onConfirm: () => cancelPublication(publication.id)
        }
      );
    })(),
    activeJobId && /* @__PURE__ */ (0, import_jsx_runtime13.jsxs)("details", { "data-pcw-job-log-details": "", children: [
      /* @__PURE__ */ (0, import_jsx_runtime13.jsx)("summary", { children: "查看任务日志" }),
      /* @__PURE__ */ (0, import_jsx_runtime13.jsx)(JobLog, { api, jobId: activeJobId })
    ] }),
    dialogGate && selectedPublication && /* @__PURE__ */ (0, import_jsx_runtime13.jsx)(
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
var React15 = __toESM(require("react"), 1);

// src/client/components/ChannelSettings.jsx
var React14 = __toESM(require("react"), 1);
var import_jsx_runtime14 = require("react/jsx-runtime");
function PresenceBadge({ configured, source }) {
  return /* @__PURE__ */ (0, import_jsx_runtime14.jsxs)(Badge, { tone: configured ? "success" : "warn", dot: true, "data-pcw-credential-presence": configured ? "configured" : "missing", title: source || "none", children: [
    "语雀凭证：",
    configured ? "已配置" : "未配置",
    configured && source ? `（来源：${credentialSourceLabel(source)}）` : ""
  ] });
}
function ChannelSettings({ channels = [], credentials = {} }) {
  const yuque = credentials?.yuque ?? { configured: false, source: "none" };
  return /* @__PURE__ */ (0, import_jsx_runtime14.jsxs)("div", { "data-pcw-channel-settings": "", className: "pcw-stack", children: [
    /* @__PURE__ */ (0, import_jsx_runtime14.jsx)(Card, { title: "渠道能力与凭证", subtitle: "凭证只显示已配置/未配置与来源，不显示凭证值；界面不提供凭证输入框。", children: /* @__PURE__ */ (0, import_jsx_runtime14.jsxs)("div", { className: "pcw-row", children: [
      /* @__PURE__ */ (0, import_jsx_runtime14.jsx)(PresenceBadge, { configured: Boolean(yuque.configured), source: yuque.source }),
      /* @__PURE__ */ (0, import_jsx_runtime14.jsx)("span", { className: "pcw-caption", children: "凭证值只在宿主/凭证服务中保存；此界面不读取明文。" })
    ] }) }),
    channels.length === 0 ? /* @__PURE__ */ (0, import_jsx_runtime14.jsx)("div", { className: "pcw-muted", "data-pcw-empty": "channels-empty", role: "status", children: "暂无渠道配置，请刷新状态或检查渠道配置文件。" }) : /* @__PURE__ */ (0, import_jsx_runtime14.jsx)("div", { className: "pcw-channel-grid", children: channels.map((channel) => {
      const tier = channel.tier || channel.capabilities?.tier || "";
      const canPublish = Boolean(channel.capabilities?.canPublish);
      const configKeys = Object.keys(channel.config ?? {});
      const configLabels = [...new Set(configKeys.map((key) => configFieldLabel(key)))];
      return /* @__PURE__ */ (0, import_jsx_runtime14.jsxs)(Card, { title: channelLabel(channel.id), subtitle: channel.name || channelLabel(channel.id), "data-pcw-channel": channel.id, "data-channel-id": channel.id, children: [
        /* @__PURE__ */ (0, import_jsx_runtime14.jsxs)("div", { className: "pcw-row", children: [
          /* @__PURE__ */ (0, import_jsx_runtime14.jsxs)(Badge, { tone: "info", children: [
            "层级：",
            tierLabel(tier)
          ] }),
          /* @__PURE__ */ (0, import_jsx_runtime14.jsx)(StatusBadge, { value: canPublish ? "ready" : "export", label: canPublish ? "可发布" : "仅导出" }),
          channel.id === "wechat" && /* @__PURE__ */ (0, import_jsx_runtime14.jsx)(Badge, { tone: "warn", "data-pcw-wechat-note": "", children: "仅导出（草稿推送后置）" })
        ] }),
        channel.id === "wechat" ? /* @__PURE__ */ (0, import_jsx_runtime14.jsx)("div", { className: "pcw-muted", children: "公众号仅支持本地导出与人工粘贴发布；无凭证录入，无草稿推送按钮（草稿推送能力后置）。" }) : /* @__PURE__ */ (0, import_jsx_runtime14.jsxs)("div", { className: "pcw-muted", children: [
          "能力：",
          canPublish ? "可发布" : "仅导出",
          "；配置字段：",
          configKeys.length > 0 ? `${configLabels.join("、")}（${configKeys.length} 项）` : "默认配置"
        ] })
      ] }, channel.id);
    }) })
  ] });
}

// src/client/pages/ChannelsSettings.jsx
var import_jsx_runtime15 = require("react/jsx-runtime");
function ChannelsSettings({ state, onRefresh }) {
  const channels = state?.data?.channels ?? [];
  const credentials = state?.data?.credentials ?? {};
  const backups = state?.data?.backups ?? [];
  return /* @__PURE__ */ (0, import_jsx_runtime15.jsxs)("div", { "data-pcw-view": "channels", className: "pcw-view", children: [
    /* @__PURE__ */ (0, import_jsx_runtime15.jsx)(
      PageHeader,
      {
        title: "渠道与设置",
        summary: "查看渠道能力与边界、语雀凭证状态与备份快照；此页无写操作",
        actions: /* @__PURE__ */ (0, import_jsx_runtime15.jsx)(Button, { variant: "ghost", onClick: onRefresh, children: "刷新" })
      }
    ),
    /* @__PURE__ */ (0, import_jsx_runtime15.jsx)(ChannelSettings, { channels, credentials }),
    /* @__PURE__ */ (0, import_jsx_runtime15.jsx)(Card, { title: `备份快照（${backups.length}）`, subtitle: "自动备份保留最近 10 份；恢复请使用用户命令并确认，本页不提供恢复按钮", "data-pcw-backups": "", children: backups.length === 0 ? /* @__PURE__ */ (0, import_jsx_runtime15.jsx)(EmptyState, { name: "channels-backups-empty", title: "暂无快照", description: "备份导出后会在数据目录生成快照；此页只读展示，不提供恢复按钮。", icon: "○" }) : /* @__PURE__ */ (0, import_jsx_runtime15.jsx)("ul", { className: "pcw-list pcw-backup-list", children: backups.slice(0, 10).map((backup, index) => /* @__PURE__ */ (0, import_jsx_runtime15.jsxs)("li", { className: "pcw-list-item", "data-pcw-backup-id": backup.id, children: [
      /* @__PURE__ */ (0, import_jsx_runtime15.jsxs)("div", { className: "pcw-row-between", children: [
        /* @__PURE__ */ (0, import_jsx_runtime15.jsxs)("div", { className: "pcw-row", children: [
          /* @__PURE__ */ (0, import_jsx_runtime15.jsxs)(Badge, { tone: "neutral", title: backup.id, children: [
            "快照 ",
            index + 1
          ] }),
          /* @__PURE__ */ (0, import_jsx_runtime15.jsx)("strong", { children: backupReasonLabel(backup.reason) })
        ] }),
        /* @__PURE__ */ (0, import_jsx_runtime15.jsx)("span", { className: "pcw-caption", children: formatTime(backup.createdAt) })
      ] }),
      /* @__PURE__ */ (0, import_jsx_runtime15.jsxs)("div", { className: "pcw-muted", children: [
        "大小 ",
        formatBytes(backup.bytes),
        " · 类型 ",
        snapshotFormatLabel(backup.format)
      ] })
    ] }, backup.id)) }) })
  ] });
}

// src/client/index.jsx
var import_jsx_runtime16 = require("react/jsx-runtime");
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
  return /* @__PURE__ */ (0, import_jsx_runtime16.jsxs)(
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
        /* @__PURE__ */ (0, import_jsx_runtime16.jsx)("rect", { x: "3.5", y: "4", width: "17", height: "16", rx: "2.5" }),
        /* @__PURE__ */ (0, import_jsx_runtime16.jsx)("path", { d: "M8 9h8M8 12.5h8M8 16h5" })
      ]
    }
  );
}
function phaseText(state) {
  if (state.phase === "loading") return "正在加载状态…";
  if (state.phase === "error") return "状态加载失败";
  if (state.phase === "stale") return "刷新失败，展示上次数据";
  return "已同步";
}
function WorkbenchPanel({ initialView = "dashboard", pollIntervalMs = 2500, fetchImpl } = {}) {
  const api = React16.useMemo(() => createContentApi({ fetchImpl }), [fetchImpl]);
  const [view, setView] = React16.useState(initialView);
  const [selectedArticleId, setSelectedArticleId] = React16.useState(null);
  const [selectedPublicationId, setSelectedPublicationId] = React16.useState(null);
  const [reloadKey, setReloadKey] = React16.useState(0);
  const [toast, setToast] = React16.useState(null);
  const [state, setState] = React16.useState({ phase: "loading", data: null, etag: null, error: null, notModifiedCount: 0 });
  React16.useEffect(() => {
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
  const notify = (message, tone = "info") => setToast({ message, tone });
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
  const fatalError = state.phase === "error" && !state.data;
  const uiValue = React16.useMemo(() => ({ notify }), []);
  return /* @__PURE__ */ (0, import_jsx_runtime16.jsx)(PcwUiContext.Provider, { value: uiValue, children: /* @__PURE__ */ (0, import_jsx_runtime16.jsxs)("div", { "data-pcw-panel": "main", className: "pcw-root", children: [
    /* @__PURE__ */ (0, import_jsx_runtime16.jsxs)("header", { className: "pcw-shell-head", children: [
      /* @__PURE__ */ (0, import_jsx_runtime16.jsxs)("div", { className: "pcw-brand", children: [
        /* @__PURE__ */ (0, import_jsx_runtime16.jsx)("span", { className: "pcw-brand-icon", children: /* @__PURE__ */ (0, import_jsx_runtime16.jsx)(PcwIcon, {}) }),
        /* @__PURE__ */ (0, import_jsx_runtime16.jsxs)("div", { children: [
          /* @__PURE__ */ (0, import_jsx_runtime16.jsx)("h1", { className: "pcw-shell-title", children: "内容工作台" }),
          /* @__PURE__ */ (0, import_jsx_runtime16.jsx)("div", { className: "pcw-shell-sub", children: "个人内容流水线 · 选题、版本、预检、发布与修订" })
        ] }),
        /* @__PURE__ */ (0, import_jsx_runtime16.jsx)("span", { className: "pcw-brand-dot", "aria-hidden": "true" })
      ] }),
      /* @__PURE__ */ (0, import_jsx_runtime16.jsxs)("div", { className: "pcw-shell-status", children: [
        /* @__PURE__ */ (0, import_jsx_runtime16.jsx)("a", { className: "pcw-skip-link", href: "#pcw-main-content", "data-pcw-skip-link": "", children: "跳到主要内容" }),
        /* @__PURE__ */ (0, import_jsx_runtime16.jsx)("span", { className: "pcw-phase", "data-pcw-state-phase": state.phase, title: state.phase === "ready" ? `数据版本 ${state.data?.revision ?? "—"} · 未变更 ${state.notModifiedCount} 次` : void 0, children: phaseText(state) }),
        /* @__PURE__ */ (0, import_jsx_runtime16.jsx)(Button, { variant: "secondary", "data-pcw-refresh": "", onClick: refresh, children: "刷新状态" })
      ] })
    ] }),
    error && !fatalError && /* @__PURE__ */ (0, import_jsx_runtime16.jsx)(ErrorBanner, { error, onRetry: refresh, staleBanner: state.phase === "stale" }),
    /* @__PURE__ */ (0, import_jsx_runtime16.jsx)("nav", { className: "pcw-nav", "aria-label": "内容工作台视图", children: VIEWS.map((item) => /* @__PURE__ */ (0, import_jsx_runtime16.jsx)("div", { className: "pcw-nav-item", children: /* @__PURE__ */ (0, import_jsx_runtime16.jsx)(
      Button,
      {
        variant: "ghost",
        className: "pcw-nav-btn",
        "data-pcw-nav": item.id,
        "aria-current": view === item.id ? "page" : void 0,
        "aria-label": item.label,
        onClick: () => setView(item.id),
        children: item.label
      }
    ) }, item.id)) }),
    /* @__PURE__ */ (0, import_jsx_runtime16.jsx)("main", { id: "pcw-main-content", tabIndex: -1, "data-pcw-view-container": "", className: "pcw-view-container", "aria-busy": state.phase === "loading" ? "true" : void 0, children: fatalError ? /* @__PURE__ */ (0, import_jsx_runtime16.jsx)(ErrorBanner, { error, onRetry: refresh, fullPage: true, errorState: true }) : state.phase === "loading" && !state.data ? /* @__PURE__ */ (0, import_jsx_runtime16.jsx)(Skeleton, { lines: 6, label: "正在加载内容工作台" }) : /* @__PURE__ */ (0, import_jsx_runtime16.jsx)(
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
    ) }),
    /* @__PURE__ */ (0, import_jsx_runtime16.jsx)(Toast, { toast, onDismiss: () => setToast(null) })
  ] }) });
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
