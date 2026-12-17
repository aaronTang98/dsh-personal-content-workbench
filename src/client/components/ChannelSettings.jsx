import * as React from 'react'
import { Badge, Card, StatusBadge, channelLabel, configFieldLabel, credentialSourceLabel, tierLabel } from '../ui.jsx'

function PresenceBadge({ configured, source }) {
  return (
    <Badge tone={configured ? 'success' : 'warn'} dot data-pcw-credential-presence={configured ? 'configured' : 'missing'} title={source || 'none'}>
      语雀凭证：{configured ? '已配置' : '未配置'}{configured && source ? `（来源：${credentialSourceLabel(source)}）` : ''}
    </Badge>
  )
}

export function ChannelSettings({ channels = [], credentials = {} }) {
  const yuque = credentials?.yuque ?? { configured: false, source: 'none' }
  return (
    <div data-pcw-channel-settings="" className="pcw-stack">
      <Card title="渠道能力与凭证" subtitle="凭证只显示已配置/未配置与来源，不显示凭证值；界面不提供凭证输入框。">
        <div className="pcw-row">
          <PresenceBadge configured={Boolean(yuque.configured)} source={yuque.source} />
          <span className="pcw-caption">凭证值只在宿主/凭证服务中保存；此界面不读取明文。</span>
        </div>
      </Card>
      {channels.length === 0 ? (
        <div className="pcw-muted" data-pcw-empty="channels-empty" role="status">暂无渠道配置，请刷新状态或检查渠道配置文件。</div>
      ) : (
        <div className="pcw-channel-grid">
          {channels.map((channel) => {
            const tier = channel.tier || channel.capabilities?.tier || ''
            const canPublish = Boolean(channel.capabilities?.canPublish)
            const configKeys = Object.keys(channel.config ?? {})
            const configLabels = [...new Set(configKeys.map((key) => configFieldLabel(key)))]
            return (
              <Card key={channel.id} title={channelLabel(channel.id)} subtitle={channel.name || channelLabel(channel.id)} data-pcw-channel={channel.id} data-channel-id={channel.id}>
                <div className="pcw-row">
                  <Badge tone="info">层级：{tierLabel(tier)}</Badge>
                  <StatusBadge value={canPublish ? 'ready' : 'export'} label={canPublish ? '可发布' : '仅导出'} />
                  {channel.id === 'wechat' && <Badge tone="warn" data-pcw-wechat-note="">仅导出（草稿推送后置）</Badge>}
                </div>
                {channel.id === 'wechat' ? (
                  <div className="pcw-muted">公众号仅支持本地导出与人工粘贴发布；无凭证录入，无草稿推送按钮（草稿推送能力后置）。</div>
                ) : (
                  <div className="pcw-muted">
                    能力：{canPublish ? '可发布' : '仅导出'}；配置字段：{configKeys.length > 0 ? `${configLabels.join('、')}（${configKeys.length} 项）` : '默认配置'}
                  </div>
                )}
              </Card>
            )
          })}
        </div>
      )}
    </div>
  )
}
