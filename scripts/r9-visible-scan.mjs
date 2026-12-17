// R9 user-visible copy scanner shared by runtime DOM evidence and unit tests.
// Deny bare internal enums / snake-ish identifiers in main panel visible text;
// allow technical content contexts (pre/code/textarea/AI prompt/copy preview/logs/JSON/details).
export const R9_FORBIDDEN_SOURCE = String.raw`\b(?:idea|outline|drafting|in_review|ready|publishing|published|needs_revision|archived|writing|dropped|pending|queued|draft_pushed|failed|stale|not_applicable|manual_done|cancelled|todo|doing|blocked|review|done|revise|content|site|export|manual|draft_push|site-vitepress|wechat|jianshu|generic|manual-export|auto|draft|wechat\.prepare|manual-export\.prepare|site\.preview_build|site\.sync_build|site\.deploy|yuque\.refresh|running|succeeded|interrupted|external|requirement|engineering|block|warn|info|dsh|file|legacy-file|none|preset|gate_a|gate_b|preflight_failed|confirm_invalid|adapter|skeleton|article_[a-z0-9_-]+|outcome_unknown|outcomeUnknown|sourceUpdated|staleChannels|version_[a-z0-9_-]+|content_[a-z_]+)\b`
export const R9_URL_RE = /https?:\/\/[^\s|]+/g
export function stripAllowedUrls(text) { return String(text ?? '').replace(R9_URL_RE, ' ') }
export function scanVisibleText(text) {
  const matches = stripAllowedUrls(text).match(new RegExp(R9_FORBIDDEN_SOURCE, 'g')) ?? []
  return [...new Set(matches)]
}
export function isExcludedVisibleContext(tagName, classNames = [], insidePre = false) {
  const tag = String(tagName || '').toUpperCase()
  if (tag === 'PRE' || tag === 'CODE' || tag === 'TEXTAREA' || tag === 'SCRIPT' || tag === 'STYLE') return true
  if (insidePre) return true
  const classes = Array.isArray(classNames) ? classNames : String(classNames || '').split(/\s+/)
  return classes.includes('pcw-copy-preview') || classes.includes('pcw-copy-canvas') || classes.includes('pcw-code')
}
