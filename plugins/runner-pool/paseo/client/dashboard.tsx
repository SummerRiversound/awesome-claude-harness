import { copyText, Icon } from '@getpaseo/plugin/client/ui'
import { Fragment, type ReactNode, useState } from 'react'
import { Pressable, Text, View } from 'react-native'
import { columnsOf, type Machine, type MetricsView, type Range } from '../shared/metrics'
import type { NodeState, Span, StatusView } from '../shared/status'
import { packRows, pct, situation } from '../shared/view'
import {
  Chart, type Colors, ContextMenu, ctxOf, etaText, type Ctx, KINDS, type MenuItem, Meter, NUM, PALETTE, Panel, Pill, type Point, pointOf, RunTip, type T, TONE_ICON, Tip, type Tone, Title, Why, KindBadge,
  dur, inkOn, kindColor, KIND_ICON, level, ProgressStrip, project, Segmented, toneColor,
} from './kit'

/** Opens the run's context menu at a point. */
type OnMenu = (s: Span, at: Point) => void

/** A run's tooltip, with the menu hint when it has one. */
const LiveTip = ({ x, s }: { x: Ctx; s: Span }) => (
  <>
    <RunTip x={x} s={s} />
    {s.pid != null ? <Text style={{ color: x.c.foregroundMuted, fontSize: 11 }}>{x.t('menu.hint')}</Text> : null}
  </>
)
import { MachineMetrics } from './machines'
import { Setup } from './setup'

const WINDOW = 15 * 60_000
const GAP = 16
const CARD = 260

