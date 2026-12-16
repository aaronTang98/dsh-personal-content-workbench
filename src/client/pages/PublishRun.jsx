import * as React from 'react'
import { PreflightList } from '../components/PreflightList.jsx'
import { ConfirmDialog } from '../components/ConfirmDialog.jsx'
import { JobLog } from '../components/JobLog.jsx'
import { WechatCopyPage } from '../components/WechatCopyPage.jsx'
import { pollJob } from '../api.js'

export function PublishRun({ api, state, articleId, publicationId, onSelectPublication, onRefreshState }) {
  const [channelId, setChannelId] = React.useState('site-vitepress')
  const [preflight, setPreflight] = React.useState(null)
  const [error, setError] = React.useState(null)
  const [dialogGate, setDialogGate] = React.useState(null)
  const [activeJobId, setActiveJobId] = React.useState(null)
  const [busy, setBusy] = React.useState(false)
  const [wechatCopyPage, setWechatCopyPage] = React.useState(null)
  const [manualExport, setManualExport] = React.useState(null)
  const [markUrl, setMarkUrl] = React.useState('')
  const [markNote, setMarkNote] = React.useState('')
  const [markResult, setMarkResult] = React.useState(null)

  const article = (state?.data?.articles ?? []).find((item) => item.id === articleId) ?? null
  const publications = (article?.publications ?? [])
  const selectedPublication = publications.find((item) => item.id === publicationId) ?? publications[0] ?? null

  const runPreflight = async (advance = false) => {
    if (!api || !articleId) return
    setBusy(true)
    setError(null)
    const response = await api.preflightArticle(articleId, { channelIds: [channelId], advance })
    if (!response.ok) setError(response)
    else setPreflight(response.data)
    setBusy(false)
  }

  const requestPublish = async () => {
    if (!api || !articleId) return
    setBusy(true)
    setError(null)
    const response = await api.requestPublication({ articleId, channelId })
    if (!response.ok) setError(response)
    else {
      onSelectPublication?.(response.data.publication.id)
      setActiveJobId(null)
      onRefreshState?.()
    }
    setBusy(false)
  }

  const prepareWechat = async () => {
    if (!api || !articleId) return
    setBusy(true)
    setError(null)
    const prepared = await api.prepareArticle(articleId, { channelId: 'wechat' })
    if (!prepared.ok) {
      setError(prepared)
      setBusy(false)
      return
    }
    setActiveJobId(prepared.data?.jobId ?? null)
    const polled = await pollJob(prepared.data.jobId, { api, intervalMs: 300 })
    if (polled.status === 'succeeded') {
      const result = polled.job?.result ?? null
      setWechatCopyPage(result?.summary?.copyPage ?? null)
      onRefreshState?.()
    } else if (polled.status === 'failed') {
      setError({ code: 'wechat_prepare_failed', message: polled.job?.error || '公众号导出生成失败' })
    } else {
      setError({ code: 'wechat_prepare_timeout', message: '公众号导出仍在生成，请稍后刷新任务日志' })
    }
    setBusy(false)
  }

  const prepareManual = async () => {
    if (!api || !articleId) return
    setBusy(true); setError(null); setManualExport(null)
    const prepared = await api.prepareArticle(articleId, { channelId })
    if (!prepared.ok) { setError(prepared); setBusy(false); return }
    setActiveJobId(prepared.data?.jobId ?? null)
    const polled = await pollJob(prepared.data.jobId, { api, intervalMs: 300 })
    if (polled.status === 'succeeded') {
      setManualExport(polled.job?.result?.summary ?? null)
      onRefreshState?.()
    } else if (polled.status === 'failed') setError({ code: 'manual_export_failed', message: polled.job?.error || '手工导出包生成失败' })
    else setError({ code: 'manual_export_timeout', message: '手工导出仍在生成，请稍后查看任务日志' })
    setBusy(false)
  }

  const markPublishedManual = async () => {
    if (!api || !articleId || channelId === 'site-vitepress') return
    setBusy(true); setError(null); setMarkResult(null)
    const response = await api.markPublished({ articleId, channelId, url: markUrl, ...(markNote.trim() ? { note: markNote.trim() } : {}) })
    if (!response.ok) setError(response)
    else { setMarkResult(response.data.publication); setMarkUrl(''); setMarkNote(''); onRefreshState?.() }
    setBusy(false)
  }

  const cancelPublication = async (publicationIdToCancel) => {
    if (!api || !publicationIdToCancel) return
    setBusy(true)
    setError(null)
    const response = await api.cancelPublication(publicationIdToCancel)
    if (!response.ok) setError(response)
    else onRefreshState?.()
    setBusy(false)
  }

  return (
    <div data-pcw-view="publish" style={{ display: 'flex', flexDirection: 'column', gap: 12, fontSize: 12 }}>
      <strong style={{ fontSize: 15 }}>发布执行</strong>
      {!articleId && <div style={{ opacity: 0.8 }}>请先在文章流水线或总览选择文章。</div>}
      {article && (
        <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
          <span>文章：{article.title}（{article.status}）</span>
          <label>
            渠道：
            <select value={channelId} onChange={(event) => setChannelId(event.target.value)} data-pcw-publish-channel="">
              {(state?.data?.channels ?? []).map((channel) => (
                <option key={channel.id} value={channel.id}>{channel.id}</option>
              ))}
            </select>
          </label>
          <button type="button" disabled={busy} onClick={() => runPreflight(false)}>运行预检</button>
          <button type="button" disabled={busy} onClick={() => runPreflight(true)}>预检并尝试推进就绪</button>
          {channelId === 'site-vitepress' && <button type="button" disabled={busy} onClick={requestPublish}>发起发布请求</button>}
        </div>
      )}
      {(channelId === 'jianshu' || channelId === 'generic') && (
        <div data-pcw-publish-manual="" style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
          <div style={{ opacity: 0.85 }}>手工渠道：生成导出包后，在平台后台人工粘贴/发布，再回填最终文章 URL（状态 manual_done）；界面不提供平台账号/Cookie/密钥。</div>
          <div><button type="button" disabled={busy || !articleId} onClick={prepareManual} data-pcw-manual-prepare="">生成手工导出包</button></div>
          {manualExport && (
            <div data-pcw-manual-result="" style={{ border: '1px solid var(--dsw-alias-border-secondary, rgba(128,128,128,0.3))', borderRadius: 8, padding: 8 }}>
              <div>导出目录：{manualExport.exportDir}</div>
              <div>图片：{manualExport.imageCount} 张 · 文件：{(manualExport.files ?? []).join('、')}</div>
              <div style={{ opacity: 0.8 }}>请按导出包内 copy-checklist.md 的图片顺序清单与人工发布步骤操作。</div>
            </div>
          )}
        </div>
      )}
      {channelId === 'wechat' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
          <div data-pcw-publish-wechat-note="" style={{ opacity: 0.85 }}>公众号仅导出（草稿推送后置）：请生成导出产物后人工粘贴发布并回填链接，界面不提供凭证或草稿推送入口。</div>
          <div><button type="button" disabled={busy || !articleId} onClick={prepareWechat} data-pcw-wechat-prepare="">生成公众号导出包</button></div>
          <WechatCopyPage data={wechatCopyPage} />
        </div>
      )}
      {articleId && channelId !== 'site-vitepress' && (
        <div data-pcw-publish-mark="" style={{ display: 'flex', flexDirection: 'column', gap: 6, border: '1px solid var(--dsw-alias-border-secondary, rgba(128,128,128,0.3))', borderRadius: 8, padding: 8 }}>
          <strong>发布后回填链接（manual_done）</strong>
          <div style={{ opacity: 0.8 }}>人工在平台发布后，把最终文章 URL 回填到此处；仅接受 http/https 链接，不写入任何账号/密钥。</div>
          <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center' }}>
            <input aria-label="已发布文章 URL" placeholder="https://..." value={markUrl} onChange={(event) => setMarkUrl(event.target.value)} data-pcw-mark-url="" />
            <input aria-label="备注（可选）" placeholder="备注（可选）" value={markNote} onChange={(event) => setMarkNote(event.target.value)} data-pcw-mark-note="" />
            <button type="button" disabled={busy || !markUrl.trim()} onClick={markPublishedManual} data-pcw-mark-submit="">回填发布链接</button>
          </div>
          {markResult && <div role="status" data-pcw-mark-result="">已回填：{markResult.targetUrl}（{markResult.status}）</div>}
        </div>
      )}
      {error && <div role="alert" data-pcw-error={error.code || ''}>{error.message || '操作失败'}</div>}
      {preflight && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
          <strong>预检结果（版本 {preflight.versionId || '无'}）</strong>
          <PreflightList results={preflight.results ?? []} />
        </div>
      )}
      {article && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
          <strong>发布单（{publications.length}）</strong>
          {publications.map((publication) => (
            <div key={publication.id} data-pcw-publication={publication.id} style={{ border: '1px solid var(--dsw-alias-border-secondary, rgba(128,128,128,0.3))', borderRadius: 8, padding: 10, display: 'flex', flexDirection: 'column', gap: 6 }}>
              <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
                <strong>{publication.channelId} · {publication.status}</strong>
                <span>Gate A：{publication.gateAConfirmedAt ? '已确认' : '待确认'}</span>
                <span>Gate B：{publication.gateBConfirmedAt ? '已确认' : '待确认'}</span>
                {publication.gateAChallengeAvailable && <button type="button" onClick={() => { onSelectPublication?.(publication.id); setDialogGate('A') }}>Gate A 确认</button>}
                {publication.gateBChallengeAvailable && <button type="button" onClick={() => { onSelectPublication?.(publication.id); setDialogGate('B') }}>Gate B 确认</button>}
                {['pending', 'failed'].includes(publication.status) && <button type="button" disabled={busy} onClick={() => { onSelectPublication?.(publication.id); cancelPublication(publication.id) }}>取消发布</button>}
                <button type="button" onClick={() => onSelectPublication?.(publication.id)}>选择</button>
              </div>
              <div>
                当前版本 {publication.versionId} · 尝试 #{publication.attemptNo} · 部署 sha：{publication.deploySha || '—'} · 目标：{publication.targetUrl || '—'}
                {publication.error ? ` · 错误：${publication.error}` : ''}
                {publication.outcomeUnknown ? ' · 结果不明（outcome_unknown）' : ''}
              </div>
              {publication.gateAResult && <pre style={{ margin: 0, fontSize: 11, whiteSpace: 'pre-wrap' }}>{JSON.stringify(publication.gateAResult, null, 2)}</pre>}
              {publication.latestJobId && <JobLog api={api} jobId={publication.latestJobId} />}
            </div>
          ))}
          {publications.length === 0 && <div style={{ opacity: 0.75 }}>暂无发布记录；站点渠道需先完成预览并发起发布请求。</div>}
        </div>
      )}
      {activeJobId && <JobLog api={api} jobId={activeJobId} />}
      {dialogGate && selectedPublication && (
        <ConfirmDialog
          api={api}
          publicationId={selectedPublication.id}
          gate={dialogGate}
          open
          onClose={() => { setDialogGate(null); onRefreshState?.() }}
          onComplete={({ job }) => { setActiveJobId(job?.id ?? null); onRefreshState?.() }}
        />
      )}
    </div>
  )
}
