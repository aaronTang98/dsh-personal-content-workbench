import * as React from 'react'

function PresenceBadge({ configured, source }) {
  return (
    <span data-pcw-credential-presence={configured ? 'configured' : 'missing'} style={{ fontSize: 11, padding: '2px 8px', borderRadius: 10, background: configured ? 'rgba(40,160,90,0.15)' : 'rgba(200,140,40,0.18)' }}>
      语雀凭证：{configured ? '已配置' : '未配置'}{source && source !== 'none' ? `（来源：${source}）` : ''}
    </span>
  )
}

export function ChannelSettings({ channels = [], credentials = {} }) {
  const yuque = credentials?.yuque ?? { configured: false, source: 'none' }
  return (
    <div data-pcw-channel-settings="" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
      <div style={{ display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap' }}>
        <strong style={{ fontSize: 14 }}>渠道与设置</strong>
        <PresenceBadge configured={Boolean(yuque.configured)} source={yuque.source} />
        <span style={{ fontSize: 12, opacity: 0.75 }}>凭证只显示已配置/未配置与来源，不显示凭证值；界面不提供凭证明文读取。</span>
      </div>
      {channels.map((channel) => (
        <div key={channel.id} data-pcw-channel={channel.id} style={{ border: '1px solid var(--dsw-alias-border-secondary, rgba(128,128,128,0.3))', borderRadius: 8, padding: 10 }}>
          <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
            <strong style={{ fontSize: 13 }}>{channel.name || channel.id}</strong>
            <span style={{ fontSize: 12, opacity: 0.75 }}>{channel.id} · tier: {channel.tier || channel.capabilities?.tier || '—'}</span>
            {channel.id === 'wechat' && (
              <span data-pcw-wechat-note="" style={{ fontSize: 12, padding: '2px 8px', borderRadius: 10, background: 'rgba(120,120,120,0.15)' }}>仅导出（草稿推送后置）</span>
            )}
          </div>
          {channel.id === 'wechat' && (
            <div style={{ marginTop: 6, fontSize: 12, opacity: 0.85 }}>
              公众号仅支持本地导出与人工粘贴发布；无凭证录入，无草稿推送按钮（草稿推送能力后置）。
            </div>
          )}
          {channel.id !== 'wechat' && (
            <div style={{ marginTop: 6, fontSize: 12, opacity: 0.8 }}>
              能力：{channel.capabilities?.canPublish ? '可发布' : '仅导出'}；配置字段：{Object.keys(channel.config ?? {}).join('、') || '（默认）'}
            </div>
          )}
        </div>
      ))}
    </div>
  )
}
