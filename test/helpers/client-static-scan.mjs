// Static guards for T6 client source: no credential/secret inputs, no wechat credential entry,
// no draft-push button, no snake_case response field dependencies.
export const FORBIDDEN_CLIENT_PATTERNS = [
  { id: 'wechat-credential-input', re: /<input\b[^>]*(secret|token|password|key|wechat|credential|凭证)/i },
  { id: 'password-input', re: /type\s*=\s*["']password["']/i },
  { id: 'secret-literal-field', re: /\b(appSecret|appId|apiKey|accessToken|wechatToken|access_token|X-Auth-Token)\b/i },
  { id: 'authorization-header', re: /Authorization\s*:/i },
  { id: 'wechat-draft-push-button', re: /<button\b[^>]*>[^<]*(推草稿|草稿推送)/i },
  { id: 'snake-case-api-field', re: /\b(content_hash|current_version_id|source_updated|channel_title_overrides|gate_a_confirm_by|gate_b_confirm_by|gate_a_result_json|gate_b_requested_at|published_at|target_url|changed_files|adapter_id|publication_id|article_id|version_id|confirm_by)\b/ },
]

export function scanClientSources(files) {
  const violations = []
  for (const file of files) {
    for (const pattern of FORBIDDEN_CLIENT_PATTERNS) {
      if (pattern.re.test(file.text)) violations.push({ file: file.path, id: pattern.id })
    }
  }
  return { ok: violations.length === 0, violations }
}
