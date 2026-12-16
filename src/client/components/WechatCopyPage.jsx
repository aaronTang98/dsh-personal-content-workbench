import * as React from 'react'

async function fallbackCopy(text) {
  try {
    if (typeof navigator !== 'undefined' && navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
      await navigator.clipboard.writeText(String(text ?? ''))
      return true
    }
  } catch { /* fall through to execCommand */ }
  try {
    if (typeof document !== 'undefined' && typeof document.createElement === 'function') {
      const ta = document.createElement('textarea')
      ta.value = String(text ?? '')
      ta.setAttribute('readonly', '')
      ta.style.position = 'fixed'
      ta.style.opacity = '0'
      document.body.appendChild(ta)
      ta.select()
      const ok = typeof document.execCommand === 'function' ? document.execCommand('copy') : false
      document.body.removeChild(ta)
      return Boolean(ok)
    }
  } catch { /* ignore */ }
  return false
}

async function copyRichHtml(html, plainText) {
  try {
    if (typeof navigator !== 'undefined' && navigator.clipboard && typeof navigator.clipboard.write === 'function' && typeof ClipboardItem !== 'undefined') {
      const item = new ClipboardItem({
        'text/html': new Blob([html || ''], { type: 'text/html' }),
        'text/plain': new Blob([plainText || ''], { type: 'text/plain' }),
      })
      await navigator.clipboard.write([item])
      return true
    }
  } catch { /* fallback to plain text */ }
  await fallbackCopy(plainText || '')
  return false
}

export function WechatCopyPage({ data }) {
  const [useShort, setUseShort] = React.useState(false)
  const [notice, setNotice] = React.useState('')
  const page = data || null
  if (!page) {
    return (
      <div data-pcw-wechat-copy="" style={{ fontSize: 12, opacity: 0.8 }}>
        公众号复制页：在“发布执行”选择微信公众号并生成导出包后，可在此预览/复制。
      </div>
    )
  }
  const hasShort = Boolean(page.shortTitle)
  const title = useShort && hasShort ? page.shortTitle : page.effectiveTitle
  const onCopyHtml = async () => {
    let ok = false
    try { ok = await copyRichHtml(page.html, page.plainText) } catch { ok = false }
    setNotice(ok ? '已复制富文本内容' : '已尝试复制并回退纯文本；若剪贴板被浏览器限制，请在预览中手动复制')
  }
  const onCopyMarkdown = async () => {
    let ok = false
    try { ok = await fallbackCopy(page.markdown) } catch { ok = false }
    setNotice(ok ? '已复制 Markdown 内容' : '剪贴板不可用，已保留 Markdown 预览（请手动复制）')
  }
  return (
    <div data-pcw-wechat-copy="" style={{ display: 'flex', flexDirection: 'column', gap: 8, fontSize: 12 }}>
      <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
        <strong>公众号复制页（仅本地导出/人工粘贴）</strong>
        {hasShort && (
          <button type="button" data-pcw-copy-toggle="" onClick={() => setUseShort((value) => !value)}>
            {useShort ? '当前使用短标题（点击切回原题）' : '当前使用原题（点击切换短标题）'}
          </button>
        )}
        <button type="button" data-pcw-copy-rich="" onClick={onCopyHtml}>复制富文本</button>
        <button type="button" data-pcw-copy-md="" onClick={onCopyMarkdown}>复制 Markdown</button>
      </div>
      <div>标题：{title}</div>
      {page.shortTitle && <div style={{ opacity: 0.75 }}>已保存短标题：{page.shortTitle}（默认不替换原题）</div>}
      {page.warnings && page.warnings.length > 0 && <div style={{ opacity: 0.75 }}>预检提示：{page.warnings.join('、')}</div>}
      {notice && <div data-pcw-copy-notice="">{notice}</div>}
      <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap', alignItems: 'flex-start' }}>
        <div style={{ width: 375, maxWidth: '100%', border: '1px solid var(--dsw-alias-border-secondary, rgba(128,128,128,0.3))', borderRadius: 12, padding: 12, background: '#FFFFFF' }}>
          <div style={{ fontSize: 15, fontWeight: 700, marginBottom: 8 }}>{title}</div>
          <div data-pcw-copy-preview="" dangerouslySetInnerHTML={{ __html: page.html || '' }} />
        </div>
        <div style={{ flex: 1, minWidth: 220, display: 'flex', flexDirection: 'column', gap: 6 }}>
          <div>图片包装（{page.images?.length ?? 0} 张，内联 dataURL）：</div>
          {(page.images ?? []).map((image) => (
            <div key={image.index} style={{ fontSize: 11, opacity: 0.8 }}>{image.order}. {image.localName} · {image.width || '?'}x{image.height || '?'}</div>
          ))}
          <div>纯文本长度：{(page.plainText || '').length} 字 · Markdown 长度：{(page.markdown || '').length} 字</div>
        </div>
      </div>
    </div>
  )
}
