import { type PluginScreenProps, type PluginSidebarItemProps, useRpc } from '@getpaseo/plugin/client'
import { SidebarRow } from '@getpaseo/plugin/client/ui'
import { useQuery } from '@tanstack/react-query'
import { type ReactNode, useState } from 'react'
import { Pressable, ScrollView, Text, View } from 'react-native'
import { type Kind, type Span, type StatusView, statusRpc } from '../shared/status'
import { packRows, pct } from '../shared/view'

type Colors = PluginScreenProps['theme']['colors']
type Pick = { span: Span; at: string } | null

const WINDOW = 15 * 60_000
const KINDS: { kind: Kind; label: string; color: string }[] = [
  { kind: 'check', label: 'type check', color: '#5B8DEF' },
  { kind: 'test', label: 'tests', color: '#3FB68B' },
  { kind: 'lint', label: 'lint', color: '#E0A13A' },
  { kind: 'git', label: 'commit / push', color: '#A77BD8' },
  { kind: 'other', label: 'other', color: '#8A93A3' },
]
const kindColor = (k: Kind) => KINDS.find(x => x.kind === k)!.color

function useStatus() {
  const load = useRpc(statusRpc)
  return useQuery({ queryKey: ['heavy-run', 'status'], queryFn: () => load({}), refetchInterval: 5_000 })
}

const secs = (s: number) => (s < 90 ? `${Math.round(s)}s` : s < 5400 ? `${Math.round(s / 60)}m` : `${(s / 3600).toFixed(1)}h`)
const demandColor = (c: Colors, d: number | null) => (d == null ? c.border : d >= 1.5 ? c.statusDanger : d >= 1 ? c.statusWarning : c.statusSuccess)

function Card({ c, children, flex }: { c: Colors; children: ReactNode; flex?: boolean }) {
  return (
    <View style={{ flex: flex ? 1 : undefined, minWidth: 260, borderWidth: 1, borderColor: c.border, borderRadius: 10, backgroundColor: c.surface1, padding: 14, gap: 10 }}>
      {children}
    </View>
  )
}

const Caption = ({ c, children }: { c: Colors; children: ReactNode }) =>
  <Text style={{ color: c.foregroundMuted, fontSize: 11, fontWeight: '600', letterSpacing: 0.4 }}>{children}</Text>

function Stat({ c, label, value, tone }: { c: Colors; label: string; value: string; tone?: string }) {
  return (
    <View style={{ flex: 1, minWidth: 110, borderWidth: 1, borderColor: c.border, borderRadius: 10, backgroundColor: c.surface1, paddingVertical: 10, paddingHorizontal: 12 }}>
      <Text style={{ color: tone ?? c.foreground, fontSize: 24, fontWeight: '700' }}>{value}</Text>
      <Caption c={c}>{label}</Caption>
    </View>
  )
}

/** One capacity cell: filled by a run's kind, dashed when free, translucent when queued. */
function Cell({ c, span, width, queued, onPress }: { c: Colors; span?: Span; width: number; queued?: boolean; onPress?: () => void }) {
  const style = {
    width: width * 22 + (width - 1) * 4, height: 22, borderRadius: 5,
    ...(span
      ? { backgroundColor: kindColor(span.kind), opacity: queued ? 0.45 : 1, borderWidth: queued ? 1 : 0, borderStyle: 'dashed' as const, borderColor: c.foreground }
      : { borderWidth: 1, borderStyle: 'dashed' as const, borderColor: c.border }),
  }
  return span
    ? <Pressable accessibilityRole="button" accessibilityLabel={`${span.state} ${span.cmd}`} onPress={onPress} style={style} />
    : <View style={style} />
}

