import * as React from 'react'
import { ChannelSettings } from '../components/ChannelSettings.jsx'
import { Badge, Button, Card, EmptyState, PageHeader, backupReasonLabel, formatBytes, formatTime, shortHash, snapshotFormatLabel } from '../ui.jsx'

export function ChannelsSettings({ state, onRefresh }) {
  const channels = state?.data?.channels ?? []
  const credentials = state?.data?.credentials ?? {}
  const backups = state?.data?.backups ?? []
  return (
    <div data-pcw-view="channels" className="pcw-view">
      <PageHeader
        title="渠道与设置"
        summary="查看渠道能力与边界、语雀凭证状态与备份快照；此页无写操作"
        actions={<Button variant="ghost" onClick={onRefresh}>刷新</Button>}
      />
      <ChannelSettings channels={channels} credentials={credentials} />
      <Card title={`备份快照（${backups.length}）`} subtitle="自动备份保留最近 10 份；恢复请使用用户命令并确认，本页不提供恢复按钮" data-pcw-backups="">
        {backups.length === 0 ? (
          <EmptyState name="channels-backups-empty" title="暂无快照" description="备份导出后会在数据目录生成快照；此页只读展示，不提供恢复按钮。" icon="○" />
        ) : (
          <ul className="pcw-list pcw-backup-list">
            {backups.slice(0, 10).map((backup, index) => (
              <li key={backup.id} className="pcw-list-item" data-pcw-backup-id={backup.id}>
                <div className="pcw-row-between">
                  <div className="pcw-row">
                    <Badge tone="neutral" title={backup.id}>快照 {index + 1}</Badge>
                    <strong>{backupReasonLabel(backup.reason)}</strong>
                  </div>
                  <span className="pcw-caption">{formatTime(backup.createdAt)}</span>
                </div>
                <div className="pcw-muted">大小 {formatBytes(backup.bytes)} · 类型 {snapshotFormatLabel(backup.format)}</div>
              </li>
            ))}
          </ul>
        )}
      </Card>
    </div>
  )
}
