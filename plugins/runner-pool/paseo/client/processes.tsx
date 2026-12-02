import { useRpc } from '@getpaseo/plugin/client'
import { Icon, TextInput } from '@getpaseo/plugin/client/ui'
import { keepPreviousData, useMutation, useQuery } from '@tanstack/react-query'
import { type ReactNode, useCallback, useEffect, useRef, useState } from 'react'
import { type GestureResponderEvent, Platform, Pressable, ScrollView, Text, View } from 'react-native'
import {
  type Group, type MachineId, type Proc, procExplainRpc, procListRpc, procReapRpc, procSignalRpc, type SignalOutput,
  type SortKey, type Verdict, agentSlots,
} from '../shared/processes'
import { type Ctx, dur, KIND_ICON, fmtBytes, kindColor, level, luminance, NUM, PALETTE, Panel, Segmented, Tip, Title, toneColor, Why } from './kit'
import type { TabProps } from './tabs'

const PAGE = 50
const ARM_MS = 6_000

// react-native-web adds `hovered` to the Pressable state; native types leave it out.
const hov = (st: object) => !!(st as { hovered?: boolean }).hovered

type P = Ctx & { slot: Map<string, number> }

/** Runs wear their kind's colour (as the overview does), leftovers the warning colour, agents their slot; the rest stay grey. */
function colorOf(x: P, g: Pick<Group, 'id' | 'kind' | 'runKind'>): { color: string; opacity: number } {
  if (g.kind === 'run') return { color: kindColor(x, g.runKind ?? 'other'), opacity: 1 }
  if (g.kind === 'leftover') return { color: x.c.statusWarning, opacity: 1 }
  if (g.kind === 'agent') return { color: PALETTE[x.slot.get(g.id) ?? 0][x.dark ? 1 : 0], opacity: 1 }
  return { color: x.c.foregroundMuted, opacity: g.kind === 'paseo' ? 0.85 : g.kind === 'os' ? 0.5 : 0.28 }
}

function nameOf(x: P, g: Group | undefined): string {
  if (!g) return ''
  const kind = x.t(`kind.${g.runKind ?? 'other'}`)
  if (g.kind === 'agent') return g.label ? x.t('procs.g.agent', { title: g.label }) : x.t('procs.g.agentNoTitle', { id: g.id.slice(6, 14) })
  if (g.kind === 'run' || g.kind === 'leftover') return x.t(`procs.g.${g.kind}`, { kind, project: g.label })
  return x.t(`procs.g.${g.kind}`, { label: g.label })
}

const pctText = (v: number | null) => (v == null ? '–' : `${v >= 10 ? Math.round(v) : v.toFixed(1)}%`)
const cores = (v: number) => (v >= 10 ? String(Math.round(v)) : v.toFixed(1))

function Swatch({ x, g, size = 10 }: { x: P; g: Group | undefined; size?: number }) {
  const s = g ? colorOf(x, g) : { color: x.c.border, opacity: 1 }
  if (g?.kind === 'run' || g?.kind === 'leftover') {
    return <Icon name={g.kind === 'leftover' ? 'TriangleAlert' : KIND_ICON[g.runKind ?? 'other']} size={size + 3} color={s.color} />
  }
  return <View style={{ width: size, height: size, borderRadius: 3, backgroundColor: s.color, opacity: s.opacity }} />
}

function GroupTip({ x, g }: { x: P; g: Group }) {
  return (
    <>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
        <Swatch x={x} g={g} />
        <Text numberOfLines={2} style={{ flex: 1, color: x.c.foreground, fontSize: 13, fontWeight: '600' }}>{nameOf(x, g)}</Text>
      </View>
      {g.detail && g.kind !== 'agent' ? <Text style={{ color: x.c.foregroundMuted, fontSize: 12 }}>{x.t('procs.by', { agent: g.detail })}</Text> : null}
      <Text style={{ color: x.c.foregroundMuted, fontSize: 12, ...NUM }}>{x.t('procs.tip', { cores: cores(g.cores), mem: fmtBytes(g.rss), n: g.count })}</Text>
      {g.top.map(p => (
        <View key={p.pid} style={{ flexDirection: 'row', gap: 8 }}>
          <Text numberOfLines={1} style={{ flex: 1, color: x.c.foreground, fontSize: 12 }}>{p.name}</Text>
          <Text style={{ color: x.c.foregroundMuted, fontSize: 12, ...NUM }}>{pctText(p.cpu)} · {fmtBytes(p.rss)}</Text>
        </View>
      ))}
    </>
  )
}

