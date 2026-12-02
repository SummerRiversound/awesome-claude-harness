import { type PluginScreenProps, type PluginSidebarItemProps, useRpc } from '@getpaseo/plugin/client'
import { SidebarRow } from '@getpaseo/plugin/client/ui'
import { useQuery } from '@tanstack/react-query'
import type { ReactNode } from 'react'
import { ScrollView, Text, View } from 'react-native'
import { type StatusView, statusRpc } from '../shared/status'

type Colors = PluginScreenProps['theme']['colors']

function useStatus() {
  const load = useRpc(statusRpc)
  return useQuery({ queryKey: ['heavy-run', 'status'], queryFn: () => load({}), refetchInterval: 5_000 })
}

const secs = (s: number) => (s < 90 ? `${Math.round(s)}s` : `${Math.round(s / 60)}m`)
const load1 = (l: number[] | null | undefined) => (l && l.length ? l[0].toFixed(1) : '?')
const base = (p: string | null) => p?.split('/').pop() ?? ''

function Section({ c, title, children }: { c: Colors; title: string; children: ReactNode }) {
  return (
    <View style={{ marginBottom: 20 }}>
      <Text style={{ color: c.foregroundMuted, fontSize: 12, fontWeight: '600', marginBottom: 6 }}>{title}</Text>
      <View style={{ borderWidth: 1, borderColor: c.border, borderRadius: 8, backgroundColor: c.surface1, padding: 12, gap: 6 }}>{children}</View>
    </View>
  )
}

function Line({ c, left, right, tone }: { c: Colors; left: string; right?: string; tone?: string }) {
  return (
    <View style={{ flexDirection: 'row', gap: 8 }}>
      <Text numberOfLines={1} style={{ flex: 1, color: tone ?? c.foreground, fontSize: 13 }}>{left}</Text>
      {right ? <Text style={{ color: c.foregroundMuted, fontSize: 12 }}>{right}</Text> : null}
    </View>
  )
}

function Bar({ c, used, total }: { c: Colors; used: number; total: number }) {
  const ratio = total ? Math.min(1, used / total) : 0
  const fill = ratio >= 1 ? c.statusDanger : ratio >= 0.7 ? c.statusWarning : c.statusSuccess
  return (
    <View style={{ height: 8, borderRadius: 4, backgroundColor: c.surface2, overflow: 'hidden' }}>
      <View style={{ width: `${ratio * 100}%`, height: 8, backgroundColor: fill }} />
    </View>
  )
}

function Body({ c, s }: { c: Colors; s: StatusView }) {
  const { mac, remote, hour, recent } = s
  return (
    <>
      {s.error ? <Section c={c} title="Error"><Line c={c} left={s.error} tone={c.statusDanger} /></Section> : null}
      {mac ? (
        <Section c={c} title="This machine">
          <Line c={c} left={`Tokens ${mac.used} of ${mac.tokens}`}
            right={`load ${load1(mac.load)} on ${mac.cores} cores · memory free ${mac.memFree ?? '?'}%`} />
          <Bar c={c} used={mac.used} total={mac.tokens} />
          {mac.holders.map((h, i) => (
            <Line key={`h${i}`} c={c} left={`[${h.tokens ?? h.held}] ${h.cmd ?? '?'}`} right={`${base(h.cwd)} · since ${h.since ?? '?'}`} />
          ))}
          {mac.waiting.map((h, i) => (
            <Line key={`w${i}`} c={c} tone={c.statusWarning} left={`waiting [${h.tokens}] ${h.cmd ?? '?'}`} right={`since ${h.since ?? '?'}`} />
          ))}
          {mac.holders.length === 0 && mac.waiting.length === 0 ? <Line c={c} left="No runs" tone={c.foregroundMuted} /> : null}
        </Section>
      ) : null}
      <Section c={c} title={remote ? `Remote node · ${remote.host}` : 'Remote node'}>
        {remote ? (
          <>
            <Line c={c} tone={remote.down ? c.statusDanger : undefined}
              left={remote.down ? 'Not answering; skipped for two minutes after a failure' : `Slots ${remote.running.length} of ${remote.slots} in use`}
              right={remote.load ? `load ${load1(remote.load)} on ${remote.cores} cores` : undefined} />
            <Bar c={c} used={remote.running.length} total={remote.slots} />
            {remote.running.map((h, i) => (
              <Line key={`r${i}`} c={c} left={h.cmd ?? '?'} right={`${base(h.cwd)} · since ${h.since ?? '?'}`} />
            ))}
          </>
        ) : <Line c={c} left="None configured (~/.config/heavy-run/remote)" tone={c.foregroundMuted} />}
      </Section>
      <Section c={c} title="Last hour">
        <Line c={c} left={`${hour.runs} runs · ${hour.onNode} on the node · ${hour.fellBack} stayed here because of the node`}
          right={hour.medianWait === null ? 'no waits' : `median wait ${secs(hour.medianWait)}`} />
      </Section>
      <Section c={c} title="Recent runs">
        {recent.length === 0 ? <Line c={c} left="None logged yet" tone={c.foregroundMuted} /> : null}
        {recent.map((r, i) => (
          <Line key={`l${i}`} c={c} tone={r.code === 0 ? undefined : c.statusDanger}
            left={`${r.start.slice(11, 16)} ${r.host === 'local' ? 'here' : r.host} · ${r.cmd}`}
            right={`waited ${secs(r.waited)} · ran ${secs(r.ran)} · exit ${r.code}`} />
        ))}
      </Section>
    </>
  )
}

export function StatusScreen({ theme, layout }: PluginScreenProps) {
  const q = useStatus()
  const c = theme.colors
  return (
    <ScrollView style={{ flex: 1, backgroundColor: c.surface0 }} contentContainerStyle={{ padding: layout.compact ? 16 : 24 }}>
      {q.data ? <Body c={c} s={q.data} />
        : <Text style={{ color: c.foregroundMuted }}>{q.error ? `Could not load: ${(q.error as Error).message}` : 'Loading…'}</Text>}
    </ScrollView>
  )
}

/** "6/9 · 2/3": tokens in use here and node slots in use; coloured while runs wait. */
export function StatusSidebarItem({ theme, currentScreen, openScreen }: PluginSidebarItemProps) {
  const s = useStatus().data
  const c = theme.colors
  const waiting = s?.mac?.waiting.length ?? 0
  const label = s?.mac ? `${s.mac.used}/${s.mac.tokens}${s.remote ? ` · ${s.remote.running.length}/${s.remote.slots}` : ''}` : null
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
