import { Icon } from '@getpaseo/plugin/client/ui'
import { createContext, type ReactNode, useContext, useEffect, useRef, useState } from 'react'
import { Modal, Platform, Pressable, ScrollView, Text, useWindowDimensions, View } from 'react-native'
import type { Kind, Span } from '../shared/status'
import { duration } from '../shared/view'

export type Colors = {
  surface0: string; surface1: string; surface2: string; border: string; foreground: string; foregroundMuted: string
  accent: string; accentForeground: string; statusSuccess: string; statusWarning: string; statusDanger: string
}
export type T = (key: string, args?: Record<string, unknown>) => string
export type Tone = 'good' | 'warn' | 'bad'

export const KINDS: Kind[] = ['test', 'check', 'lint', 'git', 'other']
// A colour-blind-safe categorical palette in its fixed order, light and dark steps.
export const PALETTE: [string, string][] = [
  ['#257de0', '#338ced'], ['#f47230', '#e76624'], ['#00b894', '#00a888'], ['#f2a600', '#d28e05'],
  ['#ee7fac', '#e24d8b'], ['#008a17', '#0aac23'], ['#6a4ce2', '#9887ef'], ['#ec4647', '#eb6263'],
]
export const KIND_COLOR: Record<Kind, [string, string]> = { test: PALETTE[0], check: PALETTE[1], lint: PALETTE[2], git: PALETTE[3], other: PALETTE[4] }
export const KIND_ICON: Record<Kind, string> = { test: 'FlaskConical', check: 'FileCode2', lint: 'SearchCheck', git: 'GitCommitHorizontal', other: 'Terminal' }
export const TONE_ICON: Record<Tone, string> = { good: 'CircleCheck', warn: 'TriangleAlert', bad: 'OctagonX' }
export const NUM = { fontVariant: ['tabular-nums' as const] }

/** Relative luminance of a #rrggbb colour; other formats count as dark. */
export function luminance(hex: string): number {
  const m = hex.match(/^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})/i)
  if (!m) return 0
  const [r, g, b] = m.slice(1).map(h => {
    const v = parseInt(h, 16) / 255
    return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4
  })
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}

/** `locale`: the app's language, for times and numbers (the OS language can differ). */
export interface Ctx { c: Colors; t: T; dark: boolean; now: number; locale: string }
export const ctxOf = (c: Colors, t: T, locale: string, now: number): Ctx => ({ c, t, dark: luminance(c.surface0) < 0.2, now, locale })
/** A clock time in the app's language: "16:30" or "4:30 PM". */
export const clock = (x: Pick<Ctx, 'locale'>, ms: number, seconds = false) =>
  new Date(ms).toLocaleTimeString(x.locale, { hour: '2-digit', minute: '2-digit', ...(seconds ? { second: '2-digit' } : {}) })
/** A day of the year in the app's language, without the year: "12/3", "3.12.", "12月3日". */
export const day = (x: Pick<Ctx, 'locale'>, ms: number) => new Date(ms).toLocaleDateString(x.locale, { month: 'numeric', day: 'numeric' })
/** This Mac in the app's language, else the node's ssh host. */
export const machineName = (x: Pick<Ctx, 't'>, machine: string) => (machine === 'mac' || machine === 'local' ? x.t('machine.mac') : machine)
/** Why a machine's read failed, in the app's language: a timeout as such, anything else with its raw message. */
export const readFailed = (x: Pick<Ctx, 't'>, d: { machine: string; error: string | null; timedOut?: boolean }) =>
  d.timedOut ? x.t('read.slow', { host: machineName(x, d.machine) }) : x.t('procs.offline', { host: machineName(x, d.machine), msg: d.error ?? '' })
