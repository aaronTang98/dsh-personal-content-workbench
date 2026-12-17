import * as React from 'react'
import { Badge, Button, InlineNotice, usePcwUi } from '../ui.jsx'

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
      ta.className = 'pcw-copy-hidden-textarea'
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
  const { notify } = usePcwUi()
  const [useShort, setUseShort] = React.useState(false)
  const [notice, setNotice] = React.useState('')
  const page = data || null
  if (!page) {
    return (
      <div data-pcw-wechat-copy="" className="pcw-empty" data-pcw-empty="wechat-copy-unselected" role="status">
        <span className="pcw-empty-icon" aria-hidden="true">文</span>
        <strong className="pcw-empty-title">公众号复制页</strong>
        <span className="pcw-empty-desc">在“发布执行”选择微信公众号并生成导出包后，可在此预览与复制富文本 / Markdown。</span>
      </div>
    )
  }
  const hasShort = Boolean(page.shortTitle)
  const title = useShort && hasShort ? page.shortTitle : page.effectiveTitle
  const onCopyHtml = async () => {
    let ok = false
    try { ok = await copyRichHtml(page.html, page.plainText) } catch { ok = false }
    const message = ok ? '已复制富文本内容' : '已尝试复制并回退纯文本；若剪贴板被浏览器限制，请在预览中手动复制'
    setNotice(message); notify(message, 'success')
  }
  const onCopyMarkdown = async () => {
    let ok = false
    try { ok = await fallbackCopy(page.markdown) } catch { ok = false }
    const message = ok ? '已复制 Markdown 内容' : '剪贴板不可用，已保留 Markdown 预览（请手动复制）'
    setNotice(message); notify(message, 'success')
  }
  return (
    <div data-pcw-wechat-copy="" className="pcw-stack">
      <div className="pcw-row-between">
        <div className="pcw-row">
          <strong className="pcw-card-title">公众号复制页（仅本地导出/人工粘贴）</strong>
          <Badge tone="warn">仅导出</Badge>
        </div>
        <div className="pcw-row">
          {hasShort && (
            <Button size="sm" data-pcw-copy-toggle="" onClick={() => setUseShort((value) => !value)} aria-pressed={useShort}>
              {useShort ? '当前使用短标题（点击切回原题）' : '当前使用原题（点击切换短标题）'}
            </Button>
          )}
          <Button size="sm" variant="primary" data-pcw-copy-rich="" onClick={onCopyHtml}>复制富文本</Button>
          <Button size="sm" data-pcw-copy-md="" onClick={onCopyMarkdown}>复制 Markdown</Button>
        </div>
      </div>
      <div className="pcw-muted">标题：{title}</div>
      {page.shortTitle && <div className="pcw-caption">已保存短标题：{page.shortTitle}（默认不替换原题）</div>}
      {page.warnings && page.warnings.length > 0 && (
        <InlineNotice tone="warn">预检提示：{page.warnings.join('、')}</InlineNotice>
      )}
      {notice && <InlineNotice tone="info" role="status" data-pcw-copy-notice="" data-pcw-success="">{notice}</InlineNotice>}
      <div className="pcw-copy-layout">
        <div className="pcw-copy-canvas">
          <div className="pcw-copy-canvas-title">{title}</div>
          <div data-pcw-copy-preview="" className="pcw-copy-preview" dangerouslySetInnerHTML={{ __html: page.html || '' }} />
        </div>
        <div className="pcw-copy-meta">
          <div className="pcw-muted">图片包装（{page.images?.length ?? 0} 张，内联 dataURL）：</div>
          <ul className="pcw-list">
            {(page.images ?? []).map((image) => (
              <li key={image.index} className="pcw-copy-image-row">
                {image.order}. {image.localName} · {image.width || '?'}x{image.height || '?'}
              </li>
            ))}
            {(page.images ?? []).length === 0 && <li className="pcw-caption">无图片，使用纯文本排版即可。</li>}
          </ul>
          <div className="pcw-caption">纯文本长度：{(page.plainText || '').length} 字 · Markdown 长度：{(page.markdown || '').length} 字</div>
          <div className="pcw-caption">复制后请到公众号后台人工粘贴；回填最终文章链接后记录为“手工完成”。</div>
        </div>
      </div>
    </div>
  )
}
