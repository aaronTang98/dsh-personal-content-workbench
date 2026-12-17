import * as React from 'react'
import { PreflightList } from '../components/PreflightList.jsx'
import { ActionDialog, ConfirmDialog } from '../components/ConfirmDialog.jsx'
import { JobLog } from '../components/JobLog.jsx'
import { WechatCopyPage } from '../components/WechatCopyPage.jsx'
import { pollJob } from '../api.js'
import {
  Badge, Button, Card, CodeBlock, EmptyState, ErrorBanner, Field, InlineNotice, PageHeader, Select, Spinner, usePcwUi,
  StatusBadge, TextInput, articleStatusLabel, channelLabel, formatTime, publicationStatusLabel, shortHash,
} from '../ui.jsx'

const DEFAULT_CHANNELS = ['site-vitepress', 'wechat', 'jianshu', 'generic']

export function PublishRun({ api, state, articleId, publicationId, onSelectPublication, onRefreshState, onBack }) {
  const { notify } = usePcwUi()
  const busyRef = React.useRef(false)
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
  const [pendingCancelId, setPendingCancelId] = React.useState(null)

  const articles = state?.data?.articles ?? []
  const article = articles.find((item) => item.id === articleId) ?? null
  const publications = article?.publications ?? []
  const selectedPublication = publications.find((item) => item.id === publicationId) ?? publications[0] ?? null
  const channels = (state?.data?.channels ?? []).map((channel) => channel.id)
  const channelOptions = channels.length > 0 ? [...new Set([...channels, ...DEFAULT_CHANNELS])] : DEFAULT_CHANNELS
  const markUrlValid = /^https?:\/\/\S+$/i.test(markUrl.trim())

  const runPreflight = async (advance = false) => {
    if (!api || !articleId || busyRef.current) return
    busyRef.current = true
    setBusy(true)
    setError(null)
    const response = await api.preflightArticle(articleId, { channelIds: [channelId], advance })
    if (!response.ok) setError(response)
    else { setPreflight(response.data); notify(advance ? '预检完成，已尝试进入就绪' : '预检完成', 'success') }
    busyRef.current = false
    setBusy(false)
  }

  const requestPublish = async () => {
    if (!api || !articleId || busyRef.current) return
    busyRef.current = true
    setBusy(true)
    setError(null)
    const response = await api.requestPublication({ articleId, channelId })
    if (!response.ok) setError(response)
    else {
      onSelectPublication?.(response.data.publication.id)
      setActiveJobId(null)
      notify('发布请求已创建（待确认）', 'success')
      onRefreshState?.()
    }
    busyRef.current = false
    setBusy(false)
  }

  const prepareWechat = async () => {
    if (!api || !articleId || busyRef.current) return
    busyRef.current = true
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
      notify('公众号导出包已生成', 'success')
      onRefreshState?.()
    } else if (polled.status === 'failed') {
      setError({ code: 'wechat_prepare_failed', message: polled.job?.error || '公众号导出生成失败' })
    } else {
      setError({ code: 'wechat_prepare_timeout', message: '公众号导出仍在生成，请稍后刷新任务日志' })
    }
    busyRef.current = false
    setBusy(false)
  }

  const prepareManual = async () => {
    if (!api || !articleId || busyRef.current) return
    busyRef.current = true
    setBusy(true); setError(null); setManualExport(null)
    const prepared = await api.prepareArticle(articleId, { channelId })
    if (!prepared.ok) { setError(prepared); busyRef.current = false; setBusy(false); return }
    setActiveJobId(prepared.data?.jobId ?? null)
    const polled = await pollJob(prepared.data.jobId, { api, intervalMs: 300 })
    if (polled.status === 'succeeded') {
      setManualExport(polled.job?.result?.summary ?? null)
      notify('手工导出包已生成', 'success')
      onRefreshState?.()
    } else if (polled.status === 'failed') setError({ code: 'manual_export_failed', message: polled.job?.error || '手工导出包生成失败' })
    else setError({ code: 'manual_export_timeout', message: '手工导出仍在生成，请稍后查看任务日志' })
    busyRef.current = false
    setBusy(false)
  }

  const markPublishedManual = async () => {
    if (!api || !articleId || channelId === 'site-vitepress' || !markUrlValid || busyRef.current) return
    busyRef.current = true
    setBusy(true); setError(null); setMarkResult(null)
    const response = await api.markPublished({ articleId, channelId, url: markUrl.trim(), ...(markNote.trim() ? { note: markNote.trim() } : {}) })
    if (!response.ok) setError(response)
    else { setMarkResult(response.data.publication); setMarkUrl(''); setMarkNote(''); notify('发布链接已回填', 'success'); onRefreshState?.() }
    busyRef.current = false
    setBusy(false)
  }

  const cancelPublication = async (publicationIdToCancel) => {
    if (!api || !publicationIdToCancel || busyRef.current) return
    busyRef.current = true
    setBusy(true)
    setError(null)
    const response = await api.cancelPublication(publicationIdToCancel)
    if (!response.ok) setError(response)
    else { setPendingCancelId(null); notify('发布已取消', 'success'); onRefreshState?.() }
    busyRef.current = false
    setBusy(false)
  }

  return (
    <div data-pcw-view="publish" className="pcw-view" data-pcw-busy={busy ? 'true' : undefined} aria-busy={busy ? 'true' : undefined}>
      <PageHeader
        title="发布执行"
        summary={article ? `${article.title} · ${articleStatusLabel(article.status)} · 单篇文章 × 单渠道` : '选择文章后按渠道完成预检、确认、导出与回填'}
        actions={<Button variant="ghost" onClick={onRefreshState}>刷新</Button>}
      />
      {!articleId && (
        <Card>
          <EmptyState
            name="publish-unselected"
            icon="○"
            title="还没有选择文章"
            description="请先在文章流水线或总览选择文章，再回来运行预检或生成导出包。"
            action={<Button variant="primary" onClick={() => onBack?.()}>去流水线</Button>}
          />
        </Card>
      )}
      {article && (
        <Card>
          <div className="pcw-row-between">
            <div className="pcw-row">
              <strong>{article.title}</strong>
              <StatusBadge value={article.status} label={articleStatusLabel(article.status)} />
              {article.sourceUpdated && <Badge tone="danger" dot>源已更新</Badge>}
            </div>
            <Field label="发布渠道" htmlFor="pcw-publish-channel">
              <Select id="pcw-publish-channel" value={channelId} onChange={(event) => setChannelId(event.target.value)} data-pcw-publish-channel="">
                {channelOptions.map((id) => <option key={id} value={id}>{channelLabel(id)}</option>)}
              </Select>
            </Field>
          </div>
          {channelId === 'site-vitepress' ? (
            <div className="pcw-row">
              <Button disabled={busy} loading={busy} onClick={() => runPreflight(false)}>运行预检</Button>
              <Button disabled={busy} loading={busy} onClick={() => runPreflight(true)}>预检并尝试进入就绪</Button>
              <Button variant="primary" disabled={busy} loading={busy} onClick={requestPublish}>发起发布请求</Button>
              {busy && <Spinner label="正在处理…" />}
            </div>
          ) : (
            <div className="pcw-row">
              <Button disabled={busy} loading={busy} onClick={() => runPreflight(false)}>运行预检</Button>
              {busy && <Spinner label="正在处理…" />}
            </div>
          )}
        </Card>
      )}
      {article && channelId === 'site-vitepress' && (
        <div className="pcw-steps">
          <div className="pcw-step">
            <div className="pcw-step-title"><span className="pcw-step-num">1</span>运行预检并确认当前版本</div>
            <div className="pcw-muted">预检会检查渠道门禁、站点快照与人工确认条件；阻断项优先展示。</div>
          </div>
          <div className="pcw-step">
            <div className="pcw-step-title"><span className="pcw-step-num">2</span>发起发布请求（待确认）</div>
            <div className="pcw-muted">发布记录进入待确认后，按顺序完成 Gate A 与 Gate B 人工确认，才会执行发布任务。</div>
          </div>
        </div>
      )}
      {(channelId === 'jianshu' || channelId === 'generic') && (
        <Card data-pcw-publish-manual="" title="手工渠道导出（手工完成）" subtitle="生成导出包后在平台后台人工粘贴/发布，再回填最终文章 URL；回填后记录为手工完成。界面不提供平台账号/Cookie/密钥。">
          <div className="pcw-row">
            <Button variant="primary" disabled={busy || !articleId} loading={busy} onClick={prepareManual} data-pcw-manual-prepare="">生成手工导出包</Button>
            {busy && <Spinner label="正在生成导出包…" />}
          </div>
          {!manualExport && <div data-pcw-empty="publish-export-empty" className="pcw-muted">尚未生成手工导出包；点击上方按钮生成。</div>}
          {manualExport && (
            <div data-pcw-manual-result="" className="pcw-stack" data-pcw-success="">
              <InlineNotice tone="success">导出目录：{manualExport.exportDir}</InlineNotice>
              <div className="pcw-muted">图片：{manualExport.imageCount} 张 · 文件：{(manualExport.files ?? []).join('、')}</div>
              <div className="pcw-caption">请按导出包内 copy-checklist.md 的图片顺序清单与人工发布步骤操作。</div>
            </div>
          )}
        </Card>
      )}
      {channelId === 'wechat' && (
        <Card title="微信公众号（仅导出）" subtitle="生成导出产物后人工粘贴发布并回填链接；界面不提供凭证或草稿推送入口。">
          <InlineNotice tone="warn" data-pcw-publish-wechat-note="">公众号仅导出（草稿推送后置）：请生成导出产物后人工粘贴发布并回填链接，界面不提供凭证或草稿推送入口。</InlineNotice>
          <div className="pcw-row">
            <Button variant="primary" disabled={busy || !articleId} loading={busy} onClick={prepareWechat} data-pcw-wechat-prepare="">生成公众号导出包</Button>
            {busy && <Spinner label="正在生成公众号导出包…" />}
          </div>
          <WechatCopyPage data={wechatCopyPage} />
        </Card>
      )}
      {article && channelId !== 'site-vitepress' && (
        <Card data-pcw-publish-mark="" title="发布后回填链接（手工完成）" subtitle="人工在平台发布后，把最终文章 URL 回填到此处；仅接受 http/https 链接，不写入任何账号/密钥。">
          <div className="pcw-form-grid">
            <Field label="已发布文章 URL" htmlFor="pcw-mark-url" hint="必填，以 http:// 或 https:// 开头">
              <TextInput id="pcw-mark-url" type="url" placeholder="https://..." value={markUrl} onChange={(event) => setMarkUrl(event.target.value)} data-pcw-mark-url="" />
            </Field>
            <Field label="备注（可选）" htmlFor="pcw-mark-note">
              <TextInput id="pcw-mark-note" placeholder="备注（可选）" value={markNote} onChange={(event) => setMarkNote(event.target.value)} data-pcw-mark-note="" />
            </Field>
            <div>
              <Button variant="primary" disabled={busy || !markUrlValid} loading={busy} onClick={markPublishedManual} data-pcw-mark-submit="">回填发布链接</Button>
            </div>
          </div>
          {markUrl.trim() && !markUrlValid && <InlineNotice tone="warn">请输入合法的 http/https 链接。</InlineNotice>}
          {markResult && <InlineNotice tone="success" role="status" data-pcw-mark-result="" data-pcw-success="">已回填：{markResult.targetUrl}（{publicationStatusLabel(markResult.status)}）</InlineNotice>}
        </Card>
      )}
      {error && <ErrorBanner error={error} onRetry={articleId ? () => { setError(null); runPreflight(false) } : undefined} />}
      {preflight && (
        <Card title="预检结果（当前版本）" subtitle="按渠道分组；阻断 / 提醒 / 信息分组展示" data-pcw-preflight-version={preflight.versionId || ''}>
          <PreflightList results={preflight.results ?? []} />
        </Card>
      )}
      {article && (
        <Card title={`发布单（${publications.length}）`} subtitle="单篇文章 × 单渠道的发布记录、确认门与最新任务日志">
          {publications.length === 0 ? (
            <EmptyState name="publish-publications-empty" title="暂无发布记录" description="站点渠道需先运行预检并完成预览，再发起发布请求；手工/公众号渠道直接生成导出包。" icon="○" />
          ) : (
            <div className="pcw-stack">
              {publications.map((publication) => {
                const selected = selectedPublication?.id === publication.id
                return (
                  <div key={publication.id} data-pcw-publication={publication.id} className="pcw-list-item">
                    <div className="pcw-row-between">
                      <div className="pcw-row">
                        <strong>{channelLabel(publication.channelId)}</strong>
                        <StatusBadge value={publication.status} label={publicationStatusLabel(publication.status)} />
                        {selected && <Badge tone="info">当前选中</Badge>}
                      </div>
                      <div className="pcw-row">
                        <Badge tone={publication.gateAConfirmedAt ? 'success' : 'neutral'}>Gate A：{publication.gateAConfirmedAt ? '已确认' : '待确认'}</Badge>
                        <Badge tone={publication.gateBConfirmedAt ? 'success' : 'neutral'}>Gate B：{publication.gateBConfirmedAt ? '已确认' : '待确认'}</Badge>
                      </div>
                    </div>
                    <dl className="pcw-kv">
                      <dt>当前版本</dt><dd className="pcw-mono" title={publication.versionId}>已绑定当前版本</dd>
                      <dt>尝试次数</dt><dd>#{publication.attemptNo ?? 1}</dd>
                      <dt>部署 sha</dt><dd className="pcw-mono">{publication.deploySha || '—'}</dd>
                      <dt>目标 URL</dt><dd>{publication.targetUrl ? <a href={publication.targetUrl} target="_blank" rel="noreferrer">{publication.targetUrl}</a> : '—'}</dd>
                      <dt>更新时间</dt><dd>{formatTime(publication.updatedAt)}</dd>
                    </dl>
                    {publication.error && <InlineNotice tone="danger" role="alert">错误：{publication.error}</InlineNotice>}
                    {publication.outcomeUnknown && <InlineNotice tone="warn">结果不明：请核对目标实际状态后再重试。</InlineNotice>}
                    <div className="pcw-row">
                      {publication.gateAChallengeAvailable && (
                        <Button variant="primary" size="sm" disabled={busy} onClick={() => { onSelectPublication?.(publication.id); setDialogGate('A') }}>Gate A 确认</Button>
                      )}
                      {publication.gateBChallengeAvailable && (
                        <Button variant="primary" size="sm" disabled={busy} onClick={() => { onSelectPublication?.(publication.id); setDialogGate('B') }}>Gate B 确认</Button>
                      )}
                      {['pending', 'failed'].includes(publication.status) && (
                        <Button size="sm" variant="danger" disabled={busy} data-pcw-publication-cancel="" onClick={() => setPendingCancelId(publication.id)}>取消发布</Button>
                      )}
                      <Button size="sm" variant="ghost" onClick={() => onSelectPublication?.(publication.id)}>选择</Button>
                    </div>
                    {publication.gateAResult && (
                      <details className="pcw-details">
                        <summary>Gate A 结果摘要</summary>
                        <CodeBlock>{JSON.stringify(publication.gateAResult, null, 2)}</CodeBlock>
                      </details>
                    )}
                    {publication.latestJobId && <details data-pcw-job-log-details=""><summary>查看任务日志</summary><JobLog api={api} jobId={publication.latestJobId} /></details>}
                  </div>
                )
              })}
            </div>
          )}
        </Card>
      )}
      {pendingCancelId && (() => {
        const pub = publications.find((item) => item.id === pendingCancelId)
        if (!pub) return null
        return (
          <ActionDialog
            action="cancel-publication"
            title="取消发布"
            message={`确认取消「${channelLabel(pub.channelId)}」这条发布记录？取消后当前待确认请求会作废，可重新发起；不会执行发布。`}
            confirmLabel="确认取消发布"
            danger
            busy={busy}
            onCancel={() => setPendingCancelId(null)}
            onConfirm={() => cancelPublication(publication.id)}
          />
        )
      })()}
      {activeJobId && <details data-pcw-job-log-details=""><summary>查看任务日志</summary><JobLog api={api} jobId={activeJobId} /></details>}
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
