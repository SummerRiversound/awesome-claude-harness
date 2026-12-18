import { Icon } from '@getpaseo/plugin/client/ui'
import { type ReactNode, useState } from 'react'
import { Pressable, Text, View } from 'react-native'
import type { Machine, Sample } from '../shared/metrics'
import { Chart, type Ctx, dur, fmtBytes, type Layer, level, Meter, NUM, Tip, type Tone, toneColor } from './kit'

type Detail = 'cpu' | 'memory' | 'swap' | 'disk'
// Series colours: slots 1-3 of the same colour-blind-safe palette the run kinds use.
const SERIES: [string, string][] = [['#257de0', '#338ced'], ['#f47230', '#e76624'], ['#00b894', '#00a888']]
const series = (x: Ctx, i: number) => SERIES[i][x.dark ? 1 : 0]
const pctText = (v: number | null | undefined) => (v == null ? '–' : `${Math.round(v * 100)}%`)

function memTone(m: Sample['memory']): Tone {
  if (!m) return 'good'
  if (m.pressure === 'critical') return 'bad'
  if (m.pressure === 'warning') return 'warn'
  return level(m.used / m.total, 0.8, 0.92)
}

function Tile({ x, icon, label, value, sub, share, tone, on, onPress }: {
  x: Ctx; icon: string; label: string; value: string; sub: string; share: number | null; tone: Tone; on: boolean; onPress: () => void
}) {
  return (
    <Pressable accessibilityRole="button" accessibilityState={{ expanded: on }} onPress={onPress}
      style={{ flex: 1, minWidth: 120, gap: 6, padding: 12, borderRadius: 10, borderWidth: 1, borderColor: on ? x.c.foregroundMuted : x.c.border, backgroundColor: on ? x.c.surface2 : 'transparent' }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
        <Icon name={icon} size={13} color={x.c.foregroundMuted} />
        <Text style={{ color: x.c.foregroundMuted, fontSize: 12 }}>{label}</Text>
        {tone !== 'good' ? <View style={{ marginLeft: 'auto', width: 7, height: 7, borderRadius: 4, backgroundColor: toneColor(x.c, tone) }} /> : null}
      </View>
      <Text style={{ color: x.c.foreground, fontSize: 20, fontWeight: '600', letterSpacing: -0.3, ...NUM }}>{value}</Text>
      <Meter x={x} value={share} tone={tone} />
      <Text numberOfLines={1} style={{ color: x.c.foregroundMuted, fontSize: 11, ...NUM }}>{sub}</Text>
    </Pressable>
  )
}

function Row({ x, color, label, value, share }: { x: Ctx; color: string; label: string; value: string; share: number }) {
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
      <View style={{ width: 8, height: 8, borderRadius: 2, backgroundColor: color }} />
      <Text style={{ width: 70, color: x.c.foreground, fontSize: 12 }}>{label}</Text>
      <View style={{ flex: 1, height: 6, borderRadius: 3, backgroundColor: x.c.surface2, overflow: 'hidden' }}>
        <View style={{ width: `${Math.min(100, share * 100)}%`, height: 6, borderRadius: 3, backgroundColor: color }} />
      </View>
      <Text style={{ width: 64, textAlign: 'right', color: x.c.foreground, fontSize: 12, ...NUM }}>{value}</Text>
    </View>
  )
}

/** One bar per core, its height the share busy; hover names the core. */
function Cores({ x, cores }: { x: Ctx; cores: number[] }) {
  return (
    <View style={{ flexDirection: 'row', gap: 3, height: 44, alignItems: 'flex-end' }}>
      {cores.map((v, i) => (
        <Tip key={i} x={x} align={i > cores.length / 2 ? 'right' : 'left'} content={x.t('m.coreTip', { n: i + 1, pct: Math.round(v * 100) })}
          style={{ flex: 1, height: '100%', justifyContent: 'flex-end', backgroundColor: x.c.surface2, borderRadius: 3, overflow: 'hidden' }}>
          <View style={{ height: `${Math.max(2, v * 100)}%`, backgroundColor: toneColor(x.c, level(v, 0.75, 0.9)), borderRadius: 3 }} />
        </Tip>
      ))}
    </View>
  )
}

function DetailBody({ x, m, s, d }: { x: Ctx; m: Machine; s: Sample | undefined; d: Detail }) {
  const mem = s?.memory
  if (d === 'cpu') {
    return (
      <View style={{ gap: 8 }}>
        {s?.cores ? <Cores x={x} cores={s.cores} /> : null}
        <Text style={{ color: x.c.foregroundMuted, fontSize: 12, ...NUM }}>
          {s?.load ? x.t('m.load', { a: s.load[0].toFixed(1), b: s.load[1].toFixed(1), c: s.load[2].toFixed(1) }) : ''}
          {m.coreCount && s?.load ? ` · ${x.t('m.perCore', { v: (s.load[0] / m.coreCount).toFixed(1) })}` : ''}
        </Text>
      </View>
    )
  }
  if (d === 'memory' && mem) {
    const parts = mem.app != null
      ? [[x.t('m.app'), mem.app], [x.t('m.wired'), mem.wired ?? 0], [x.t('m.compressed'), mem.compressed ?? 0], [x.t('m.cached'), mem.cached]] as const
      : [[x.t('m.used'), mem.used], [x.t('m.cached'), mem.cached]] as const
    return (
      <View style={{ gap: 8 }}>
        {parts.map(([label, v], i) => <Row key={label} x={x} color={i < 3 ? series(x, i) : x.c.foregroundMuted} label={label} value={fmtBytes(v)} share={v / mem.total} />)}
        {mem.pressure ? <Text style={{ color: x.c.foregroundMuted, fontSize: 12 }}>{x.t(`m.pressure.${mem.pressure}`)}</Text> : null}
      </View>
    )
  }
  if (d === 'swap' && mem) {
    return <Text style={{ color: x.c.foregroundMuted, fontSize: 12, ...NUM }}>{mem.swapTotal ? x.t('m.swapLine', { used: fmtBytes(mem.swapUsed), total: fmtBytes(mem.swapTotal) }) : x.t('m.swapNone')}</Text>
  }
  if (d === 'disk' && m.disk) {
    return <Text style={{ color: x.c.foregroundMuted, fontSize: 12, ...NUM }}>{x.t('m.diskLine', { mount: m.disk.mount, used: fmtBytes(m.disk.used), free: fmtBytes(m.disk.total - m.disk.used) })}</Text>
  }
  return null
}