/** One whole (the machine's cores or memory) split by who uses it; free capacity is the bare track. */
function StackBar({ x, label, value, why, groups, of, total, picked, onPick }: {
  x: P; label: string; value: string; why?: string; groups: Group[]; of: (g: Group) => number; total: number
  picked: string | null; onPick: (id: string) => void
}) {
  const whole = Math.max(total, groups.reduce((n, g) => n + of(g), 0)) || 1
  const shown = groups.filter(g => of(g) / whole >= 0.004)
  return (
    <View style={{ gap: 8 }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
        <Text style={{ color: x.c.foreground, fontSize: 13, fontWeight: '500' }}>{label}</Text>
        <Text style={{ color: x.c.foregroundMuted, fontSize: 12, ...NUM }}>{value}</Text>
        {why ? <Why x={x} text={why} /> : null}
      </View>
      <View style={{ flexDirection: 'row', height: 14, gap: 2, borderRadius: 4, backgroundColor: x.c.surface2 }}>
        {shown.map((g, i) => {
          const s = colorOf(x, g)
          return (
            <Tip key={g.id} x={x} content={<GroupTip x={x} g={g} />} below align={i > shown.length / 2 ? 'right' : 'left'} onPress={() => onPick(g.id)}
              style={{ width: `${(of(g) / whole) * 100}%` }}>
              <View accessibilityLabel={`${nameOf(x, g)} ${label}`} style={{
                height: 14, borderRadius: 4, backgroundColor: s.color,
                opacity: picked && picked !== g.id ? s.opacity * 0.35 : s.opacity,
              }} />
            </Tip>
          )
        })}
      </View>
    </View>
  )
}

/** A two-step button: the first press arms it, the second acts; it disarms itself after a few seconds. */
function ArmButton({ x, label, armed: armedLabel, onConfirm, icon = 'Square' }: { x: P; label: string; armed: string; onConfirm: () => void; icon?: string }) {
  const [armed, setArmed] = useState(false)
  useEffect(() => {
    if (!armed) return
    const id = setTimeout(() => setArmed(false), ARM_MS)
    return () => clearTimeout(id)
  }, [armed])
  return (
    <Pressable accessibilityRole="button" onPress={() => (armed ? (setArmed(false), onConfirm()) : setArmed(true))}
      style={{ flexDirection: 'row', alignItems: 'center', gap: 5, paddingHorizontal: 9, paddingVertical: 4, borderRadius: 7,
        borderWidth: 1, borderColor: armed ? x.c.statusDanger : x.c.border, backgroundColor: armed ? x.c.statusDanger : 'transparent' }}>
      <Icon name={icon} size={12} color={armed ? '#ffffff' : x.c.statusDanger} />
      <Text style={{ color: armed ? '#ffffff' : x.c.statusDanger, fontSize: 12, fontWeight: '500' }}>{armed ? armedLabel : label}</Text>
    </Pressable>
  )
}

function Legend({ x, groups, picked, onPick, onReap, compact }: { x: P; groups: Group[]; compact: boolean; picked: string | null; onPick: (id: string) => void; onReap: (g: Group) => void }) {
  const [all, setAll] = useState(false)
  // Paseo, the OS and the rest always show; the agents and runs that use the most fill the other rows.
  const neutral = groups.filter(g => g.kind === 'paseo' || g.kind === 'os' || g.kind === 'other')
  const shown = all ? groups : [...groups.filter(g => !neutral.includes(g)).slice(0, Math.max(3, 8 - neutral.length)), ...neutral]
  return (
    <View style={{ gap: 2 }}>
      {shown.map(g => (
        <View key={g.id} style={{ gap: 4 }}>
          <Pressable accessibilityRole="button" accessibilityState={{ selected: picked === g.id }} onPress={() => onPick(g.id)}
            style={(st) => ({
              flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 5, paddingHorizontal: 6, borderRadius: 7,
              backgroundColor: picked === g.id || hov(st) ? x.c.surface2 : 'transparent',
            })}>
            <Swatch x={x} g={g} />
            <View style={{ flex: 1, minWidth: 0, flexDirection: compact ? 'column' : 'row', alignItems: compact ? 'flex-start' : 'baseline', gap: compact ? 1 : 6 }}>
              <View style={{ maxWidth: '100%', flexDirection: 'row', alignItems: 'center', gap: 4 }}>
                <Text numberOfLines={1} style={{ flexShrink: 1, color: x.c.foreground, fontSize: 13 }}>{nameOf(x, g)}</Text>
                {g.kind === 'leftover' ? <Why x={x} text={x.t('procs.why.leftover')} /> : null}
              </View>
              {g.detail && g.kind !== 'agent' ? <Text numberOfLines={1} style={{ flexShrink: 2, color: x.c.foregroundMuted, fontSize: 12 }}>{x.t('procs.by', { agent: g.detail })}</Text> : null}
              {compact ? <Text style={{ color: x.c.foregroundMuted, fontSize: 12, ...NUM }}>{[x.t('procs.cores', { n: cores(g.cores) }), fmtBytes(g.rss), x.t('procs.nProcs', { n: g.count })].join(' · ')}</Text> : null}
            </View>
            {compact ? null : (
              <>
                <Text style={{ width: 76, textAlign: 'right', color: x.c.foreground, fontSize: 12, ...NUM }}>{x.t('procs.cores', { n: cores(g.cores) })}</Text>
                <Text style={{ width: 64, textAlign: 'right', color: x.c.foreground, fontSize: 12, ...NUM }}>{fmtBytes(g.rss)}</Text>
                <Text style={{ width: 28, textAlign: 'right', color: x.c.foregroundMuted, fontSize: 12, ...NUM }}>{g.count}</Text>
              </>
            )}
          </Pressable>
          {g.kind === 'leftover' && g.targets.length ? (
            <View style={{ flexDirection: 'row', marginLeft: 32, marginBottom: 4 }}>
              <ArmButton x={x} label={x.t('procs.reap', { n: g.targets.length })} armed={x.t('procs.reapConfirm', { n: g.targets.length })} onConfirm={() => onReap(g)} />
            </View>
          ) : null}
        </View>
      ))}
      {groups.length > shown.length || all ? (
        <Pressable accessibilityRole="button" onPress={() => setAll(a => !a)} style={{ paddingVertical: 5, paddingHorizontal: 6 }}>
          <Text style={{ color: x.c.foregroundMuted, fontSize: 12 }}>{all ? x.t('procs.fewer') : x.t('procs.allGroups', { n: groups.length })}</Text>
        </Pressable>
      ) : null}
    </View>
  )
}

function Chip({ x, on, label, g, onPress }: { x: P; on: boolean; label: string; g?: Group; onPress: () => void }) {
  return (
    <Pressable accessibilityRole="button" accessibilityState={{ selected: on }} onPress={onPress}
      style={{ flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 10, paddingVertical: 4, borderRadius: 999,
        borderWidth: 1, borderColor: on ? x.c.foregroundMuted : x.c.border, backgroundColor: on ? x.c.surface2 : 'transparent' }}>
      {g ? <Swatch x={x} g={g} size={8} /> : null}
      <Text numberOfLines={1} style={{ maxWidth: 200, color: on ? x.c.foreground : x.c.foregroundMuted, fontSize: 12 }}>{label}</Text>
    </Pressable>
  )
}

const COLS: { key: SortKey; width?: number; flex?: number; right?: boolean }[] = [
  { key: 'name', flex: 2 }, { key: 'group', flex: 1.4 }, { key: 'cpu', width: 64, right: true },
  { key: 'avg', width: 70, right: true }, { key: 'rss', width: 76, right: true }, { key: 'elapsed', width: 76, right: true },
]

function Header({ x, sort, onSort }: { x: P; sort: { key: SortKey; desc: boolean }; onSort: (k: SortKey) => void }) {
  return (
    <View style={{ flexDirection: 'row', gap: 12, paddingHorizontal: 8, paddingBottom: 6, borderBottomWidth: 1, borderColor: x.c.border }}>
      {COLS.map(col => {
        const on = sort.key === col.key
        return (
          <Pressable key={col.key} accessibilityRole="button" accessibilityLabel={x.t(`procs.col.${col.key}`)} onPress={() => onSort(col.key)}
            style={{ width: col.width, flex: col.flex, flexDirection: 'row', alignItems: 'center', gap: 3, justifyContent: col.right ? 'flex-end' : 'flex-start' }}>
            <Text style={{ color: on ? x.c.foreground : x.c.foregroundMuted, fontSize: 12, fontWeight: on ? '600' : '400' }}>{x.t(`procs.col.${col.key}`)}</Text>
            {col.key === 'avg' ? <Why x={x} text={x.t('procs.why.avg')} below /> : null}
            {on ? <Icon name={sort.desc ? 'ArrowDown' : 'ArrowUp'} size={12} color={x.c.foreground} /> : null}
          </Pressable>
        )
      })}
    </View>
  )
}

/** Press, long press or (on web) right-click opens the row's menu at the pointer. */
function menuTriggers(open: (px: number, py: number) => void) {
  const fromEvent = (e: GestureResponderEvent) => open(e.nativeEvent.pageX, e.nativeEvent.pageY)
  const web = Platform.OS === 'web'
    ? { onContextMenu: (e: { preventDefault?: () => void; pageX?: number; pageY?: number }) => { e.preventDefault?.(); open(e.pageX ?? 0, e.pageY ?? 0) } }
    : {}
  return { onPress: fromEvent, onLongPress: fromEvent, ...(web as object) }
}

function Row({ x, p, g, compact, active, onMenu }: { x: P; p: Proc; g: Group | undefined; compact: boolean; active: boolean; onMenu: (p: Proc, px: number, py: number) => void }) {
  const cpuTone = level(p.cpu, 50, 80)
  const cpu = (
    <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'flex-end', gap: 5 }}>
      {cpuTone !== 'good' ? <View style={{ width: 6, height: 6, borderRadius: 3, backgroundColor: toneColor(x.c, cpuTone) }} /> : null}
      <Text style={{ color: x.c.foreground, fontSize: 13, ...NUM }}>{pctText(p.cpu)}</Text>
    </View>
  )
  const name = (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 5 }}>
      {p.guard ? <Tip x={x} content={x.t(`procs.guard.${p.guard}`)}><Icon name="Lock" size={12} color={x.c.foregroundMuted} /></Tip> : null}
      <Text numberOfLines={1} style={{ flexShrink: 1, color: x.c.foreground, fontSize: 13, fontWeight: '500' }}>{p.name}</Text>
      <Text style={{ color: x.c.foregroundMuted, fontSize: 11, ...NUM }}>{p.pid}</Text>
    </View>
  )
  const groupCell = (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
      <Swatch x={x} g={g} size={8} />
      <Text numberOfLines={1} style={{ flexShrink: 1, color: x.c.foregroundMuted, fontSize: 12 }}>{nameOf(x, g)}</Text>
    </View>
  )
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={`${p.name} ${p.pid}`} {...menuTriggers((px, py) => onMenu(p, px, py))}
      style={(st) => ({
        paddingHorizontal: 8, paddingVertical: compact ? 8 : 6, borderRadius: 7, opacity: p.guard ? 0.55 : 1,
        backgroundColor: active || hov(st) ? x.c.surface2 : 'transparent',
      })}>
      {compact ? (
        <View style={{ gap: 3 }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}><View style={{ flex: 1 }}>{name}</View>{cpu}</View>
          {groupCell}
          <Text style={{ color: x.c.foregroundMuted, fontSize: 12, ...NUM }}>
            {[fmtBytes(p.rss), dur(x, p.elapsed), `${x.t('procs.col.avg')} ${pctText(p.avg)}`].join(' · ')}
          </Text>
        </View>
      ) : (
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
          <View style={{ flex: 2, gap: 1 }}>
            {name}
            <Text numberOfLines={1} style={{ color: x.c.foregroundMuted, fontSize: 11, fontFamily: 'Menlo' }}>{p.args}</Text>
          </View>
          <View style={{ flex: 1.4 }}>{groupCell}</View>
          <View style={{ width: 64 }}>{cpu}</View>
          <Text style={{ width: 70, textAlign: 'right', color: x.c.foregroundMuted, fontSize: 13, ...NUM }}>{pctText(p.avg)}</Text>
          <Text style={{ width: 76, textAlign: 'right', color: x.c.foreground, fontSize: 13, ...NUM }}>{fmtBytes(p.rss)}</Text>
          <Text style={{ width: 76, textAlign: 'right', color: x.c.foregroundMuted, fontSize: 13, ...NUM }}>{dur(x, p.elapsed)}</Text>
        </View>
      )}
    </Pressable>
  )
}