/** One bar split into slots: each run fills as many as it holds, with its icon and name (`dense`: icon only, thinner). */
function Slots({ x, total, runs, width, label, why, onMenu, dense }: {
  x: Ctx; total: number; runs: Span[]; width: (s: Span) => number; label: string; why: string; onMenu: OnMenu; dense?: boolean
}) {
  const used = runs.reduce((n, s) => n + width(s), 0)
  const h = dense ? 24 : 32
  return (
    <View style={{ gap: dense ? 6 : 8 }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
        <Text style={{ color: x.c.foregroundMuted, fontSize: 12, ...NUM }}>{label}</Text>
        {dense ? null : <Why x={x} text={why} />}
      </View>
      <View style={{ flexDirection: 'row', gap: 3 }}>
        {runs.map((s, i) => {
          const bg = kindColor(x, s.kind)
          return (
            <Tip key={i} x={x} content={<LiveTip x={x} s={s} />} style={{ flex: width(s) }} onMenu={at => onMenu(s, at)}>
              <View style={{ height: h, borderRadius: dense ? 6 : 7, backgroundColor: bg, flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: dense ? 6 : 8, overflow: 'hidden' }}>
                <Icon name={KIND_ICON[s.kind]} size={dense ? 13 : 14} color={inkOn(bg)} />
                {!dense && (width(s) > 1 || total <= 4) ? <Text numberOfLines={1} style={{ flex: 1, color: inkOn(bg), fontSize: 12, fontWeight: '600' }}>{x.t(`kind.${s.kind}`)}</Text> : null}
                {!dense && width(s) > 1 && s.eta && !s.eta.over ? <Text numberOfLines={1} style={{ color: inkOn(bg), fontSize: 11, opacity: 0.85, ...NUM }}>{dur(x, s.eta.hi)}</Text> : null}
                <ProgressStrip s={s} ink={inkOn(bg)} />
              </View>
            </Tip>
          )
        })}
        {Array.from({ length: Math.max(0, total - used) }, (_, i) => (
          <Tip key={`f${i}`} x={x} content={x.t('slots.empty')} style={{ flex: 1 }}>
            <View style={{ height: h, borderRadius: dense ? 6 : 7, backgroundColor: x.c.surface2 }} />
          </Tip>
        ))}
      </View>
    </View>
  )
}

function Queue({ x, waiting, compact, onMenu }: { x: Ctx; waiting: Span[]; compact: boolean; onMenu: OnMenu }) {
  const shown = waiting.slice(0, 8)
  const max = Math.max(60, ...shown.map(s => (x.now - s.queued) / 1000))
  return (
    <Panel x={x} icon="ListOrdered"
      title={<><Title x={x}>{x.t('queue.title')}</Title><Why x={x} text={x.t('why.queue')} /></>}
      right={waiting.length ? <Pill x={x} tone="warn" label={String(waiting.length)} /> : null}>
      {waiting.length === 0 ? <Text style={{ color: x.c.foregroundMuted, fontSize: 13 }}>{x.t('queue.empty')}</Text> : null}
      {shown.length ? (
        <View style={{ gap: 10 }}>
          {shown.map((s, i) => {
            const sec = (x.now - s.queued) / 1000
            return (
              <Tip key={i} x={x} content={<LiveTip x={x} s={s} />} onMenu={at => onMenu(s, at)}>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
                  <KindBadge x={x} kind={s.kind} />
                  <View style={{ width: compact ? '40%' : 260, flexDirection: 'row', alignItems: 'baseline', gap: 6 }}>
                    <Text numberOfLines={1} style={{ color: x.c.foreground, fontSize: 13, fontWeight: '500' }}>{x.t(`kind.${s.kind}`)}</Text>
                    <Text numberOfLines={1} style={{ flex: 1, color: x.c.foregroundMuted, fontSize: 12 }}>{project(s.cwd)}</Text>
                  </View>
                  <View style={{ flex: 1, height: 6, borderRadius: 3, backgroundColor: x.c.surface2, overflow: 'hidden' }}>
                    <View style={{ width: pct(sec, max), height: 6, borderRadius: 3, backgroundColor: kindColor(x, s.kind) }} />
                  </View>
                  <Text style={{ width: 52, color: x.c.foreground, fontSize: 12, textAlign: 'right', ...NUM }}>{dur(x, sec)}</Text>
                  {!compact && etaText(x, s) ? (
                    <View style={{ width: 132, flexDirection: 'row', alignItems: 'center', gap: 5 }}>
                      <Icon name="Timer" size={12} color={x.c.foregroundMuted} />
                      <Text numberOfLines={1} style={{ flex: 1, color: x.c.foregroundMuted, fontSize: 12, ...NUM }}>{etaText(x, s)}</Text>
                    </View>
                  ) : null}
                  <Pressable accessibilityRole="button" accessibilityLabel={x.t('menu.open')} hitSlop={6} onPress={e => onMenu(s, pointOf(e))}>
                    <Icon name="Ellipsis" size={16} color={x.c.foregroundMuted} />
                  </Pressable>
                </View>
              </Tip>
            )
          })}
          {waiting.length > shown.length ? <Text style={{ color: x.c.foregroundMuted, fontSize: 12, marginLeft: 32 }}>{x.t('queue.more', { n: waiting.length - shown.length })}</Text> : null}
        </View>
      ) : null}
    </Panel>
  )
}

function Legend({ x }: { x: Ctx }) {
  const item = (key: string, mark: ReactNode, label: string) => (
    <View key={key} style={{ flexDirection: 'row', alignItems: 'center', gap: 5 }}>{mark}<Text style={{ color: x.c.foregroundMuted, fontSize: 12 }}>{label}</Text></View>
  )
  return (
    <View style={{ flexDirection: 'row', flexWrap: 'wrap', columnGap: 14, rowGap: 6 }}>
      {KINDS.map(k => item(k, <View style={{ width: 10, height: 10, borderRadius: 3, backgroundColor: kindColor(x, k) }} />, x.t(`kind.${k}`)))}
      {item('wait', <View style={{ width: 14, borderTopWidth: 2, borderStyle: 'dotted', borderColor: x.c.foregroundMuted }} />, x.t('timeline.waited'))}
      {item('fail', <View style={{ width: 10, height: 10, borderRadius: 3, borderWidth: 2, borderColor: x.c.statusDanger }} />, x.t('timeline.failed'))}
    </View>
  )
}

function Timeline({ x, lanes }: { x: Ctx; lanes: { icon: string; name: string; spans: Span[] }[] }) {
  const from = x.now - WINDOW
  const at = (t: number) => Math.max(0, Math.min(1, (t - from) / WINDOW))
  const ticks: [number, string][] = [[0, x.t('timeline.ago15')], [1 / 3, x.t('timeline.ago10')], [2 / 3, x.t('timeline.ago5')], [1, x.t('timeline.now')]]
  return (
    <Panel x={x} icon="History" title={<><Title x={x}>{x.t('timeline.title')}</Title><Why x={x} text={x.t('why.timeline')} /></>}>
      <Legend x={x} />
      {lanes.map(lane => {
        const rows = packRows(lane.spans)
        return (
          <View key={lane.name} style={{ gap: 8 }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
              <Icon name={lane.icon} size={14} color={x.c.foregroundMuted} />
              <Text style={{ color: x.c.foregroundMuted, fontSize: 12, fontWeight: '500' }}>{lane.name}</Text>
            </View>
            <View style={{ gap: 4, paddingVertical: 2 }}>
              {ticks.map(([f]) => (
                <View key={f} style={{ position: 'absolute', left: `${f * 100}%`, top: 0, bottom: 0, width: 1, backgroundColor: f === 1 ? x.c.foregroundMuted : x.c.border }} />
              ))}
              {rows.length === 0 ? <Text style={{ color: x.c.foregroundMuted, fontSize: 12, paddingVertical: 2, marginLeft: 8 }}>{x.t('timeline.empty')}</Text> : null}
              {rows.map((row, i) => (
                <View key={i} style={{ height: 14 }}>
                  {row.map((s, j) => {
                    const a = at(s.queued), b = at(s.start), e = Math.max(at(s.end), b + 0.005)
                    const col = kindColor(x, s.kind)
                    return (
                      <Tip key={j} x={x} align={a > 0.55 ? 'right' : 'left'} content={<RunTip x={x} s={s} />}
                        style={{ position: 'absolute', left: `${a * 100}%`, width: `${(e - a) * 100}%`, top: 0, bottom: 0 }}>
                        <View style={{ flex: 1, flexDirection: 'row', alignItems: 'center' }}>
                          {b > a ? <View style={{ flex: b - a, borderTopWidth: 2, borderStyle: 'dotted', borderColor: col, opacity: 0.6 }} /> : null}
                          {s.state !== 'waiting' ? (
                            <View style={{ flex: e - b, alignSelf: 'stretch', borderRadius: 4, backgroundColor: col, borderWidth: s.code ? 2 : 0, borderColor: x.c.statusDanger }} />
                          ) : null}
                        </View>
                      </Tip>
                    )
                  })}
                </View>
              ))}
            </View>
          </View>
        )
      })}
      <View style={{ height: 14 }}>
        {ticks.map(([f, label]) => (
          <Text key={f} style={{ position: 'absolute', color: x.c.foregroundMuted, fontSize: 11,
            ...(f === 0 ? { left: 0 } : f === 1 ? { right: 0 } : { left: `${f * 100}%`, transform: [{ translateX: -12 }] }) }}>{label}</Text>
        ))}
      </View>
    </Panel>
  )
}

function Fact({ x, icon, text }: { x: Ctx; icon: string; text: string }) {
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 10, paddingVertical: 5, borderRadius: 999, backgroundColor: x.c.surface1, borderWidth: 1, borderColor: x.c.border }}>
      <Icon name={icon} size={14} color={x.c.foregroundMuted} />
      <Text style={{ color: x.c.foreground, fontSize: 12, ...NUM }}>{text}</Text>
    </View>
  )
}

