import test from 'node:test'
import assert from 'node:assert/strict'
import { redactSensitive, findSensitiveLeak } from '../../scripts/smoke-redact.mjs'

test('OBS-13 smoke evidence redaction: token/dsh-auth/cookie/secret/Bearer/Authorization redacted and leak scanner catches plaintext', () => {
  const raw = 'dsh web: http://127.0.0.1:1/?token=SecretToken_123456 dsh-auth-Abc123 cookie=SyntheticCookieValue secret=SyntheticSecretValue Authorization: Bearer SyntheticBearerValue'
  const redacted = redactSensitive(raw)
  assert.ok(redacted.includes('token=[REDACTED]'))
  assert.ok(redacted.includes('dsh-auth-[REDACTED]'))
  assert.ok(redacted.includes('cookie=[REDACTED]'))
  assert.ok(redacted.includes('secret=[REDACTED]'))
  assert.ok(redacted.includes('Authorization: [REDACTED]'))
  assert.equal(redacted.includes('SyntheticBearerValue'), false)
  assert.equal(findSensitiveLeak(redacted), null)
  for (const bad of ['token=PlainToken123', 'dsh-auth-Plain123', 'cookie=PlainCookie123', 'secret=PlainSecret123', 'Bearer PlainBearer123', 'Authorization: PlainAuthorization123']) {
    assert.ok(findSensitiveLeak(bad), `must detect ${bad}`)
  }
  assert.ok(findSensitiveLeak(raw))
})