interface Menu { p: Proc; left: number; top: number; ask: 'TERM' | 'KILL' | null }
const MENU_W = 260

function MenuItem({ x, label, danger, disabled, onPress }: { x: P; label: string; danger?: boolean; disabled?: boolean; onPress: () => void }) {
  return (
    <Pressable accessibilityRole="menuitem" disabled={disabled} onPress={onPress}
      style={(st) => ({ paddingHorizontal: 12, paddingVertical: 8, marginHorizontal: 4, borderRadius: 7,
        opacity: disabled ? 0.45 : 1, backgroundColor: hov(st) && !disabled ? x.c.surface2 : 'transparent' })}>
      <Text style={{ color: danger ? x.c.statusDanger : x.c.foreground, fontSize: 13 }}>{label}</Text>
    </Pressable>
  )
}

function RowMenu({ x, m, termed, onClose, onAsk, onExplain, onSignal }: {
  x: P; m: Menu; termed: boolean; onClose: () => void; onAsk: (s: 'TERM' | 'KILL' | null) => void; onExplain: () => void; onSignal: (s: 'TERM' | 'KILL') => void
}) {
  useEffect(() => {
    if (!m.ask) return
    const id = setTimeout(onClose, ARM_MS) // an armed confirm does not wait forever
    return () => clearTimeout(id)
  }, [m.ask, onClose])
  return (
    <>
      <Pressable accessibilityRole="button" accessibilityLabel={x.t('procs.menu.cancel')} onPress={onClose}
        style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, zIndex: 90 }} />
      <View accessibilityRole="menu" style={{
        position: 'absolute', left: m.left, top: m.top, width: MENU_W, zIndex: 100, paddingVertical: 6, gap: 1,
        backgroundColor: x.c.surface1, borderColor: x.c.border, borderWidth: 1, borderRadius: 10, boxShadow: '0 10px 28px rgba(0,0,0,0.32)',
      }}>
        <Text numberOfLines={2} style={{ paddingHorizontal: 16, paddingVertical: 6, color: x.c.foregroundMuted, fontSize: 12 }}>
          {m.ask ? x.t(m.ask === 'KILL' ? 'procs.menu.askKill' : 'procs.menu.askTerm', { name: m.p.name, pid: m.p.pid }) : `${m.p.name} · ${m.p.pid}`}
        </Text>
        {m.ask ? (
          <>
            <MenuItem x={x} danger label={x.t(m.ask === 'KILL' ? 'procs.menu.confirmKill' : 'procs.menu.confirmTerm')} onPress={() => onSignal(m.ask!)} />
            <MenuItem x={x} label={x.t('procs.menu.cancel')} onPress={() => onAsk(null)} />
          </>
        ) : (
          <>
            <MenuItem x={x} label={x.t('procs.menu.what')} onPress={onExplain} />
            <MenuItem x={x} danger label={x.t('procs.menu.term')} disabled={!!m.p.guard} onPress={() => onAsk('TERM')} />
            {termed ? <MenuItem x={x} danger label={x.t('procs.menu.kill')} disabled={!!m.p.guard} onPress={() => onAsk('KILL')} /> : null}
            {m.p.guard ? <Text style={{ paddingHorizontal: 16, paddingVertical: 6, color: x.c.foregroundMuted, fontSize: 12 }}>{x.t(`procs.guard.${m.p.guard}`)}</Text> : null}
          </>
        )}
      </View>
    </>
  )
}