/** A machine's health from its last sample: the worse of CPU and memory. */
function health(m: Machine | undefined): Tone {
  const last = m?.history[m.history.length - 1]
  if (!last) return 'good'
  const mem = last.memory ? level(last.memory.used / last.memory.total, 0.8, 0.92) : 'good'
  const cpu = level(last.cpu, 0.75, 0.9)
  return cpu === 'bad' || mem === 'bad' ? 'bad' : cpu === 'warn' || mem === 'warn' ? 'warn' : 'good'
}

const pctText = (v: number | null | undefined) => (v == null ? '–' : `${Math.round(v * 100)}%`)

/** A node at a glance: health, CPU and memory now, its slots and CPU over the range. Pressing it opens its full panel. */
function NodeCard({ x, n, m, down, tone, toneLabel, width, open, hoverT, onHover, slots, columns, onPress }: {
  x: Ctx; n: NodeState; m: Machine | undefined; down: boolean; tone: Tone; toneLabel: string; width: number | '100%'; open: boolean
  hoverT: number | null; onHover: (t: number | null) => void; slots: ReactNode; columns: number; onPress: () => void
}) {
  const last = m?.history[m.history.length - 1]
  const mem = last?.memory ? last.memory.used / last.memory.total : null
  const meter = (label: string, v: number | null | undefined, warn: number, bad: number) => (
    <View style={{ flex: 1, gap: 5 }}>
      <View style={{ flexDirection: 'row', justifyContent: 'space-between', gap: 6 }}>
        <Text style={{ color: x.c.foregroundMuted, fontSize: 12 }}>{label}</Text>
        <Text style={{ color: x.c.foreground, fontSize: 12, fontWeight: '600', ...NUM }}>{pctText(v)}</Text>
      </View>
      <Meter x={x} value={v ?? null} tone={level(v, warn, bad)} height={4} />
    </View>
  )
  return (
    <Pressable accessibilityRole="button" aria-expanded={open} accessibilityLabel={`${n.host} · ${toneLabel}`} onPress={onPress}
      style={st => ({ width, gap: 12, padding: 14, borderRadius: 12, borderWidth: 1, borderColor: open ? x.c.foregroundMuted : x.c.border,
        backgroundColor: open || (st as { hovered?: boolean }).hovered ? x.c.surface2 : x.c.surface1 })}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
        <Icon name="Server" size={15} color={x.c.foreground} />
        <Text numberOfLines={1} style={{ flex: 1, color: x.c.foreground, fontSize: 14, fontWeight: '600' }}>{n.host}</Text>
        <View style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: toneColor(x.c, tone) }} />
        <Icon name={open ? 'ChevronUp' : 'ChevronDown'} size={15} color={x.c.foregroundMuted} />
      </View>
      {down ? (
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, padding: 10, borderRadius: 8, backgroundColor: x.c.surface2 }}>
          <Icon name="WifiOff" size={15} color={x.c.statusDanger} />
          <Text style={{ color: x.c.foreground, fontSize: 13 }}>{x.t('m.offline')}</Text>
        </View>
      ) : (
        <>
          <View style={{ flexDirection: 'row', gap: 14 }}>
            {meter(x.t('m.cpu'), last?.cpu, 0.75, 0.9)}
            {meter(x.t('m.memory'), mem, 0.8, 0.92)}
          </View>
          {slots}
          <Chart x={x} times={m?.history.map(h => h.t) ?? []} layers={[{ label: x.t('m.cpu'), color: PALETTE[0][x.dark ? 1 : 0], values: m?.history.map(h => h.cpu) ?? [] }]}
            hoverT={hoverT} onHover={onHover} format={v => pctText(v)} guide={0.9} from="" to="" height={28} slots={columns} />
        </>
      )}
    </Pressable>
  )
}