export const kindColor = (x: Ctx, k: Kind) => KIND_COLOR[k][x.dark ? 1 : 0]
export const inkOn = (bg: string) => (luminance(bg) > 0.4 ? '#191919' : '#ffffff')
export const dur = (x: Ctx, sec: number) => { const [u, n] = duration(sec); return x.t(`d.${u}`, { n }) }
export const project = (cwd: string | null) => cwd?.split('/').pop() ?? ''
/** A command without its long temp paths and redirections, for a tooltip. */
export const shortCmd = (cmd: string) => cmd.replace(/\s*\d?>>?&?\s*\S+/g, '').replace(/\/(?:private\/)?tmp\/\S+\/([^/\s]+)/g, '…/$1').replace(/\s+/g, ' ').trim()
export const toneColor = (c: Colors, tone: Tone) => (tone === 'good' ? c.statusSuccess : tone === 'warn' ? c.statusWarning : c.statusDanger)
export const loadTone = (d: number | null): Tone => (d == null || d < 0.8 ? 'good' : d <= 1.2 ? 'warn' : 'bad')

export type Point = { x: number; y: number }
/** Where a press, long press or right click happened, in window coordinates. */
export const pointOf = (e: { nativeEvent: object }): Point => {
  const n = e.nativeEvent as { clientX?: number; clientY?: number; pageX?: number; pageY?: number }
  return { x: n.clientX ?? n.pageX ?? 0, y: n.clientY ?? n.pageY ?? 0 }
}
/** Long press, and right click on the web, as one handler for a context menu. */
export const menuProps = (onMenu?: (at: Point) => void) => (onMenu ? {
  onLongPress: (e: { nativeEvent: object }) => onMenu(pointOf(e)),
  ...(Platform.OS === 'web' ? { onContextMenu: (e: { nativeEvent: object; preventDefault(): void }) => { e.preventDefault(); onMenu(pointOf(e)) } } : {}),
} : {})

type Rect = { x: number; y: number; w: number; h: number }
type Shown = { id: number; rect: Rect; align: 'left' | 'right'; below?: boolean; node: ReactNode }
const TipLayer = createContext<{ show: (b: Shown) => void; hide: (id: number) => void } | null>(null)
const TIP_W = 300
let tipIds = 0

/**
 * The layer bubbles are drawn in: the last child of the screen, above every panel, so a bubble is never covered by a
 * later sibling or cut by its own panel. Without it a Tip draws its bubble in place.
 */
export function TipHost({ children }: { children: ReactNode }) {
  const [b, setB] = useState<(Shown & { origin: Rect; h: number | null }) | null>(null)
  const ref = useRef<View>(null)
  const win = useWindowDimensions()
  const layer = useRef({
    show: (s: Shown) => ref.current?.measureInWindow((x, y, w, h) =>
      setB(prev => ({ ...s, origin: { x, y, w, h }, h: prev?.id === s.id ? prev.h : null }))),
    hide: (id: number) => setB(prev => (prev?.id === id ? null : prev)),
  }).current
  let pos: { left: number; top: number } | null = null
  if (b && b.h != null) {
    const left = Math.max(8, Math.min(b.align === 'left' ? b.rect.x : b.rect.x + b.rect.w - TIP_W, win.width - TIP_W - 8))
    const above = b.rect.y - b.h - 6
    const top = b.below || above < 8 ? b.rect.y + b.rect.h + 6 : above
    pos = { left: left - b.origin.x, top: top - b.origin.y }
  }
  return (
    <TipLayer.Provider value={layer}>
      <View ref={ref} collapsable={false} style={{ position: 'relative' }}>
        {children}
        {b ? (
          <View pointerEvents="none" onLayout={e => { const h = e.nativeEvent.layout.height; setB(p => (p && p.h !== h ? { ...p, h } : p)) }}
            style={{ position: 'absolute', zIndex: 1000, width: TIP_W, left: pos?.left ?? 0, top: pos?.top ?? 0, opacity: pos ? 1 : 0 }}>
            {b.node}
          </View>
        ) : null}
      </View>
    </TipLayer.Provider>
  )
}

/**
 * Hover (or tap, on touch) shows a bubble above the child, or below it near the top of the screen; `onMenu` adds a context
 * menu. Given `onPress`, a press acts instead and a long press shows the bubble.
 */
