import { type PluginScreenProps, type PluginSidebarItemProps, useRpc, useTranslation } from '@getpaseo/plugin/client'
import { SidebarRow } from '@getpaseo/plugin/client/ui'
import { useQuery } from '@tanstack/react-query'
import { useState } from 'react'
import { ScrollView, Text, View } from 'react-native'
import { metricsRpc, type Range } from '../shared/metrics'
import { statusRpc } from '../shared/status'
import { Dashboard } from './dashboard'
import type { T } from './kit'
import { strings } from './strings'

function useStatus() {
  const load = useRpc(statusRpc)
  return useQuery({ queryKey: ['heavy-run', 'status'], queryFn: () => load({}), refetchInterval: 5_000 })
}

export function StatusScreen({ theme, layout }: PluginScreenProps) {
  const [range, setRange] = useState<Range>('15m')
  const [paused, setPaused] = useState(false)
  const q = useStatus()
  const readMetrics = useRpc(metricsRpc)
  const metrics = useQuery({ queryKey: ['heavy-run', 'metrics', range], queryFn: () => readMetrics({ range }), refetchInterval: paused ? false : 5_000 })
  const t = useTranslation(strings).t as unknown as T
  const c = theme.colors
  return (
    <ScrollView style={{ flex: 1, backgroundColor: c.surface0 }} contentContainerStyle={{ padding: layout.compact ? 12 : 28 }}>
      {q.data ? <Dashboard c={c} t={t} s={q.data} metrics={metrics.data} range={range} onRange={setRange}
          paused={paused} onPause={() => setPaused(p => !p)} compact={layout.compact} />
        : <Text style={{ color: c.foregroundMuted }}>{q.error ? t('error', { msg: (q.error as Error).message }) : t('loading')}</Text>}
    </ScrollView>
  )
}

/** "6/9 · 2/3": slots in use here and on the node; amber while runs wait. */
export function StatusSidebarItem({ theme, currentScreen, openScreen }: PluginSidebarItemProps) {
  const s = useStatus().data
  const c = theme.colors
  const waiting = s?.spans.filter(x => x.state === 'waiting').length ?? 0
  const onNode = s?.remote ? s.spans.filter(x => x.state === 'running' && x.where === s.remote!.host).length : 0
  const label = s?.mac ? `${s.mac.used}/${s.mac.tokens}${s.remote ? ` · ${onNode}/${s.remote.slots}` : ''}` : null
  return (
    <SidebarRow
      icon="Cpu"
      active={currentScreen?.screenId === 'status'}
      onPress={() => openScreen({ screenId: 'status' })}
      trailing={label ? (
        <View style={{ paddingHorizontal: 6, borderRadius: 6, backgroundColor: waiting > 0 ? c.statusWarning : c.surface2 }}>
          <Text style={{ fontSize: 12, fontWeight: '600', color: waiting > 0 ? c.accentForeground : c.foreground }}>{label}</Text>
        </View>
      ) : undefined}
    />
  )
}
