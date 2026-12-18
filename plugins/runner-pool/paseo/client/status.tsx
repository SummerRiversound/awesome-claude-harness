import { type PluginScreenProps, type PluginSidebarItemProps, useRpc, useTranslation } from '@getpaseo/plugin/client'
import { SidebarRow, useToast } from '@getpaseo/plugin/client/ui'
import { useQuery } from '@tanstack/react-query'
import { useState } from 'react'
import { ScrollView, Text, View } from 'react-native'
import { metricsRpc, type Range } from '../shared/metrics'
import { cancelRpc, stopRpc } from '../shared/runs'
import { type Span, statusRpc } from '../shared/status'
import { Dashboard } from './dashboard'
import { ctxOf, Segmented, type T, TipHost } from './kit'
import { strings } from './strings'
import { TABS } from './tabs'

/** The sidebar row alone refreshes every 15 s; the open screen every 5 s. */
function useStatus(every = 5_000) {
  const load = useRpc(statusRpc)
  return useQuery({ queryKey: ['runner-pool', 'status'], queryFn: () => load({}), refetchInterval: every })
}

export function StatusScreen({ theme, layout }: PluginScreenProps) {
  const [tab, setTab] = useState('overview')
  const [tabArg, setTabArg] = useState<string>()
  const [range, setRange] = useState<Range>('15m')
  const [paused, setPaused] = useState(false)
  // Kept here so the open node card survives refreshes and tab switches; undefined until someone picks one.
  const [openNode, setOpenNode] = useState<string | null>()
  const q = useStatus()
  const readMetrics = useRpc(metricsRpc)
  const metrics = useQuery({ queryKey: ['runner-pool', 'metrics', range], queryFn: () => readMetrics({ range }), refetchInterval: paused ? false : 5_000, enabled: tab === 'overview' })
  const { t: translate, locale } = useTranslation(strings)
  const t = translate as unknown as T
  const c = theme.colors
  const toast = useToast()
  const cancel = useRpc(cancelRpc)
  const stop = useRpc(stopRpc)
  const act = (what: 'cancel' | 'stop', s: Span) => {
    const target = { pid: s.pid!, since: s.since!, cmd: s.cmd }
    ;(what === 'cancel' ? cancel(target) : stop(target)).then(
      r => { toast.show(t(`act.${r.outcome}`, { pid: r.pid }), { variant: r.outcome === 'cancelled' || r.outcome === 'stopped' ? 'success' : 'warning' }); q.refetch() },
      e => toast.error(t('act.error', { msg: (e as Error).message })))
  }
  const go = (id: string, a?: string) => { setTabArg(a); setTab(id) }
  return (
    <ScrollView style={{ flex: 1, backgroundColor: c.surface0 }} contentContainerStyle={{ padding: layout.compact ? 12 : 28 }}>
      <TipHost>
      <View style={{ gap: 20 }}>
      {TABS.length ? (
        // Scrolls sideways when the tabs are wider than the screen (a phone, or German), so every tab stays reachable.
        <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ flexGrow: 0, maxWidth: 1180, width: '100%', alignSelf: 'center' }}>
          <Segmented tall x={ctxOf(c, t, locale, Date.now())} value={tab} onChange={v => { setTabArg(undefined); setTab(v) }}
            options={[{ value: 'overview', label: t('tab.overview'), icon: 'LayoutDashboard' }, ...TABS.map(x => ({ value: x.id, label: t(x.label), icon: x.icon }))]} />
        </ScrollView>
      ) : null}
      {tab !== 'overview' ? (() => { const Tab = TABS.find(x => x.id === tab)!.View; return <Tab c={c} t={t} locale={locale} compact={layout.compact} setup={q.data?.error ?? null} arg={tabArg} go={go} /> })()
        : q.data ? <Dashboard c={c} t={t} locale={locale} s={q.data} metrics={metrics.data} range={range} onRange={setRange}
          paused={paused} onPause={() => setPaused(p => !p)} compact={layout.compact} act={act} say={msg => toast.show(msg)}
          openNode={openNode} onOpenNode={setOpenNode} go={go} />
        : <Text style={{ color: c.foregroundMuted }}>{q.error ? t('error', { msg: (q.error as Error).message }) : t('loading')}</Text>}
      </View>
      </TipHost>
    </ScrollView>
  )
}

/** "6/9 · 2/3": slots in use here and on the nodes that answer; amber while runs wait; "Set up" without runner-pool. */
export function StatusSidebarItem({ theme, currentScreen, openScreen }: PluginSidebarItemProps) {
  const s = useStatus(15_000).data
  const t = useTranslation(strings).t as unknown as T
  const c = theme.colors
  const waiting = s?.spans.filter(x => x.state === 'waiting').length ?? 0
  const up = s?.nodes.filter(n => !n.down) ?? []
  const onNodes = s?.spans.filter(x => x.state === 'running' && up.some(n => n.host === x.where)).length ?? 0
  const label = s?.mac ? `${s.mac.used}/${s.mac.tokens}${up.length ? ` · ${onNodes}/${up.reduce((n, x) => n + x.slots, 0)}` : ''}` : null
  return (
    <SidebarRow
      icon="Cpu"
      active={currentScreen?.screenId === 'status'}
      onPress={() => openScreen({ screenId: 'status' })}
      trailing={label ? (
        <View style={{ paddingHorizontal: 6, borderRadius: 6, backgroundColor: waiting > 0 ? c.statusWarning : c.surface2 }}>
          <Text style={{ fontSize: 12, fontWeight: '600', color: waiting > 0 ? c.accentForeground : c.foreground }}>{label}</Text>
        </View>
      ) : s?.error?.code === 'notInstalled' ? (
        <View style={{ paddingHorizontal: 6, borderRadius: 6, borderWidth: 1, borderColor: c.border }}>
          <Text numberOfLines={1} style={{ fontSize: 11, color: c.foregroundMuted }}>{t('sidebar.setup')}</Text>
        </View>
      ) : undefined}
    />
  )
}