export function Tip({ x, content, align = 'left', below, style, onMenu, onPress, children }: {
  x: Ctx; content: ReactNode; align?: 'left' | 'right'; below?: boolean; style?: object; onMenu?: (at: Point) => void; onPress?: (at: Point) => void; children?: ReactNode
}) {
  const [open, setOpen] = useState(false)
  const layer = useContext(TipLayer)
  const ref = useRef<View>(null)
  const id = useRef(++tipIds).current
  const bubble = (
    <View style={{
      width: TIP_W, backgroundColor: x.c.surface2, borderColor: x.c.border, borderWidth: 1, borderRadius: 10, paddingVertical: 10, paddingHorizontal: 12, gap: 4,
      boxShadow: '0 6px 20px rgba(0,0,0,0.28)',
    }}>{typeof content === 'string' ? <Text style={{ color: x.c.foreground, fontSize: 12, lineHeight: 17 }}>{content}</Text> : content}</View>
  )
  // Re-sent on every render while open, so a bubble over a live run follows its numbers.
  useEffect(() => {
    if (!layer) return
    if (!open) return layer.hide(id)
    ref.current?.measureInWindow((rx, ry, w, h) => layer.show({ id, rect: { x: rx, y: ry, w, h }, align, below, node: bubble }))
  })
  useEffect(() => () => layer?.hide(id), [layer, id])
  return (
    <Pressable ref={ref} onHoverIn={() => setOpen(true)} onHoverOut={() => setOpen(false)}
      onPress={onPress ? e => onPress(pointOf(e)) : () => setOpen(o => !o)} onLongPress={onPress ? () => setOpen(o => !o) : undefined}
      {...menuProps(onMenu && (at => { setOpen(false); onMenu(at) }))}
      style={[style, open && !layer ? { zIndex: 50 } : null]}>
      {children}
      {open && !layer ? (
        <View pointerEvents="none" style={{ position: 'absolute', [below ? 'top' : 'bottom']: '100%', [below ? 'marginTop' : 'marginBottom']: 6, [align]: 0, zIndex: 50 }}>
          {bubble}
        </View>
      ) : null}
    </Pressable>
  )
}

export const Why = ({ x, text, align = 'left', below }: { x: Ctx; text: string; align?: 'left' | 'right'; below?: boolean }) => (
  <Tip x={x} content={text} align={align} below={below} style={{ padding: 2 }}>
    <Icon name="Info" size={14} color={x.c.foregroundMuted} />
  </Tip>
)

export function KindBadge({ x, kind, size = 22 }: { x: Ctx; kind: Kind; size?: number }) {
  const bg = kindColor(x, kind)
  return (
    <View style={{ width: size, height: size, borderRadius: 6, backgroundColor: bg, alignItems: 'center', justifyContent: 'center' }}>
      <Icon name={KIND_ICON[kind]} size={Math.round(size * 0.6)} color={inkOn(bg)} />
    </View>
  )
}

/** A running run's time left or a waiting run's time to start, as a range when the guesses differ. */
export function etaText(x: Ctx, s: Span): string | null {
  const e = s.eta
  if (!e) return null
  if (s.state === 'running') {
    if (e.over) {
      // A multiple of a usual time read off a handful of other runs says more about the guess than the run.
      const ratio = e.usual && (e.basis !== 'kind' || e.n >= 5) ? (x.now - s.start) / 1000 / e.usual : null
      return ratio ? x.t('eta.overBy', { r: ratio < 10 ? ratio.toFixed(1) : Math.round(ratio), d: dur(x, e.usual!) }) : x.t('eta.over')
    }
    if (e.hi < 5) return x.t('eta.soon')
  } else if (e.hi < 5) return x.t('eta.next')
  const a = dur(x, e.lo), b = dur(x, e.hi)
  const [one, range] = s.state === 'running' ? ['eta.left', 'eta.leftRange'] : ['eta.start', 'eta.startRange']
  return a === b || e.lo < 5 ? x.t(one, { d: b }) : x.t(range, { a, b })
}

/** A running run's progress: "691 / 1,481 files · 47%", "23%", or "~60% by usual time". */
export function progressText(x: Ctx, s: Span): string | null {
  const p = s.state === 'running' ? s.progress : null
  if (!p) return null
  if (p.basis === 'time' && s.eta?.over) return null // past its usual time, a percentage of it says nothing
  const pct = Math.floor(p.pct * 100)
  return p.basis === 'files' ? x.t('progress.files', { done: p.done?.toLocaleString(x.locale), total: p.total?.toLocaleString(x.locale), pct }) : x.t(`progress.${p.basis}`, { pct })
}