export function Dashboard({ c, t, locale, s, metrics, range, onRange, paused, onPause, compact, act, say, openNode, onOpenNode, go }: {
  c: Colors; t: T; locale: string; s: StatusView; metrics: MetricsView | undefined; range: Range; onRange: (r: Range) => void
  paused: boolean; onPause: () => void; compact: boolean
  /** The node whose full panel is open; undefined until someone picks, which opens a lone node. */
  openNode: string | null | undefined; onOpenNode: (host: string | null) => void
  /** Cancels a waiting run or stops a running one; the server re-checks the pid first. */
  act: (what: 'cancel' | 'stop', s: Span) => void
  say: (msg: string) => void
  /** Opens another tab. */
  go: (tab: string) => void
}) {
  const [hoverT, setHoverT] = useState<number | null>(null)
  const [gridW, setGridW] = useState(0)
  const [menu, setMenu] = useState<{ s: Span; at: Point } | null>(null)
  const onMenu: OnMenu = (run, at) => setMenu({ s: run, at })
  const menuItems = (run: Span): MenuItem[] => [
    ...(run.pid != null && run.since != null ? [run.state === 'waiting'
      ? { icon: 'CircleX', label: t('act.cancel'), confirm: t('act.cancelConfirm'), onPress: () => act('cancel', run) }
      : { icon: 'Square', label: t('act.stop'), confirm: t('act.stopConfirm'), onPress: () => act('stop', run) }] : []),
    { icon: 'Copy', label: t('menu.copy'), onPress: () => copyText(run.cmd).then(() => say(t('menu.copied')), () => say(t('menu.copyFailed'))) },
  ]
  const x = ctxOf(c, t, locale, s.now)
  const { mac, nodes, spans, hour } = s
  const sit = situation(s)
  const running = spans.filter(r => r.state === 'running')
  const waiting = spans.filter(r => r.state === 'waiting').sort((a, b) => a.queued - b.queued)
  const here = running.filter(r => r.where === 'local')
  const metricsOf = (id: string) => metrics?.machines.find(m => m.id === id)
  // Node cards: as many ~260 px columns as fit, at most four; a narrow screen wraps instead of shrinking them.
  const cols = Math.max(1, Math.min(4, Math.floor((gridW + GAP) / (CARD + GAP))))
  const cardW = gridW ? Math.floor((gridW - GAP * (cols - 1)) / cols) : '100%' as const
  const rows = Array.from({ length: Math.ceil(nodes.length / cols) }, (_, i) => nodes.slice(i * cols, (i + 1) * cols))
  const open = openNode === undefined ? (nodes.length === 1 ? nodes[0].host : null) : openNode
  const isDown = (n: NodeState) => n.down || metricsOf(n.host)?.online === false
  const toneLabel = (tone: Tone) => t(tone === 'good' ? 'machine.free' : tone === 'warn' ? 'machine.busy' : 'machine.over')
  const from = t('range.ago', { r: t(`range.${range}`) })
  const machinePanel = (icon: string, title: string, pill: ReactNode, m: Machine | undefined, slots: ReactNode, flex?: boolean) => (
    <Panel x={x} icon={icon} title={<Title x={x}>{title}</Title>} right={pill} flex={flex}>
      {m ? <MachineMetrics x={x} m={m} hoverT={hoverT} onHover={setHoverT} from={from} columns={columnsOf(range)}>{slots}</MachineMetrics> : slots}
    </Panel>
  )
  const nodeSlots = (n: NodeState, dense?: boolean) => {
    const on = running.filter(r => r.where === n.host)
    return <Slots x={x} dense={dense} total={n.slots} runs={on} width={() => 1} label={t('slots.used', { used: on.length, total: n.slots })} why={t('why.slotsNode')} onMenu={onMenu} />
  }

  const macPanel = (flex?: boolean) => mac ? machinePanel('Monitor', t('machine.mac'), <Pill x={x} tone={health(metricsOf('mac'))} label={toneLabel(health(metricsOf('mac')))} />, metricsOf('mac'),
    <Slots x={x} total={mac.tokens} runs={here} width={r => r.tokens ?? 1} label={t('slots.used', { used: mac.used, total: mac.tokens })} why={t('why.slotsMac')} onMenu={onMenu} />, flex) : null
  const nodePanel = (n: NodeState, flex?: boolean) => {
    const m = metricsOf(n.host)
    return machinePanel('Server', n.host, <Pill x={x} tone={isDown(n) ? 'bad' : health(m)} label={isDown(n) ? t('machine.down') : toneLabel(health(m))} />, m, nodeSlots(n), flex)
  }

  const rangePicker = (
    <Segmented x={x} value={range} onChange={onRange}
      options={(['3m', '15m', '1h'] as const).map(r => ({ value: r, label: t(`range.${r}`) }))} />
  )

  // No runner-pool to read: say why and what to do, then this Mac from the daemon's own samples, which need no runner-pool.
  if (s.error) {
    return (
      <View style={{ gap: 20, maxWidth: 1180, width: '100%', alignSelf: 'center' }}>
        <Setup x={x} error={s.error} compact={compact} go={go} macBelow />
        <View style={{ alignSelf: 'flex-start' }}>{rangePicker}</View>
        {machinePanel('Monitor', t('machine.mac'), <Pill x={x} tone={health(metricsOf('mac'))} label={toneLabel(health(metricsOf('mac')))} />, metricsOf('mac'), null)}
      </View>
    )
  }

  return (
    <View style={{ gap: 20, maxWidth: 1180, width: '100%', alignSelf: 'center' }}>

      <View style={{ flexDirection: compact ? 'column' : 'row', alignItems: compact ? 'flex-start' : 'center', gap: 12, zIndex: 10 }}>
        <View style={{ flex: compact ? undefined : 1, flexDirection: 'row', alignItems: 'center', gap: 10 }}>
          <Icon name={TONE_ICON[sit.tone]} size={22} color={toneColor(c, sit.tone)} />
          <Text style={{ flexShrink: 1, color: c.foreground, fontSize: compact ? 17 : 20, fontWeight: '600', letterSpacing: -0.3, ...NUM }}>
            {t(`headline.${sit.key}`, { waiting: sit.waiting, count: sit.free, running: sit.running, oldest: dur(x, sit.oldest), host: sit.down })}
          </Text>
          {sit.key === 'nodeIdle' ? <Why x={x} text={t('why.nodeIdle')} below /> : null}
        </View>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8, alignItems: 'center' }}>
          {hour.medianWait != null ? <Fact x={x} icon="Hourglass" text={t('fact.median', { d: dur(x, hour.medianWait) })} /> : null}
          {nodes.length && hour.runs ? <Fact x={x} icon="Server" text={t('fact.node', { pct: Math.round((hour.onNode / hour.runs) * 100) })} /> : null}
          <Text style={{ color: c.foregroundMuted, fontSize: 12 }}>{t('fact.last')}</Text>
        </View>
      </View>

      <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 10 }}>
        {rangePicker}
        <Pressable accessibilityRole="button" onPress={onPause}
          style={{ flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 10, paddingVertical: 5, borderRadius: 8, borderWidth: 1, borderColor: c.border }}>
          <Icon name={paused ? 'Play' : 'Pause'} size={13} color={c.foregroundMuted} />
          <Text style={{ color: c.foregroundMuted, fontSize: 12 }}>{t(paused ? 'live.resume' : 'live.pause')}</Text>
        </Pressable>
        {!paused ? <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
          <View style={{ width: 7, height: 7, borderRadius: 4, backgroundColor: c.statusSuccess }} />
          <Text style={{ color: c.foregroundMuted, fontSize: 12 }}>{t('live.on')}</Text>
        </View> : null}
      </View>

      {nodes.length === 1 ? (
        // One node: this Mac and it side by side, each a full panel; cards only pay off from two nodes up.
        <View style={{ flexDirection: compact ? 'column' : 'row', gap: 16 }}>
          {macPanel(true)}
          {nodePanel(nodes[0], true)}
        </View>
      ) : macPanel()}

      {nodes.length > 1 ? (
        <View onLayout={e => setGridW(e.nativeEvent.layout.width)} style={{ gap: GAP }}>
          {rows.map(row => {
            const shown = row.find(n => n.host === open)
            return (
              <Fragment key={row[0].host}>
                <View style={{ flexDirection: 'row', gap: GAP }}>
                  {row.map(n => {
                    const tone = isDown(n) ? 'bad' : health(metricsOf(n.host))
                    return (
                      <NodeCard key={n.host} x={x} n={n} m={metricsOf(n.host)} down={isDown(n)} tone={tone} toneLabel={isDown(n) ? t('machine.down') : toneLabel(tone)}
                        width={cardW} open={n.host === open} hoverT={hoverT} onHover={setHoverT} slots={nodeSlots(n, true)} columns={columnsOf(range)}
                        onPress={() => onOpenNode(n.host === open ? null : n.host)} />
                    )
                  })}
                </View>
                {shown ? nodePanel(shown) : null}
              </Fragment>
            )
          })}
        </View>
      ) : nodes.length ? null : (
        <View style={{ alignSelf: 'flex-start', flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 12, paddingVertical: 8, borderRadius: 12, borderWidth: 1, borderStyle: 'dashed', borderColor: c.border }}>
          <Icon name="Server" size={15} color={c.foregroundMuted} />
          <Text style={{ color: c.foregroundMuted, fontSize: 13 }}>{t('machine.none')}</Text>
          <Why x={x} text={t('why.addNode')} />
        </View>
      )}

      <Queue x={x} waiting={waiting} compact={compact} onMenu={onMenu} />
      <ContextMenu x={x} at={menu?.at ?? null} title={menu ? `${t(`kind.${menu.s.kind}`)} · ${project(menu.s.cwd)}` : undefined}
        items={menu ? menuItems(menu.s) : []} onClose={() => setMenu(null)} />

      <Timeline x={x} lanes={[
        { icon: 'Monitor', name: t('machine.mac'), spans: spans.filter(r => r.where === 'local') },
        ...nodes.map(n => ({ icon: 'Server', name: n.host, spans: spans.filter(r => r.where === n.host) })),
      ]} />
    </View>
  )
}