/** Load over cores, last ten minutes: one thin bar per sample, a line at 100 %. */
function History({ c, values }: { c: Colors; values: (number | null)[] }) {
  return (
    <View style={{ height: 36, flexDirection: 'row', alignItems: 'flex-end', gap: 1, borderBottomWidth: 1, borderColor: c.border }}>
      <View style={{ position: 'absolute', left: 0, right: 0, bottom: 18, borderTopWidth: 1, borderStyle: 'dashed', borderColor: c.foregroundMuted, opacity: 0.5 }} />
      {values.length === 0 ? <Text style={{ color: c.foregroundMuted, fontSize: 11 }}>collecting…</Text> : null}
      {values.map((v, i) => (
        <View key={i} style={{ flex: 1, maxWidth: 6, height: v == null ? 1 : pct(v, 2), backgroundColor: demandColor(c, v), opacity: 0.85 }} />
      ))}
    </View>
  )
}

function Machine({ c, name, demand, sub, cells, history, down, pick }: {
  c: Colors; name: string; demand: number | null; sub: string; cells: ReactNode; history: (number | null)[]; down?: boolean; pick: ReactNode
}) {
  return (
    <Card c={c} flex>
      <View style={{ flexDirection: 'row', alignItems: 'baseline', justifyContent: 'space-between' }}>
        <Text style={{ color: c.foreground, fontSize: 15, fontWeight: '700' }}>{name}</Text>
        <Text style={{ color: down ? c.statusDanger : demandColor(c, demand), fontSize: 26, fontWeight: '700' }}>
          {down ? 'down' : demand == null ? '–' : `${Math.round(demand * 100)}%`}
        </Text>
      </View>
      <View style={{ height: 8, borderRadius: 4, backgroundColor: c.surface2, overflow: 'hidden' }}>
        <View style={{ width: pct(demand ?? 0, 2), height: 8, backgroundColor: demandColor(c, demand) }} />
        <View style={{ position: 'absolute', left: '50%', top: 0, bottom: 0, width: 2, backgroundColor: c.foreground, opacity: 0.6 }} />
      </View>
      <Caption c={c}>{sub}</Caption>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 4 }}>{cells}</View>
      <History c={c} values={history} />
      {pick}
    </Card>
  )
}

function Detail({ c, s, now }: { c: Colors; s: Span; now: number }) {
  const waited = (s.start - s.queued) / 1000
  const ran = (s.end - s.start) / 1000
  const facts = [
    s.state === 'waiting' ? `waiting ${secs((now - s.queued) / 1000)}` : `waited ${secs(waited)}`,
    s.state === 'waiting' ? null : `${s.state === 'running' ? 'running' : 'ran'} ${secs(ran)}`,
    s.where === 'queue' ? null : s.where === 'local' ? 'on this machine' : `on ${s.where}`,
    s.tokens ? `${s.tokens} token${s.tokens > 1 ? 's' : ''}` : null,
    s.code == null ? null : `exit ${s.code}`,
    s.cwd,
  ].filter(Boolean)
  return (
    <View style={{ borderLeftWidth: 3, borderColor: kindColor(s.kind), backgroundColor: c.surface2, borderRadius: 6, padding: 10, gap: 4 }}>
      <Text selectable style={{ color: c.foreground, fontSize: 12, fontFamily: 'Menlo' }}>{s.cmd}</Text>
      <Text style={{ color: s.code ? c.statusDanger : c.foregroundMuted, fontSize: 12 }}>{facts.join(' · ')}</Text>
      {s.note ? <Text style={{ color: c.statusWarning, fontSize: 12 }}>{s.note}</Text> : null}
    </View>
  )
}