/** A 3 px bar along the bottom of a running slot: solid for progress read from the run's output, faint for a time guess. */
export const ProgressStrip = ({ s, ink }: { s: Span; ink: string }) => (s.state === 'running' && s.progress ? (
  // Past its long guess, a time strip would sit full; it shows how many usual times have passed instead.
  s.progress.basis === 'time' && s.eta?.over ? <OverStrip s={s} ink={ink} /> : (
  <View pointerEvents="none" style={{ position: 'absolute', left: 0, bottom: 0, height: 3, width: `${Math.max(0, Math.min(1, s.progress.pct)) * 100}%`,
    backgroundColor: ink, opacity: s.progress.basis === 'time' ? 0.4 : 0.9 }} />)
) : null)

/** A full strip cut into one piece per usual time elapsed (up to five). */
function OverStrip({ s, ink }: { s: Span; ink: string }) {
  const times = s.eta?.usual ? Math.min(5, Math.floor((Date.now() - s.start) / 1000 / s.eta.usual)) : 0
  return (
    <View pointerEvents="none" style={{ position: 'absolute', left: 0, right: 0, bottom: 0, height: 3, flexDirection: 'row', gap: 2 }}>
      {Array.from({ length: Math.max(1, times) }, (_, i) => <View key={i} style={{ flex: 1, backgroundColor: ink, opacity: 0.9 }} />)}
    </View>
  )
}

export function RunTip({ x, s }: { x: Ctx; s: Span }) {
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
        {s.tokens ? <Text style={{ color: x.c.foregroundMuted, fontSize: 12 }}>{x.t('tip.slots', { count: s.tokens })}</Text> : null}
      </View>
      {project(s.cwd) ? <Text numberOfLines={1} style={{ color: x.c.foreground, fontSize: 12 }}>{project(s.cwd)}</Text> : null}
      <Text style={{ color: x.c.foregroundMuted, fontSize: 12, ...NUM }}>{[where, ...timing].filter(Boolean).join(' · ')}</Text>
      {s.state === 'done' ? (
        <Text style={{ color: s.code ? x.c.statusDanger : x.c.statusSuccess, fontSize: 12 }}>{s.code ? x.t('tip.failed', { code: s.code }) : x.t('tip.ok')}</Text>
      ) : null}
      {etaText(x, s) ? (
        <View style={{ gap: 1 }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
            <Icon name="Timer" size={12} color={s.eta?.over ? x.c.statusWarning : x.c.foreground} />
            <Text style={{ flexShrink: 1, color: s.eta?.over ? x.c.statusWarning : x.c.foreground, fontSize: 12, ...NUM }}>{etaText(x, s)}</Text>
          </View>
          <Text style={{ marginLeft: 18, color: x.c.foregroundMuted, fontSize: 11 }}>{x.t(`eta.basis.${s.eta?.basis ?? 'none'}`, { count: s.eta?.n ?? 0 })}</Text>
        </View>
      ) : null}
      {progressText(x, s) ? (
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
          <Icon name="Gauge" size={12} color={x.c.foreground} />
          <Text style={{ color: x.c.foreground, fontSize: 12, ...NUM }}>{progressText(x, s)}</Text>
        </View>
      ) : null}
      <Text numberOfLines={3} style={{ color: x.c.foregroundMuted, fontSize: 11, fontFamily: 'Menlo' }}>{shortCmd(s.cmd)}</Text>
      {s.note ? <Text style={{ color: x.c.statusWarning, fontSize: 11 }}>{s.note}</Text> : null}
    </>
  )
}

