import { Icon } from '@getpaseo/plugin/client/ui'
import { type ReactNode, useState } from 'react'
import { Pressable, Text, View } from 'react-native'
import type { Kind, Span, StatusView } from '../shared/status'
import { duration, packRows, pct, situation } from '../shared/view'

export type Colors = {
  surface0: string; surface1: string; surface2: string; border: string; foreground: string; foregroundMuted: string
  accent: string; accentForeground: string; statusSuccess: string; statusWarning: string; statusDanger: string
}
export type T = (key: string, args?: Record<string, unknown>) => string
type Tone = 'good' | 'warn' | 'bad'

const WINDOW = 15 * 60_000
const KINDS: Kind[] = ['test', 'check', 'lint', 'git', 'other']
// Slots 1-5 of a colour-blind-safe categorical palette, light and dark steps.
const KIND_COLOR: Record<Kind, [string, string]> = {
  test: ['#257de0', '#338ced'], check: ['#f47230', '#e76624'], lint: ['#00b894', '#00a888'], git: ['#f2a600', '#d28e05'], other: ['#ee7fac', '#e24d8b'],
}
const KIND_ICON: Record<Kind, string> = { test: 'FlaskConical', check: 'FileCode2', lint: 'SearchCheck', git: 'GitCommitHorizontal', other: 'Terminal' }
const TONE_ICON: Record<Tone, string> = { good: 'CircleCheck', warn: 'TriangleAlert', bad: 'OctagonX' }
const NUM = { fontVariant: ['tabular-nums' as const] }

/** Relative luminance of a #rrggbb colour; other formats count as dark. */
function luminance(hex: string): number {
  const m = hex.match(/^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})/i)
  if (!m) return 0
  const [r, g, b] = m.slice(1).map(h => {
    const v = parseInt(h, 16) / 255
    return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4
  })
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}

interface Ctx { c: Colors; t: T; dark: boolean; now: number }
const kindColor = (x: Ctx, k: Kind) => KIND_COLOR[k][x.dark ? 1 : 0]
const inkOn = (bg: string) => (luminance(bg) > 0.4 ? '#191919' : '#ffffff')
const dur = (x: Ctx, sec: number) => { const [u, n] = duration(sec); return x.t(`d.${u}`, { n }) }
const project = (cwd: string | null) => cwd?.split('/').pop() ?? ''
/** A command without its long temp paths and redirections, for a tooltip. */
const shortCmd = (cmd: string) => cmd.replace(/\s*\d?>>?&?\s*\S+/g, '').replace(/\/(?:private\/)?tmp\/\S+\/([^/\s]+)/g, '…/$1').replace(/\s+/g, ' ').trim()
const toneColor = (c: Colors, tone: Tone) => (tone === 'good' ? c.statusSuccess : tone === 'warn' ? c.statusWarning : c.statusDanger)
const loadTone = (d: number | null): Tone => (d == null || d < 0.8 ? 'good' : d <= 1.2 ? 'warn' : 'bad')

/** Hover (or tap, on touch) shows a bubble above the child, or below it near the top of the screen. */
function Tip({ x, content, align = 'left', below, style, children }: {
  x: Ctx; content: ReactNode; align?: 'left' | 'right'; below?: boolean; style?: object; children?: ReactNode
}) {
  const [open, setOpen] = useState(false)
  return (
    <Pressable onHoverIn={() => setOpen(true)} onHoverOut={() => setOpen(false)} onPress={() => setOpen(o => !o)}
      style={[style, open ? { zIndex: 50 } : null]}>
      {children}
      {open ? (
        <View style={{
          position: 'absolute', [below ? 'top' : 'bottom']: '100%', [below ? 'marginTop' : 'marginBottom']: 6, [align]: 0,
          width: 280, zIndex: 50, pointerEvents: 'none',
          backgroundColor: x.c.surface2, borderColor: x.c.border, borderWidth: 1, borderRadius: 10, paddingVertical: 10, paddingHorizontal: 12, gap: 4,
          boxShadow: '0 6px 20px rgba(0,0,0,0.28)',
        }}>{typeof content === 'string' ? <Text style={{ color: x.c.foreground, fontSize: 12, lineHeight: 17 }}>{content}</Text> : content}</View>
      ) : null}
    </Pressable>
  )
}

const Why = ({ x, text, align = 'left', below }: { x: Ctx; text: string; align?: 'left' | 'right'; below?: boolean }) => (
  <Tip x={x} content={text} align={align} below={below} style={{ padding: 2 }}>
    <Icon name="Info" size={14} color={x.c.foregroundMuted} />
  </Tip>
)