const CONCERN_TONE = { none: 'good', watch: 'warn', act: 'bad' } as const

/** The answer to "What is this?": how worried to be, one headline, the evidence, and what to do. */
function VerdictCard({ x, v, onDismiss }: { x: P; v: Verdict; onDismiss: () => void }) {
  const mem = fmtBytes(v.rss)
  const kind = x.t(`kind.${v.runKind ?? 'other'}`)
  const head = !v.found ? x.t('procs.head.gone', { pid: v.pid }) : x.t(`procs.head.${v.kind === 'leftover' ? 'leftover' : v.state}`, { name: v.name, mem })
  const facts: string[] = []
  if (v.found) {
    if (v.kind === 'agent') facts.push(x.t('procs.own.agent', { owner: v.owner ?? '?' }))
    else if (v.kind === 'run' || v.kind === 'leftover') facts.push(x.t(`procs.own.${v.kind}`, { kind, project: v.owner ?? '?' }))
    else facts.push(x.t(`procs.own.${v.kind}`))
    if (v.kind === 'run' && v.detail) facts.push(x.t('procs.own.by', { agent: v.detail }))
    if (v.leftTree) facts.push(x.t('procs.own.leftTree'))
    if (v.parent) facts.push(x.t('procs.own.parent', { parent: v.parent }))
    if (v.children) facts.push(x.t('procs.own.children', { n: v.children }))
    facts.push(x.t('procs.own.now', { cpu: pctText(v.cpu), mem, avg: pctText(v.avg), d: dur(x, v.elapsed) }))
    if (v.ceiling != null) facts.push(x.t('procs.own.ceiling', { d: dur(x, v.ceiling) }))
    if (v.guard) facts.push(x.t(`procs.guard.${v.guard}`))
  }
  const advice = v.kind === 'leftover' ? x.t('procs.advice.leftover') : v.leftTree && v.concern === 'act' ? x.t('procs.advice.leftTree')
    : v.concern === 'watch' ? x.t('procs.advice.watch') : null
  const tone = CONCERN_TONE[v.concern]
  return (
    <View style={{ gap: 10, padding: 14, borderRadius: 10, borderWidth: 1, borderColor: x.c.border, backgroundColor: x.c.surface2 }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
        <View style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: toneColor(x.c, tone) }} />
        <Text style={{ flex: 1, color: x.c.foregroundMuted, fontSize: 12 }}>{x.t(`procs.concern.${v.concern}`)}</Text>
        <Pressable accessibilityRole="button" onPress={onDismiss} style={{ flexDirection: 'row', alignItems: 'center', gap: 4, padding: 2 }}>
          <Icon name="X" size={13} color={x.c.foregroundMuted} />
          <Text style={{ color: x.c.foregroundMuted, fontSize: 12 }}>{x.t('procs.dismiss')}</Text>
        </Pressable>
      </View>
      <Text style={{ color: x.c.foreground, fontSize: 14, fontWeight: '600' }}>{head}</Text>
      <View style={{ gap: 3 }}>
        {facts.map((f, i) => <Text key={i} style={{ color: x.c.foreground, fontSize: 13, lineHeight: 19, ...NUM }}>{f}</Text>)}
      </View>
      {advice ? (
        <View style={{ flexDirection: 'row', gap: 6, alignItems: 'center' }}>
          <Icon name="ArrowRight" size={13} color={toneColor(x.c, tone)} />
          <Text style={{ flex: 1, color: x.c.foreground, fontSize: 13, fontWeight: '500' }}>{advice}</Text>
        </View>
      ) : null}
      {v.args ? <Text numberOfLines={3} selectable style={{ color: x.c.foregroundMuted, fontSize: 11, fontFamily: 'Menlo' }}>{v.args}</Text> : null}
    </View>
  )
}