export function Panel({ x, icon, title, right, children, flex }: { x: Ctx; icon: string; title: ReactNode; right?: ReactNode; children: ReactNode; flex?: boolean }) {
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

export const Title = ({ x, children }: { x: Ctx; children: ReactNode }) =>
  <Text style={{ color: x.c.foreground, fontSize: 15, fontWeight: '600' }}>{children}</Text>

export function Pill({ x, tone, label }: { x: Ctx; tone: Tone; label: string }) {
  const col = toneColor(x.c, tone)
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 9, paddingVertical: 3, borderRadius: 999, backgroundColor: x.c.surface2 }}>
      <View style={{ width: 7, height: 7, borderRadius: 4, backgroundColor: col }} />
      <Text style={{ color: x.c.foreground, fontSize: 12, fontWeight: '500' }}>{label}</Text>
    </View>
  )
}


export const fmtBytes = (b: number) => {
  const g = b / 2 ** 30
  return g >= 10 ? `${Math.round(g)} GB` : g >= 1 ? `${g.toFixed(1)} GB` : `${Math.round(b / 2 ** 20)} MB`
}

/** Severity of a share against two thresholds. */
export const level = (v: number | null | undefined, warn: number, bad: number): Tone => (v == null || v < warn ? 'good' : v < bad ? 'warn' : 'bad')

export function Segmented<V extends string>({ x, options, value, onChange, tall }: {
  x: Ctx; options: { value: V; label: string; icon?: string }[]; value: V; onChange: (v: V) => void
  /** Buttons at least 36 px high, for a row a finger presses (the screen's tabs). */
  tall?: boolean
}) {
  return (
    <View style={{ flexDirection: 'row', padding: 2, borderRadius: 8, backgroundColor: x.c.surface2 }}>
      {options.map(o => {
        const on = o.value === value
        return (
          <Pressable key={o.value} accessibilityRole="button" accessibilityState={{ selected: on }} onPress={() => onChange(o.value)}
            style={{ flexDirection: 'row', alignItems: 'center', gap: 5, paddingHorizontal: tall ? 12 : 10, paddingVertical: 4, minHeight: tall ? 36 : undefined, borderRadius: 6,
              backgroundColor: on ? x.c.surface0 : 'transparent', borderWidth: on ? 1 : 0, borderColor: x.c.border }}>
            {o.icon ? <Icon name={o.icon} size={13} color={on ? x.c.foreground : x.c.foregroundMuted} /> : null}
            <Text numberOfLines={1} style={{ color: on ? x.c.foreground : x.c.foregroundMuted, fontSize: tall ? 13 : 12, fontWeight: on ? '600' : '400' }}>{o.label}</Text>
          </Pressable>
        )
      })}
    </View>
  )
}

export function Meter({ x, value, tone, height = 5 }: { x: Ctx; value: number | null; tone: Tone; height?: number }) {
  return (
    <View style={{ height, borderRadius: height / 2, backgroundColor: x.c.surface2, overflow: 'hidden' }}>
      <View style={{ width: `${Math.max(0, Math.min(1, value ?? 0)) * 100}%`, height, borderRadius: height / 2, backgroundColor: toneColor(x.c, tone) }} />
    </View>
  )
}

export interface Layer { label: string; color: string; values: (number | null)[] }

/**
 * Columns over time, stacked when given several layers, scaled to `max`. The pointer position (shared through
 * `hoverT`, so charts side by side follow one another) draws a crosshair and a readout of every layer.
 */