function KindBadge({ x, kind, size = 22 }: { x: Ctx; kind: Kind; size?: number }) {
  const bg = kindColor(x, kind)
  return (
    <View style={{ width: size, height: size, borderRadius: 6, backgroundColor: bg, alignItems: 'center', justifyContent: 'center' }}>
      <Icon name={KIND_ICON[kind]} size={Math.round(size * 0.6)} color={inkOn(bg)} />
    </View>
  )
}

function RunTip({ x, s }: { x: Ctx; s: Span }) {
  const waited = (s.start - s.queued) / 1000
  const ran = (s.end - s.start) / 1000
  const where = s.state === 'waiting' ? null : s.where === 'local' ? x.t('tip.here') : x.t('tip.on', { host: s.where })
  const timing = s.state === 'waiting' ? [x.t('tip.waiting', { d: dur(x, (x.now - s.queued) / 1000) })]
    : [waited >= 1 ? x.t('tip.waited', { d: dur(x, waited) }) : null, x.t(s.state === 'running' ? 'tip.running' : 'tip.ran', { d: dur(x, ran) })]
  return (
    <>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
        <KindBadge x={x} kind={s.kind} size={20} />
        <Text style={{ color: x.c.foreground, fontSize: 13, fontWeight: '600' }}>{x.t(`kind.${s.kind}`)}</Text>
        {s.tokens ? <Text style={{ color: x.c.foregroundMuted, fontSize: 12 }}>{x.t('tip.slots', { n: s.tokens })}</Text> : null}
      </View>
      {project(s.cwd) ? <Text numberOfLines={1} style={{ color: x.c.foreground, fontSize: 12 }}>{project(s.cwd)}</Text> : null}
      <Text style={{ color: x.c.foregroundMuted, fontSize: 12, ...NUM }}>{[where, ...timing].filter(Boolean).join(' · ')}</Text>
      {s.state === 'done' ? (
        <Text style={{ color: s.code ? x.c.statusDanger : x.c.statusSuccess, fontSize: 12 }}>{s.code ? x.t('tip.failed', { code: s.code }) : x.t('tip.ok')}</Text>
      ) : null}
      <Text numberOfLines={3} style={{ color: x.c.foregroundMuted, fontSize: 11, fontFamily: 'Menlo' }}>{shortCmd(s.cmd)}</Text>
      {s.note ? <Text style={{ color: x.c.statusWarning, fontSize: 11 }}>{s.note}</Text> : null}
    </>
  )
}

function Panel({ x, icon, title, right, children, flex }: { x: Ctx; icon: string; title: ReactNode; right?: ReactNode; children: ReactNode; flex?: boolean }) {
  return (
    <View style={{ flex: flex ? 1 : undefined, minWidth: 300, backgroundColor: x.c.surface1, borderColor: x.c.border, borderWidth: 1, borderRadius: 12, padding: 18, gap: 18 }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
        <Icon name={icon} size={17} color={x.c.foreground} />
        <View style={{ flex: 1, flexDirection: 'row', alignItems: 'center', gap: 6 }}>{title}</View>
        {right}
      </View>
      {children}
    </View>
  )
}

const Title = ({ x, children }: { x: Ctx; children: ReactNode }) =>
  <Text style={{ color: x.c.foreground, fontSize: 15, fontWeight: '600' }}>{children}</Text>

function Pill({ x, tone, label }: { x: Ctx; tone: Tone; label: string }) {
  const col = toneColor(x.c, tone)
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 9, paddingVertical: 3, borderRadius: 999, backgroundColor: x.c.surface2 }}>
      <View style={{ width: 7, height: 7, borderRadius: 4, backgroundColor: col }} />
      <Text style={{ color: x.c.foreground, fontSize: 12, fontWeight: '500' }}>{label}</Text>
    </View>
  )
}