function Notice({ x, tone, text, onDismiss }: { x: P; tone: 'good' | 'warn' | 'bad'; text: string; onDismiss: () => void }) {
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 12, paddingVertical: 8, borderRadius: 8, backgroundColor: x.c.surface2 }}>
      <Icon name={tone === 'good' ? 'CircleCheck' : tone === 'warn' ? 'TriangleAlert' : 'OctagonX'} size={14} color={toneColor(x.c, tone)} />
      <Text style={{ flex: 1, color: x.c.foreground, fontSize: 13 }}>{text}</Text>
      <Pressable accessibilityRole="button" accessibilityLabel={x.t('procs.dismiss')} onPress={onDismiss} style={{ padding: 2 }}>
        <Icon name="X" size={14} color={x.c.foregroundMuted} />
      </Pressable>
    </View>
  )
}

function outcomeText(x: P, p: Proc, sig: 'TERM' | 'KILL', r: SignalOutput): { tone: 'good' | 'warn' | 'bad'; text: string } {
  const a = { pid: p.pid, name: p.name }
  switch (r.outcome) {
    case 'exited': return { tone: 'good', text: x.t('procs.out.exited', a) }
    case 'still-running': return { tone: 'warn', text: x.t(sig === 'KILL' ? 'procs.out.stillKill' : 'procs.out.still', a) }
    case 'gone': return { tone: 'good', text: x.t('procs.out.gone', a) }
    case 'changed': return { tone: 'warn', text: x.t('procs.out.changed', a) }
    case 'protected': return { tone: 'bad', text: x.t('procs.out.protected', { why: x.t(`procs.guard.${r.guard ?? 'paseo'}`) }) }
    case 'needs-term': return { tone: 'warn', text: x.t('procs.out.needsTerm') }
    default: return { tone: 'bad', text: x.t('procs.out.failed', { msg: r.error ?? '' }) }
  }
}