/** Fifteen minutes per machine: a dashed stretch for the wait, a bar for the run, packed into rows. */
function Gantt({ c, groups, now, onPick, pick }: { c: Colors; groups: { name: string; spans: Span[] }[]; now: number; onPick: (s: Span) => void; pick: ReactNode }) {
  const from = now - WINDOW
  const x = (t: number) => Math.max(0, Math.min(1, (t - from) / WINDOW))
  return (
    <Card c={c}>
      <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
        <Caption c={c}>LAST 15 MINUTES</Caption>
        <View style={{ flexDirection: 'row', gap: 10 }}>
          {['-10m', '-5m', 'now'].map(t => <Text key={t} style={{ color: c.foregroundMuted, fontSize: 10 }}>{t}</Text>)}
        </View>
      </View>
      {groups.map(g => {
        const rows = packRows(g.spans)
        return (
          <View key={g.name} style={{ gap: 3 }}>
            <Text style={{ color: c.foregroundMuted, fontSize: 11 }}>{g.name}</Text>
            <View style={{ gap: 3, borderLeftWidth: 1, borderRightWidth: 2, borderColor: c.border, borderRightColor: c.accent, paddingVertical: 2 }}>
              {[1 / 3, 2 / 3].map(f => (
                <View key={f} style={{ position: 'absolute', left: `${f * 100}%`, top: 0, bottom: 0, width: 1, backgroundColor: c.border }} />
              ))}
              {rows.length === 0 ? <View style={{ height: 12 }} /> : null}
              {rows.map((row, i) => (
                <View key={i} style={{ height: 12 }}>
                  {row.map((s, j) => {
                    const a = x(s.queued), b = x(s.start), e = Math.max(x(s.end), b + 0.004)
                    return (
                      <Pressable key={j} accessibilityRole="button" accessibilityLabel={s.cmd} onPress={() => onPick(s)}
                        style={{ position: 'absolute', left: `${a * 100}%`, width: `${(e - a) * 100}%`, top: 0, bottom: 0, flexDirection: 'row' }}>
                        {b > a ? <View style={{ flex: b - a, marginVertical: 4, borderTopWidth: 1, borderBottomWidth: 1, borderStyle: 'dashed', borderColor: kindColor(s.kind) }} /> : null}
                        {s.state !== 'waiting' ? (
                          <View style={{ flex: e - b, borderRadius: 3, backgroundColor: kindColor(s.kind),
                            borderWidth: s.code ? 2 : 0, borderColor: c.statusDanger, opacity: s.state === 'running' ? 1 : 0.8 }} />
                        ) : null}
                      </Pressable>
                    )
                  })}
                </View>
              ))}
            </View>
          </View>
        )
      })}
      {pick}
    </Card>
  )
}