export function Chart({ x, times, layers, max = 1, height = 72, hoverT, onHover, format, guide, from, to, overlay, stamp, slots = 0 }: {
  x: Ctx; times: number[]; layers: Layer[]; max?: number; height?: number; hoverT: number | null; onHover: (t: number | null) => void
  format: (v: number) => string; guide?: number; from: string; to: string
  /** Columns the full range holds: fewer readings (a sampler that just started) sit at the right at that width
   * instead of stretching over the chart. */
  slots?: number
  /** Draw the layers over one another from the baseline (first behind) instead of stacking them. */
  overlay?: boolean
  /** How the readout names a column's time; a clock time by default. */
  stamp?: (t: number) => string
}) {
  const [width, setWidth] = useState(0)
  const n = times.length
  const pad = Math.max(0, slots - n)
  const total = n + pad
  const at = (px: number) => {
    const k = n && width ? Math.min(n - 1, Math.floor((px / width) * total) - pad) : -1
    return k >= 0 ? k : null
  }
  let i: number | null = null
  if (hoverT != null && n) {
    i = 0
    for (let k = 1; k < n; k++) if (Math.abs(times[k] - hoverT) < Math.abs(times[i] - hoverT)) i = k
  }
  const move = (e: { nativeEvent: { offsetX?: number; locationX?: number } }) => {
    const k = at(e.nativeEvent.offsetX ?? e.nativeEvent.locationX ?? 0)
    onHover(k == null ? null : times[k])
  }
  return (
    <View style={{ gap: 4 }}>
      <View onLayout={e => setWidth(e.nativeEvent.layout.width)} style={{ height, flexDirection: 'row', alignItems: 'flex-end', gap: 1 }}
        onPointerMove={move} onPointerDown={move} onPointerLeave={() => onHover(null)}>
        {guide != null ? <View pointerEvents="none" style={{ position: 'absolute', left: 0, right: 0, bottom: `${(guide / max) * 100}%`, borderTopWidth: 1, borderStyle: 'dashed', borderColor: x.c.border }} /> : null}
        {n === 0 ? <Text style={{ color: x.c.foregroundMuted, fontSize: 12, alignSelf: 'center' }}>…</Text> : null}
        {pad ? <View pointerEvents="none" style={{ flex: pad }} /> : null}
        {times.map((_, k) => (
          <View key={k} pointerEvents="none" style={{ flex: 1, height: '100%', flexDirection: 'column-reverse', gap: 1, opacity: i == null || i === k ? 1 : 0.55 }}>
            {layers.map(l => {
              const v = l.values[k]
              return v ? <View key={l.label} style={{ height: `${Math.min(100, (v / max) * 100)}%`, backgroundColor: l.color, borderRadius: 1.5,
                ...(overlay ? { position: 'absolute', bottom: 0, left: 0, right: 0 } : null) }} /> : null
            })}
          </View>
        ))}
        {i != null ? (
          <>
            <View pointerEvents="none" style={{ position: 'absolute', top: 0, bottom: 0, left: `${((pad + i + 0.5) / total) * 100}%`, width: 1, backgroundColor: x.c.foreground, opacity: 0.6 }} />
            <View pointerEvents="none" style={{
              position: 'absolute', top: -6, [pad + i > total / 2 ? 'right' : 'left']: `${(pad + i > total / 2 ? (n - i - 0.5) / total : (pad + i + 0.5) / total) * 100 + 1}%`,
              backgroundColor: x.c.surface2, borderColor: x.c.border, borderWidth: 1, borderRadius: 8, paddingHorizontal: 8, paddingVertical: 5, gap: 2,
              boxShadow: '0 4px 14px rgba(0,0,0,0.25)', zIndex: 5,
            }}>
              <Text style={{ color: x.c.foregroundMuted, fontSize: 11, ...NUM }}>{stamp ? stamp(times[i]) : clock(x, times[i], true)}</Text>
              {layers.map(l => (
                <View key={l.label} style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                  <View style={{ width: 8, height: 8, borderRadius: 2, backgroundColor: l.color }} />
                  <Text style={{ color: x.c.foreground, fontSize: 12, ...NUM }}>{l.label} {l.values[i] == null ? '–' : format(l.values[i]!)}</Text>
                </View>
              ))}
            </View>
          </>
        ) : null}
      </View>
      <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
        <Text style={{ color: x.c.foregroundMuted, fontSize: 11 }}>{from}</Text>
        <Text style={{ color: x.c.foregroundMuted, fontSize: 11 }}>{to}</Text>
      </View>
    </View>
  )
}

export interface MenuItem { icon: string; label: string; onPress: () => void; confirm?: string; checked?: boolean }

/**
 * A context menu at a point, closed by a press outside or Escape. An item with `confirm` asks again in red
 * on the first press and runs on the second; the armed state drops back after 6 s.
 */