/** A machine's resources now (tiles that open details) and over the chosen range (charts that follow the pointer). */
export function MachineMetrics({ x, m, hoverT, onHover, from, columns, children }: {
  x: Ctx; m: Machine; hoverT: number | null; onHover: (t: number | null) => void; from: string
  /** Columns the range holds when its history is full. */
  columns: number; children?: ReactNode
}) {
  const [open, setOpen] = useState<Detail | null>(null)
  const s = m.history[m.history.length - 1]
  const mem = s?.memory
  const times = m.history.map(h => h.t)
  const toggle = (d: Detail) => setOpen(o => (o === d ? null : d))
  const memLayers: Layer[] = mem?.app != null
    ? [
        { label: x.t('m.app'), color: series(x, 0), values: m.history.map(h => (h.memory?.app ?? null) && h.memory!.app! / h.memory!.total) },
        { label: x.t('m.wired'), color: series(x, 1), values: m.history.map(h => (h.memory?.wired ?? null) && h.memory!.wired! / h.memory!.total) },
        { label: x.t('m.compressed'), color: series(x, 2), values: m.history.map(h => (h.memory?.compressed ?? null) && h.memory!.compressed! / h.memory!.total) },
      ]
    : [{ label: x.t('m.used'), color: series(x, 0), values: m.history.map(h => h.memory && h.memory.used / h.memory.total) }]
  const swapShare = mem?.swapTotal ? mem.swapUsed / mem.swapTotal : null
  const diskShare = m.disk ? m.disk.used / m.disk.total : null

  if (!m.online) {
    return (
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, padding: 12, borderRadius: 10, backgroundColor: x.c.surface2 }}>
        <Icon name="WifiOff" size={16} color={x.c.statusDanger} />
        <Text style={{ color: x.c.foreground, fontSize: 13 }}>{x.t('m.offline')}</Text>
      </View>
    )
  }
  return (
    <View style={{ gap: 14 }}>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
        <Tile x={x} icon="Cpu" label={x.t('m.cpu')} value={pctText(s?.cpu)} share={s?.cpu ?? null} tone={level(s?.cpu, 0.75, 0.9)}
          sub={m.coreCount ? x.t('m.cores', { count: m.coreCount }) : ''} on={open === 'cpu'} onPress={() => toggle('cpu')} />
        <Tile x={x} icon="MemoryStick" label={x.t('m.memory')} value={mem ? pctText(mem.used / mem.total) : '–'} share={mem ? mem.used / mem.total : null} tone={memTone(mem)}
          sub={mem ? `${fmtBytes(mem.used)} / ${fmtBytes(mem.total)}` : ''} on={open === 'memory'} onPress={() => toggle('memory')} />
        <Tile x={x} icon="ArrowLeftRight" label={x.t('m.swap')} value={mem ? fmtBytes(mem.swapUsed) : '–'} share={swapShare} tone={level(swapShare, 0.5, 0.8)}
          sub={mem?.swapTotal ? x.t('m.of', { total: fmtBytes(mem.swapTotal) }) : x.t('m.swapNone')} on={open === 'swap'} onPress={() => toggle('swap')} />
        <Tile x={x} icon="HardDrive" label={x.t('m.disk')} value={pctText(diskShare)} share={diskShare} tone={level(diskShare, 0.85, 0.95)}
          sub={m.disk ? x.t('m.freeOf', { free: fmtBytes(m.disk.total - m.disk.used) }) : ''} on={open === 'disk'} onPress={() => toggle('disk')} />
      </View>
      {open ? (
        <View style={{ padding: 12, borderRadius: 10, backgroundColor: x.c.surface2 }}>
          <DetailBody x={x} m={m} s={s} d={open} />
        </View>
      ) : null}
      {children}
      <View style={{ gap: 6 }}>
        <Text style={{ color: x.c.foregroundMuted, fontSize: 12 }}>{x.t('m.cpuChart')}</Text>
        <Chart x={x} times={times} layers={[{ label: x.t('m.cpu'), color: series(x, 0), values: m.history.map(h => h.cpu) }]}
          hoverT={hoverT} onHover={onHover} format={pctText} guide={0.9} from={from} slots={columns} to={x.t('cpu.now')} height={64} />
      </View>
      <View style={{ gap: 6 }}>
        <Text style={{ color: x.c.foregroundMuted, fontSize: 12 }}>{x.t('m.memChart')}</Text>
        <Chart x={x} times={times} layers={memLayers} hoverT={hoverT} onHover={onHover} format={pctText} from={from} slots={columns} to={x.t('cpu.now')} height={64} />
      </View>
      {m.uptime ? <Text style={{ color: x.c.foregroundMuted, fontSize: 11 }}>{[m.model, x.t('m.up', { d: dur(x, m.uptime) })].filter(Boolean).join(' · ')}</Text> : null}
    </View>
  )
}