function Body({ c, s, compact }: { c: Colors; s: StatusView; compact: boolean }) {
  const [picked, setPicked] = useState<Pick>(null)
  const { mac, remote, spans, history, hour, now } = s
  const toggle = (span: Span, at: string) =>
    setPicked(p => (p && p.at === at && p.span.cmd === span.cmd && p.span.queued === span.queued ? null : { span, at }))
  const pickFor = (at: string) => (picked?.at === at ? <Detail c={c} s={picked.span} now={now} /> : null)

  const running = spans.filter(x => x.state === 'running')
  const waiting = spans.filter(x => x.state === 'waiting').sort((a, b) => a.queued - b.queued)
  const here = running.filter(x => x.where === 'local')
  const node = remote ? running.filter(x => x.where === remote.host) : []

  const macCells = mac ? (
    <>
      {here.map((x, i) => <Cell key={i} c={c} span={x} width={x.tokens ?? 1} onPress={() => toggle(x, 'mac')} />)}
      {Array.from({ length: Math.max(0, mac.tokens - here.reduce((n, x) => n + (x.tokens ?? 1), 0)) }, (_, i) => <Cell key={`f${i}`} c={c} width={1} />)}
    </>
  ) : null
  const nodeCells = remote ? (
    <>
      {node.map((x, i) => <Cell key={i} c={c} span={x} width={1} onPress={() => toggle(x, 'node')} />)}
      {Array.from({ length: Math.max(0, remote.slots - node.length) }, (_, i) => <Cell key={`f${i}`} c={c} width={1} />)}
    </>
  ) : null
  const oldest = waiting[0] ? (now - waiting[0].queued) / 1000 : 0

  return (
    <View style={{ gap: 14 }}>
      {s.error ? <Text style={{ color: c.statusDanger }}>{s.error}</Text> : null}
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 10 }}>
        <Stat c={c} label="RUNNING" value={String(running.length)} />
        <Stat c={c} label="WAITING" value={String(waiting.length)} tone={waiting.length ? c.statusWarning : undefined} />
        <Stat c={c} label="MEDIAN WAIT · 1H" value={hour.medianWait == null ? '–' : secs(hour.medianWait)}
          tone={hour.medianWait != null && hour.medianWait > 300 ? c.statusWarning : undefined} />
        <Stat c={c} label="ON NODE · 1H" value={hour.runs ? `${Math.round((hour.onNode / hour.runs) * 100)}%` : '–'} />
      </View>

      <View style={{ flexDirection: compact ? 'column' : 'row', gap: 10 }}>
        {mac ? (
          <Machine c={c} name="This machine" demand={mac.load == null ? null : mac.load / mac.cores}
            sub={`${mac.used}/${mac.tokens} TOKENS · ${mac.cores} CORES${mac.memFree == null ? '' : ` · ${mac.memFree}% MEM FREE`}`}
            cells={macCells} history={history.map(h => h.mac)} pick={pickFor('mac')} />
        ) : null}
        {remote ? (
          <Machine c={c} name={remote.host} demand={remote.load == null || !remote.cores ? null : remote.load / remote.cores} down={remote.down}
            sub={`${node.length}/${remote.slots} SLOTS${remote.cores ? ` · ${remote.cores} CORES` : ''}`}
            cells={nodeCells} history={history.map(h => h.node)} pick={pickFor('node')} />
        ) : null}
      </View>

      <Card c={c}>
        <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
          <Caption c={c}>QUEUE · {waiting.length}</Caption>
          {waiting.length ? <Caption c={c}>OLDEST {secs(oldest)}</Caption> : null}
        </View>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 4, minHeight: 22 }}>
          {waiting.length === 0 ? <Text style={{ color: c.foregroundMuted, fontSize: 12 }}>empty</Text> : null}
          {waiting.map((x, i) => <Cell key={i} c={c} span={x} width={x.tokens ?? 1} queued onPress={() => toggle(x, 'queue')} />)}
        </View>
        {pickFor('queue')}
      </Card>

      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 12 }}>
        {KINDS.map(k => (
          <View key={k.kind} style={{ flexDirection: 'row', alignItems: 'center', gap: 5 }}>
            <View style={{ width: 10, height: 10, borderRadius: 2, backgroundColor: k.color }} />
            <Text style={{ color: c.foregroundMuted, fontSize: 11 }}>{k.label}</Text>
          </View>
        ))}
      </View>

      <Gantt c={c} now={now} onPick={x => toggle(x, 'gantt')} pick={pickFor('gantt')} groups={[
        { name: 'This machine', spans: spans.filter(x => x.where === 'local') },
        ...(remote ? [{ name: remote.host, spans: spans.filter(x => x.where === remote.host) }] : []),
        { name: 'Queue', spans: waiting },
      ]} />
    </View>
  )
}

export function StatusScreen({ theme, layout }: PluginScreenProps) {
  const q = useStatus()
  const c = theme.colors
  return (
    <ScrollView style={{ flex: 1, backgroundColor: c.surface0 }} contentContainerStyle={{ padding: layout.compact ? 12 : 24 }}>
      {q.data ? <Body c={c} s={q.data} compact={layout.compact} />
        : <Text style={{ color: c.foregroundMuted }}>{q.error ? `Could not load: ${(q.error as Error).message}` : 'Loading…'}</Text>}
    </ScrollView>
  )
}

/** "6/9 · 2/3": tokens in use here and node slots in use; coloured while runs wait. */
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