export function ContextMenu({ x, at, title, items, onClose }: { x: Ctx; at: Point | null; title?: string; items: MenuItem[]; onClose: () => void }) {
  const [armed, setArmed] = useState<number | null>(null)
  const win = useWindowDimensions()
  useEffect(() => setArmed(null), [at])
  useEffect(() => {
    if (armed == null) return
    const id = setTimeout(() => setArmed(null), 6_000)
    return () => clearTimeout(id)
  }, [armed])
  if (!at) return null
  const width = 260
  const h = Math.min(win.height - 16, items.length * 36 + (title ? 30 : 0) + 12)
  return (
    <Modal transparent visible animationType="none" onRequestClose={onClose}>
      <Pressable accessibilityRole="button" accessibilityLabel={x.t('menu.close')} onPress={onClose} style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0 }} />
      <View accessibilityRole="menu" style={{
        position: 'absolute', width, maxHeight: h, left: Math.max(8, Math.min(at.x, win.width - width - 8)), top: Math.max(8, Math.min(at.y, win.height - h - 8)),
        backgroundColor: x.c.surface2, borderColor: x.c.border, borderWidth: 1, borderRadius: 10, padding: 6, gap: 2,
        boxShadow: '0 8px 24px rgba(0,0,0,0.3)',
      }}>
        {title ? <Text numberOfLines={1} style={{ color: x.c.foregroundMuted, fontSize: 12, paddingHorizontal: 8, paddingVertical: 6 }}>{title}</Text> : null}
        <ScrollView contentContainerStyle={{ gap: 2 }}>
        {items.map((it, i) => {
          const on = armed === i
          const col = on ? x.c.statusDanger : x.c.foreground
          return (
            <Pressable key={i} accessibilityRole="menuitem"
              onPress={() => { if (it.confirm && !on) return setArmed(i); onClose(); it.onPress() }}
              style={st => ({ flexDirection: 'row', alignItems: 'center', gap: 8, height: 34, paddingHorizontal: 8, borderRadius: 6,
                backgroundColor: (st as { hovered?: boolean }).hovered || st.pressed ? x.c.surface1 : 'transparent' })}>
              <Icon name={on ? 'TriangleAlert' : it.checked ? 'Check' : it.icon} size={15} color={on ? col : it.checked ? x.c.accent : x.c.foregroundMuted} />
              <Text numberOfLines={1} style={{ flex: 1, color: col, fontSize: 13, fontWeight: on ? '600' : '400' }}>{on ? it.confirm : it.label}</Text>
            </Pressable>
          )
        })}
        </ScrollView>
      </View>
    </Modal>
  )
}

/** This Mac and each node by its ssh host, as the tabs that read one machine at a time pick it. */
export function MachinePicker({ x, value, nodes, onChange }: { x: Ctx; value: string; nodes: string[]; onChange: (m: string) => void }) {
  return (
    <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ flexGrow: 0, maxWidth: '100%' }}>
      <Segmented x={x} value={value} onChange={onChange}
        options={[{ value: 'mac', label: x.t('procs.mac'), icon: 'Monitor' }, ...nodes.map(h => ({ value: h, label: h, icon: 'Server' }))]} />
    </ScrollView>
  )
}

/** Pause/resume for a tab's polling; the live dot hides while paused or held (a menu open). */
export function LiveToggle({ x, paused, held, onToggle, label }: { x: Ctx; paused: boolean; held?: boolean; onToggle: () => void; label?: string }) {
  return (
    <>
      <Pressable accessibilityRole="button" onPress={onToggle}
        style={{ flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 10, paddingVertical: 5, borderRadius: 8, borderWidth: 1, borderColor: x.c.border }}>
        <Icon name={paused ? 'Play' : 'Pause'} size={13} color={x.c.foregroundMuted} />
        <Text style={{ color: x.c.foregroundMuted, fontSize: 12 }}>{x.t(paused ? 'live.resume' : 'live.pause')}</Text>
      </Pressable>
      {!paused && !held ? (
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
          <View style={{ width: 7, height: 7, borderRadius: 4, backgroundColor: x.c.statusSuccess }} />
          <Text style={{ color: x.c.foregroundMuted, fontSize: 12 }}>{label ?? x.t('live.on')}</Text>
        </View>
      ) : null}
    </>
  )
}