export function ProcessesTab({ c, t, compact }: TabProps) {
  const [machine, setMachine] = useState<MachineId>('mac')
  const [sort, setSort] = useState<{ key: SortKey; desc: boolean }>({ key: 'cpu', desc: true })
  const [text, setText] = useState('')
  const [query, setQuery] = useState('')
  const [group, setGroup] = useState<string | null>(null)
  const [limit, setLimit] = useState(PAGE)
  const [paused, setPaused] = useState(false)
  const [menu, setMenu] = useState<Menu | null>(null)
  const [verdict, setVerdict] = useState<Verdict | null>(null)
  const [notice, setNotice] = useState<{ tone: 'good' | 'warn' | 'bad'; text: string } | null>(null)
  const [termed, setTermed] = useState<Set<string>>(new Set())
  const [width, setWidth] = useState(0)
  const root = useRef<View>(null)

  useEffect(() => { // each read of a node is an ssh round trip, so typing waits for a pause
    const id = setTimeout(() => { setQuery(text); setLimit(PAGE) }, 300)
    return () => clearTimeout(id)
  }, [text])
  const list = useRpc(procListRpc)
  const signal = useRpc(procSignalRpc)
  const reap = useRpc(procReapRpc)
  const explain = useRpc(procExplainRpc)
  const q = useQuery({
    queryKey: ['runner-pool', 'procs', machine, sort, query, group, limit],
    queryFn: () => list({ machine, sort, query, group, limit }),
    refetchInterval: paused || menu ? false : 5_000,
    placeholderData: keepPreviousData,
  })
  const d = q.data?.machine === machine ? q.data : undefined
  const nodes = q.data?.nodes ?? []
  useEffect(() => { // a node taken out of the node file
    if (machine !== 'mac' && q.data && !q.data.nodes.includes(machine)) setMachine('mac')
  }, [machine, q.data])
  const x: P = { c, t, dark: luminance(c.surface0) < 0.2, now: Date.now(), slot: agentSlots(d?.groups ?? [], PALETTE.length) }
  const byId = new Map(d?.groups.map(g => [g.id, g]) ?? [])

  const explainM = useMutation({ mutationFn: (p: Proc) => explain({ machine, pid: p.pid }), onSuccess: v => setVerdict(v) })
  const signalM = useMutation({
    mutationFn: ({ p, sig }: { p: Proc; sig: 'TERM' | 'KILL' }) => signal({ machine, pid: p.pid, started: p.started, args: p.args, signal: sig }),
    onSuccess: (r, { p, sig }) => {
      setNotice(outcomeText(x, p, sig, r))
      if (r.outcome === 'still-running' && sig === 'TERM') setTermed(s => new Set(s).add(`${machine}:${p.pid}:${p.started}`))
      void q.refetch()
    },
    onError: e => setNotice({ tone: 'bad', text: t('procs.out.failed', { msg: (e as Error).message }) }),
  })
  const reapM = useMutation({
    mutationFn: (g: Group) => reap({ machine, targets: g.targets }),
    onSuccess: r => { setNotice({ tone: r.still ? 'warn' : 'good', text: t('procs.out.reaped', r) }); void q.refetch() },
    onError: e => setNotice({ tone: 'bad', text: t('procs.out.failed', { msg: (e as Error).message }) }),
  })

  const pick = (id: string) => { setGroup(g => (g === id ? null : id)); setLimit(PAGE) }
  const sortBy = (key: SortKey) => setSort(s => (s.key === key ? { key, desc: !s.desc } : { key, desc: key !== 'name' && key !== 'group' }))
  const openMenu = (p: Proc, px: number, py: number) => {
    const place = (ox: number, oy: number) =>
      setMenu({ p, ask: null, left: Math.max(8, Math.min(px - ox, width - MENU_W - 8)), top: py - oy + 4 })
    if (root.current?.measureInWindow) root.current.measureInWindow((ox, oy) => place(ox, oy))
    else place(0, 0)
  }
  const closeMenu = useCallback(() => setMenu(null), [])

  const head: ReactNode = (
    <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 10 }}>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ flexGrow: 0, maxWidth: '100%' }}>
        <Segmented x={x} value={machine} onChange={m => { setMachine(m); setGroup(null); setVerdict(null); setLimit(PAGE) }}
          options={[{ value: 'mac', label: t('procs.mac'), icon: 'Monitor' }, ...nodes.map(h => ({ value: h, label: h, icon: 'Server' }))]} />
      </ScrollView>
      <Pressable accessibilityRole="button" onPress={() => setPaused(p => !p)}
        style={{ flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 10, paddingVertical: 5, borderRadius: 8, borderWidth: 1, borderColor: c.border }}>
        <Icon name={paused ? 'Play' : 'Pause'} size={13} color={c.foregroundMuted} />
        <Text style={{ color: c.foregroundMuted, fontSize: 12 }}>{t(paused ? 'live.resume' : 'live.pause')}</Text>
      </Pressable>
      {!paused && !menu ? (
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
          <View style={{ width: 7, height: 7, borderRadius: 4, backgroundColor: c.statusSuccess }} />
          <Text style={{ color: c.foregroundMuted, fontSize: 12 }}>{t('live.on')}</Text>
        </View>
      ) : null}
    </View>
  )

  const chips = (d?.groups ?? []).filter(g => g.cores >= 0.01 || g.kind === 'leftover' || g.kind === 'run').slice(0, 10)

  return (
    <View ref={root} collapsable={false} onLayout={e => setWidth(e.nativeEvent.layout.width)}
      style={{ gap: 20, maxWidth: 1180, width: '100%', alignSelf: 'center' }}>
      {head}
      {!d ? (
        <Text style={{ color: c.foregroundMuted }}>{q.error ? t('error', { msg: (q.error as Error).message }) : t('loading')}</Text>
      ) : d.error ? (
        <Notice x={x} tone="bad" text={t('procs.offline', { host: d.host || t('procs.node'), msg: d.error })} onDismiss={() => void q.refetch()} />
      ) : (
        <>
          <Panel x={x} icon="Users" title={<><Title x={x}>{t('procs.who')}</Title><Why x={x} text={t('procs.why.who')} /></>}>
            <View style={{ flexDirection: compact ? 'column' : 'row', gap: compact ? 14 : 24, zIndex: 10 }}>
              <View style={{ flex: 1, zIndex: 2 }}>
                <StackBar x={x} label={t('procs.cpu')} groups={d.groups} of={g => g.cores} total={d.cores ?? 0} picked={group} onPick={pick}
                  value={t('procs.cpuOf', { used: cores(d.groups.reduce((n, g) => n + g.cores, 0)), total: d.cores ?? '?' })} />
              </View>
              <View style={{ flex: 1, zIndex: 1 }}>
                <StackBar x={x} label={t('procs.mem')} groups={d.groups} of={g => g.rss} total={d.memTotal ?? 0} picked={group} onPick={pick}
                  value={t('procs.memOf', { used: fmtBytes(d.groups.reduce((n, g) => n + g.rss, 0)), total: d.memTotal ? fmtBytes(d.memTotal) : '?' })} />
              </View>
            </View>
            <Legend x={x} compact={compact} groups={d.groups} picked={group} onPick={pick} onReap={g => reapM.mutate(g)} />
            {d.notes.map(n => <Text key={n} style={{ color: c.foregroundMuted, fontSize: 12 }}>{t('procs.note', { msg: n })}</Text>)}
          </Panel>

          {verdict ? <VerdictCard x={x} v={verdict} onDismiss={() => setVerdict(null)} /> : null}
          {explainM.isPending ? <Text style={{ color: c.foregroundMuted, fontSize: 12 }}>{t('procs.explaining')}</Text> : null}
          {notice ? <Notice x={x} tone={notice.tone} text={notice.text} onDismiss={() => setNotice(null)} /> : null}

          <Panel x={x} icon="ListTree" title={<Title x={x}>{t('procs.table')}</Title>}
            right={<Text style={{ color: c.foregroundMuted, fontSize: 12, ...NUM }}>{t('procs.count', { shown: d.procs.length, matched: d.matched })}</Text>}>
            <View style={{ gap: 10 }}>
              <TextInput value={text} onChangeText={setText} placeholder={t('procs.search')} placeholderTextColor={c.foregroundMuted}
                accessibilityLabel={t('procs.search')}
                style={{ color: c.foreground, fontSize: 13, paddingHorizontal: 10, paddingVertical: 7, borderRadius: 8, borderWidth: 1, borderColor: c.border, backgroundColor: c.surface0 }} />
              <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 6 }}>
                <Chip x={x} on={!group} label={t('procs.all')} onPress={() => setGroup(null)} />
                {chips.map(g => <Chip key={g.id} x={x} on={group === g.id} g={g} label={nameOf(x, g)} onPress={() => pick(g.id)} />)}
                {group && !chips.some(g => g.id === group) && byId.get(group) ? <Chip x={x} on g={byId.get(group)} label={nameOf(x, byId.get(group))} onPress={() => setGroup(null)} /> : null}
              </ScrollView>
              {compact ? (
                <Segmented x={x} value={sort.key} onChange={k => sortBy(k)}
                  options={(['cpu', 'rss', 'elapsed', 'name'] as const).map(k => ({ value: k, label: t(`procs.col.${k}`), icon: sort.key === k ? (sort.desc ? 'ArrowDown' : 'ArrowUp') : undefined }))} />
              ) : null}
            </View>
            <View style={{ gap: 2 }}>
              {compact ? null : <Header x={x} sort={sort} onSort={sortBy} />}
              {d.procs.length === 0 ? <Text style={{ color: c.foregroundMuted, fontSize: 13, padding: 8 }}>{t('procs.empty')}</Text> : null}
              {d.procs.map(p => (
                <Row key={`${p.pid}:${p.started}`} x={x} p={p} g={byId.get(p.group)} compact={compact} active={menu?.p.pid === p.pid} onMenu={openMenu} />
              ))}
              {d.matched > d.procs.length ? (
                <Pressable accessibilityRole="button" onPress={() => setLimit(l => l + PAGE)} style={{ alignSelf: 'flex-start', paddingVertical: 8, paddingHorizontal: 8 }}>
                  <Text style={{ color: c.foreground, fontSize: 13, fontWeight: '500' }}>{t('procs.more', { n: Math.min(PAGE, d.matched - d.procs.length) })}</Text>
                </Pressable>
              ) : null}
            </View>
          </Panel>
        </>
      )}
      {menu ? (
        <RowMenu x={x} m={menu} termed={termed.has(`${machine}:${menu.p.pid}:${menu.p.started}`)} onClose={closeMenu}
          onAsk={ask => setMenu(m => (m ? { ...m, ask } : m))}
          onExplain={() => { const p = menu.p; closeMenu(); setVerdict(null); explainM.mutate(p) }}
          onSignal={sig => { const p = menu.p; closeMenu(); signalM.mutate({ p, sig }) }} />
      ) : null}
    </View>
  )
}
