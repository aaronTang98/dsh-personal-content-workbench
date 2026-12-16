import * as React from 'react'
import { ChannelSettings } from '../components/ChannelSettings.jsx'

export function ChannelsSettings({ state, onRefresh }) {
  const channels = state?.data?.channels ?? []
  const credentials = state?.data?.credentials ?? {}
  const backups = state?.data?.backups ?? []
  return (
    <div data-pcw-view="channels" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
      <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
        <strong style={{ fontSize: 15 }}>渠道与设置</strong>
        <button type="button" onClick={onRefresh}>刷新</button>
      </div>
      <ChannelSettings channels={channels} credentials={credentials} />
      <div data-pcw-backups="" style={{ fontSize: 12 }}>
        <strong>备份快照（{backups.length}）</strong>
        <ul>
          {backups.slice(0, 10).map((backup) => (
            <li key={backup.id}>{backup.id} · {backup.reason} · {backup.createdAt || '—'} · {backup.bytes ?? '—'} B</li>
          ))}
          {backups.length === 0 && <li style={{ opacity: 0.75 }}>暂无快照</li>}
        </ul>
      </div>
    </div>
  )
}