/** One bar split into slots: each run fills as many as it holds, with its icon and name. */
function Slots({ x, total, runs, width, label, why }: { x: Ctx; total: number; runs: Span[]; width: (s: Span) => number; label: string; why: string }) {
  const used = runs.reduce((n, s) => n + width(s), 0)
  return (
    <View style={{ gap: 8 }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
        <Text style={{ color: x.c.foregroundMuted, fontSize: 12, ...NUM }}>{label}</Text>
        <Why x={x} text={why} />
      </View>
      <View style={{ flexDirection: 'row', gap: 3 }}>
        {runs.map((s, i) => {
          const bg = kindColor(x, s.kind)
          return (
            <Tip key={i} x={x} content={<RunTip x={x} s={s} />} style={{ flex: width(s) }}>
              <View style={{ height: 32, borderRadius: 7, backgroundColor: bg, flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 8, overflow: 'hidden' }}>
                <Icon name={KIND_ICON[s.kind]} size={14} color={inkOn(bg)} />
                {width(s) > 1 || total <= 4 ? <Text numberOfLines={1} style={{ flex: 1, color: inkOn(bg), fontSize: 12, fontWeight: '600' }}>{x.t(`kind.${s.kind}`)}</Text> : null}
              </View>
            </Tip>
          )
        })}
        {Array.from({ length: Math.max(0, total - used) }, (_, i) => (
          <Tip key={`f${i}`} x={x} content={x.t('slots.empty')} style={{ flex: 1 }}>
            <View style={{ height: 32, borderRadius: 7, backgroundColor: x.c.surface2 }} />
          </Tip>
        ))}
      </View>
    </View>
  )
}

/** CPU use now, the overflow as a badge, and ten minutes of history. */
function Cpu({ x, demand, mem, history }: { x: Ctx; demand: number | null; mem?: number | null; history: (number | null)[] }) {
  const tone = loadTone(demand)
  const col = toneColor(x.c, tone)
  return (
    <View style={{ gap: 10 }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
        <Icon name="Cpu" size={14} color={x.c.foregroundMuted} />
        <Text style={{ color: x.c.foregroundMuted, fontSize: 12 }}>{x.t('cpu.title')}</Text>
        {mem != null ? (
          <>
            <View style={{ width: 10 }} />
            <Icon name="MemoryStick" size={14} color={x.c.foregroundMuted} />
            <Text style={{ color: x.c.foregroundMuted, fontSize: 12, ...NUM }}>{x.t('cpu.mem')} {mem}%</Text>
          </>
        ) : null}
        <View style={{ flex: 1 }} />
        {demand != null && demand > 1.05 ? (
          <Tip x={x} align="right" content={x.t('why.over', { x: demand.toFixed(1) })}>
            <View style={{ paddingHorizontal: 7, paddingVertical: 1, borderRadius: 999, borderWidth: 1, borderColor: col }}>
              <Text style={{ color: col, fontSize: 11, fontWeight: '600', ...NUM }}>×{demand.toFixed(1)}</Text>
            </View>
          </Tip>
        ) : null}
        <Text style={{ color: x.c.foreground, fontSize: 15, fontWeight: '600', ...NUM }}>
          {demand == null ? '–' : `${Math.min(100, Math.round(demand * 100))}%`}
        </Text>
      </View>
      <View style={{ height: 6, borderRadius: 3, backgroundColor: x.c.surface2, overflow: 'hidden' }}>
        <View style={{ width: pct(demand ?? 0, 1), height: 6, borderRadius: 3, backgroundColor: col }} />
      </View>
      <View style={{ gap: 4 }}>
        <View style={{ height: 40, flexDirection: 'row', alignItems: 'flex-end', gap: 1 }}>
          {history.length === 0 ? <Text style={{ color: x.c.foregroundMuted, fontSize: 12, alignSelf: 'center' }}>{x.t('cpu.collecting')}</Text> : null}
          {history.map((v, i) => (
            <Tip key={i} x={x} align={i > history.length / 2 ? 'right' : 'left'} style={{ flex: 1, maxWidth: 8, height: '100%', justifyContent: 'flex-end' }}
              content={v == null ? '–' : x.t('cpu.tip', { ago: dur(x, (history.length - 1 - i) * 5), pct: Math.round(v * 100) })}>
              <View style={{ height: v == null ? 1 : pct(v, 1), minHeight: 1, borderTopLeftRadius: 2, borderTopRightRadius: 2, backgroundColor: toneColor(x.c, loadTone(v)), opacity: 0.55 }} />
            </Tip>
          ))}
        </View>
        <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
          <Text style={{ color: x.c.foregroundMuted, fontSize: 11 }}>{x.t('cpu.tenAgo')}</Text>
          <Text style={{ color: x.c.foregroundMuted, fontSize: 11 }}>{x.t('cpu.now')}</Text>
        </View>
      </View>
    </View>
  )
}

function Queue({ x, waiting, compact }: { x: Ctx; waiting: Span[]; compact: boolean }) {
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
              <Tip key={i} x={x} content={<RunTip x={x} s={s} />}>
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

export function Dashboard({ c, t, s, compact }: { c: Colors; t: T; s: StatusView; compact: boolean }) {
  const x: Ctx = { c, t, dark: luminance(c.surface0) < 0.2, now: s.now }
  const { mac, remote, spans, history, hour } = s
  const sit = situation(s)
  const running = spans.filter(r => r.state === 'running')
  const waiting = spans.filter(r => r.state === 'waiting').sort((a, b) => a.queued - b.queued)
  const here = running.filter(r => r.where === 'local')
  const onNode = remote ? running.filter(r => r.where === remote.host) : []
  const macDemand = mac?.load == null ? null : mac.load / mac.cores
  const nodeDemand = remote?.load == null || !remote.cores ? null : remote.load / remote.cores
  const toneLabel = (tone: Tone) => t(tone === 'good' ? 'machine.free' : tone === 'warn' ? 'machine.busy' : 'machine.over')

  return (
    <View style={{ gap: 20, maxWidth: 1180, width: '100%', alignSelf: 'center' }}>
      {s.error ? <Text style={{ color: c.statusDanger }}>{t('error', { msg: s.error })}</Text> : null}

      <View style={{ flexDirection: compact ? 'column' : 'row', alignItems: compact ? 'flex-start' : 'center', gap: 12, zIndex: 10 }}>
        <View style={{ flex: compact ? undefined : 1, flexDirection: 'row', alignItems: 'center', gap: 10 }}>
          <Icon name={TONE_ICON[sit.tone]} size={22} color={toneColor(c, sit.tone)} />
          <Text style={{ flexShrink: 1, color: c.foreground, fontSize: compact ? 17 : 20, fontWeight: '600', letterSpacing: -0.3, ...NUM }}>
            {t(`headline.${sit.key}`, { waiting: sit.waiting, free: sit.free, running: sit.running, oldest: dur(x, sit.oldest) })}
          </Text>
          {sit.key === 'nodeIdle' ? <Why x={x} text={t('why.nodeIdle')} below /> : null}
        </View>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8, alignItems: 'center' }}>
          {hour.medianWait != null ? <Fact x={x} icon="Hourglass" text={t('fact.median', { d: dur(x, hour.medianWait) })} /> : null}
          {remote && hour.runs ? <Fact x={x} icon="Laptop" text={t('fact.node', { pct: Math.round((hour.onNode / hour.runs) * 100) })} /> : null}
          <Text style={{ color: c.foregroundMuted, fontSize: 12 }}>{t('fact.last')}</Text>
        </View>
      </View>

      <View style={{ flexDirection: compact ? 'column' : 'row', gap: 16 }}>
        {mac ? (
          <Panel x={x} flex icon="Monitor" title={<Title x={x}>{t('machine.mac')}</Title>} right={<Pill x={x} tone={loadTone(macDemand)} label={toneLabel(loadTone(macDemand))} />}>
            <Slots x={x} total={mac.tokens} runs={here} width={r => r.tokens ?? 1} label={t('slots.used', { used: mac.used, total: mac.tokens })} why={t('why.slotsMac')} />
            <Cpu x={x} demand={macDemand} mem={mac.memFree} history={history.map(h => h.mac)} />
          </Panel>
        ) : null}
        {remote ? (
          <Panel x={x} flex icon="Laptop" title={<Title x={x}>{t('machine.node', { host: remote.host })}</Title>}
            right={<Pill x={x} tone={remote.down ? 'bad' : loadTone(nodeDemand)} label={remote.down ? t('machine.down') : toneLabel(loadTone(nodeDemand))} />}>
            <Slots x={x} total={remote.slots} runs={onNode} width={() => 1} label={t('slots.used', { used: onNode.length, total: remote.slots })} why={t('why.slotsNode')} />
            <Cpu x={x} demand={nodeDemand} history={history.map(h => h.node)} />
          </Panel>
        ) : null}
      </View>

      <Queue x={x} waiting={waiting} compact={compact} />

      <Timeline x={x} lanes={[
        { icon: 'Monitor', name: t('machine.mac'), spans: spans.filter(r => r.where === 'local') },
        ...(remote ? [{ icon: 'Laptop', name: t('machine.node', { host: remote.host }), spans: spans.filter(r => r.where === remote.host) }] : []),
      ]} />
    </View>
  )
}
