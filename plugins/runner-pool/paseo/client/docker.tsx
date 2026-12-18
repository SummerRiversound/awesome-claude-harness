import { openExternalUrl, useRpc } from '@getpaseo/plugin/client'
import { copyText, Icon, ScrollView, useToast } from '@getpaseo/plugin/client/ui'
import { keepPreviousData, useMutation, useQuery } from '@tanstack/react-query'
import { type ReactNode, useEffect, useRef, useState } from 'react'
import { Pressable, Text, View } from 'react-native'
import {
  type ActOutput, type Action, type Container, dockerControlRpc, dockerEngineRpc, dockerImageRemoveRpc, dockerLogsRpc, dockerPruneRpc, dockerReadRpc,
  type DockerView, type Image, type Published, type Usage,
} from '../shared/docker'
import type { MachineId } from '../shared/processes'
import {
  type Ctx, ContextMenu, ctxOf, dur, fmtBytes, LiveToggle, machineName, MachinePicker, readFailed, menuProps, type MenuItem, Meter, NUM, PALETTE, Panel, Pill,
  type Point, pointOf, Tip, Title, type Tone, toneColor, Why,
} from './kit'
import { ArmButton, hov, Notice, type P } from './processes'
import type { TabProps } from './tabs'

const RUNNING = new Set(['running', 'restarting', 'paused'])
const STATE_TONE: Record<string, Tone> = { running: 'good', restarting: 'warn', paused: 'warn', exited: 'bad', dead: 'bad' }
const START_WAIT = 120_000

function StateDot({ x, c }: { x: Ctx; c: Container }) {
  const tone = c.state === 'exited' && c.exitCode === 0 ? null : STATE_TONE[c.state]
  return <View style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: tone ? toneColor(x.c, tone) : x.c.border }} />
}

function lifeOf(x: Ctx, c: Container): string {
  if (RUNNING.has(c.state)) return c.up != null ? x.t('docker.up', { d: dur(x, c.up) }) : c.status
  if (c.ago != null) return c.exitCode ? x.t('docker.exitedCode', { d: dur(x, c.ago), code: c.exitCode }) : x.t('docker.exited', { d: dur(x, c.ago) })
  return c.state === 'created' ? x.t('docker.created') : c.status
}

/** A published port; press opens its row in the Ports tab. */
function PortLink({ x, p, live, onPress }: { x: Ctx; p: Published; live: boolean; onPress: () => void }) {
  return (
    <Tip x={x} content={x.t('docker.portTip', { host: p.host, port: p.port })} onPress={onPress}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4, paddingHorizontal: 7, paddingVertical: 1, borderRadius: 999, borderWidth: 1, borderColor: x.c.border, opacity: live ? 1 : 0.5 }}>
        <View style={{ width: 6, height: 6, borderRadius: 3, backgroundColor: p.local ? x.c.foregroundMuted : x.c.statusWarning }} />
        <Text style={{ color: x.c.foreground, fontSize: 12, ...NUM }}>{p.host}</Text>
        {p.proto === 'udp' ? <Text style={{ color: x.c.foregroundMuted, fontSize: 10 }}>UDP</Text> : null}
      </View>
    </Tip>
  )
}

const pct = (v: number | null) => (v == null ? '–' : `${v >= 10 ? Math.round(v) : v.toFixed(1)}%`)

function ContainerRow({ x, c, compact, active, onMenu, onPort }: {
  x: Ctx; c: Container; compact: boolean; active: boolean; onMenu: (c: Container, at: Point) => void; onPort: (p: Published) => void
}) {
  const ports = c.ports.length ? (
    <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 4 }}>{c.ports.map(p => <PortLink key={`${p.host}/${p.proto}`} x={x} p={p} live={RUNNING.has(c.state)} onPress={() => onPort(p)} />)}</View>
  ) : <Text style={{ color: x.c.foregroundMuted, fontSize: 12 }}>–</Text>
  const name = (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, minWidth: 0 }}>
      <StateDot x={x} c={c} />
      <Text numberOfLines={1} style={{ flexShrink: 1, color: x.c.foreground, fontSize: 13, fontWeight: '500' }}>{c.name}</Text>
      {c.health ? <Text style={{ color: c.health === 'unhealthy' ? x.c.statusDanger : x.c.foregroundMuted, fontSize: 11 }}>{x.t(`docker.health.${c.health}`)}</Text> : null}
    </View>
  )
  const mem = c.mem != null ? fmtBytes(c.mem) : '–'
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={c.name} onPress={e => onMenu(c, pointOf(e))} {...menuProps(at => onMenu(c, at))}
      style={st => ({ paddingHorizontal: 8, paddingVertical: compact ? 8 : 6, borderRadius: 7, backgroundColor: active || hov(st) ? x.c.surface2 : 'transparent' })}>
      {compact ? (
        <View style={{ gap: 4 }}>
          {name}
          <Text numberOfLines={1} style={{ color: x.c.foregroundMuted, fontSize: 12, marginLeft: 16 }}>{c.image}</Text>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, marginLeft: 16, flexWrap: 'wrap' }}>
            {c.ports.length ? ports : null}
            <Text style={{ color: x.c.foregroundMuted, fontSize: 12, ...NUM }}>{[RUNNING.has(c.state) ? `${pct(c.cpu)} · ${mem}` : null, lifeOf(x, c)].filter(Boolean).join(' · ')}</Text>
          </View>
        </View>
      ) : (
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
          <View style={{ flex: 1.6, minWidth: 0 }}>{name}</View>
          <Text numberOfLines={1} style={{ flex: 1.3, color: x.c.foregroundMuted, fontSize: 12 }}>{c.image}</Text>
          <View style={{ flex: 1.2 }}>{ports}</View>
          <Text style={{ width: 56, textAlign: 'right', color: x.c.foreground, fontSize: 13, ...NUM }}>{pct(c.cpu)}</Text>
          <Text style={{ width: 70, textAlign: 'right', color: x.c.foreground, fontSize: 13, ...NUM }}>{mem}</Text>
          <Text numberOfLines={1} style={{ width: 132, textAlign: 'right', color: x.c.foregroundMuted, fontSize: 12, ...NUM }}>{lifeOf(x, c)}</Text>
        </View>
      )}
    </Pressable>
  )
}

function ContainerHeader({ x }: { x: Ctx }) {
  const h = (k: string, style: object) => <Text style={{ color: x.c.foregroundMuted, fontSize: 12, ...style }}>{x.t(`docker.col.${k}`)}</Text>
  return (
    <View style={{ flexDirection: 'row', gap: 12, paddingHorizontal: 8, paddingBottom: 6, borderBottomWidth: 1, borderColor: x.c.border }}>
      {h('name', { flex: 1.6 })}{h('image', { flex: 1.3 })}{h('ports', { flex: 1.2 })}
      {h('cpu', { width: 56, textAlign: 'right' })}{h('mem', { width: 70, textAlign: 'right' })}{h('up', { width: 132, textAlign: 'right' })}
    </View>
  )
}

/** One compose project (or Testcontainers, or the ones started by hand), collapsible, with its running count and load. */
function Project({ x, id, list, open, onToggle, children }: { x: Ctx; id: string | null; list: Container[]; open: boolean; onToggle: () => void; children: ReactNode }) {
  const running = list.filter(c => RUNNING.has(c.state))
  const cpu = running.reduce((n, c) => n + (c.cpu ?? 0), 0)
  const mem = running.reduce((n, c) => n + (c.mem ?? 0), 0)
  const label = id == null ? x.t('docker.standalone') : id === 'testcontainers' ? x.t('docker.testcontainers') : id
  return (
    <View style={{ gap: 2 }}>
      <Pressable accessibilityRole="button" accessibilityState={{ expanded: open }} onPress={onToggle}
        style={st => ({ flexDirection: 'row', alignItems: 'center', gap: 8, paddingVertical: 6, paddingHorizontal: 6, borderRadius: 7, backgroundColor: hov(st) ? x.c.surface2 : 'transparent' })}>
        <Icon name={open ? 'ChevronDown' : 'ChevronRight'} size={14} color={x.c.foregroundMuted} />
        <Icon name={id == null ? 'Box' : id === 'testcontainers' ? 'FlaskConical' : 'Layers'} size={14} color={x.c.foreground} />
        <Text numberOfLines={1} style={{ flexShrink: 1, color: x.c.foreground, fontSize: 13, fontWeight: '600' }}>{label}</Text>
        <Text style={{ color: x.c.foregroundMuted, fontSize: 12, ...NUM }}>{x.t('docker.groupLine', { n: running.length, total: list.length })}</Text>
        <View style={{ flex: 1 }} />
        {running.length ? <Text style={{ color: x.c.foregroundMuted, fontSize: 12, ...NUM }}>{`${pct(cpu)} · ${fmtBytes(mem)}`}</Text> : null}
      </Pressable>
      {open ? <View style={{ gap: 1, marginLeft: 6 }}>{children}</View> : null}
    </View>
  )
}

const stamp = (x: Ctx, line: string) => {
  const m = line.match(/^(\d{4}-\d\d-\d\dT[\d:.]+Z)\s?(.*)$/)
  if (!m) return { at: '', text: line }
  const d = new Date(m[1])
  return { at: Number.isNaN(d.getTime()) ? '' : d.toLocaleTimeString(x.locale, { hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false }), text: m[2] }
}

function SmallButton({ x, icon, label, onPress }: { x: Ctx; icon: string; label: string; onPress: () => void }) {
  return (
    <Pressable accessibilityRole="button" onPress={onPress}
      style={st => ({ flexDirection: 'row', alignItems: 'center', gap: 5, paddingHorizontal: 9, paddingVertical: 4, borderRadius: 7, borderWidth: 1, borderColor: x.c.border, backgroundColor: hov(st) ? x.c.surface2 : 'transparent' })}>
      <Icon name={icon} size={12} color={x.c.foregroundMuted} />
      <Text style={{ color: x.c.foreground, fontSize: 12 }}>{label}</Text>
    </Pressable>
  )
}

function Logs({ x, machine, c, onClose }: { x: Ctx; machine: MachineId; c: Container; onClose: () => void }) {
  const read = useRpc(dockerLogsRpc)
  const toast = useToast()
  const q = useQuery({ queryKey: ['runner-pool', 'docker-logs', machine, c.id], queryFn: () => read({ machine, id: c.id, name: c.name }) })
  const lines = q.data?.lines ?? []
  const box = useRef<{ scrollToEnd: (o?: { animated?: boolean }) => void } | null>(null)
  return (
    <Panel x={x} icon="ScrollText" title={<><Title x={x}>{x.t('docker.logs.title')}</Title><Text numberOfLines={1} style={{ flexShrink: 1, color: x.c.foregroundMuted, fontSize: 13 }}>{c.name}</Text></>}
      right={(
        <View style={{ flexDirection: 'row', gap: 6 }}>
          <SmallButton x={x} icon="Copy" label={x.t('docker.logs.copy')} onPress={() => { copyText(lines.join('\n')).then(() => toast.show(x.t('docker.logs.copied')), () => toast.show(x.t('ports.copyFailed'))) }} />
          <SmallButton x={x} icon="RefreshCw" label={x.t('docker.logs.refresh')} onPress={() => void q.refetch()} />
          <SmallButton x={x} icon="X" label={x.t('docker.logs.close')} onPress={onClose} />
        </View>
      )}>
      <Text style={{ color: x.c.foregroundMuted, fontSize: 12 }}>
        {q.isFetching && !q.data ? x.t('docker.logs.loading') : q.data?.error ? x.t('docker.out.failed', { msg: q.data.error }) : x.t('docker.logs.last', { count: lines.length })}
      </Text>
      <ScrollView ref={box as never} onContentSizeChange={() => box.current?.scrollToEnd({ animated: false })} style={{ maxHeight: 360, borderRadius: 8, borderWidth: 1, borderColor: x.c.border, backgroundColor: x.c.surface0 }} contentContainerStyle={{ padding: 10, gap: 1 }}>
        {lines.length === 0 && q.data ? <Text style={{ color: x.c.foregroundMuted, fontSize: 12 }}>{x.t('docker.logs.empty')}</Text> : null}
        {lines.map((l, i) => {
          const s = stamp(x, l)
          return (
            <Text key={i} selectable style={{ color: x.c.foreground, fontSize: 11, lineHeight: 16, fontFamily: 'Menlo' }}>
              {s.at ? <Text style={{ color: x.c.foregroundMuted }}>{`${s.at}  `}</Text> : null}{s.text}
            </Text>
          )
        })}
      </ScrollView>
    </Panel>
  )
}

const KIND_ORDER: Usage['kind'][] = ['images', 'containers', 'volumes', 'cache']

function Disk({ x, usage, danglingSize, dangling, stopped, onPrune }: {
  x: P; usage: Usage[]; danglingSize: number; dangling: number; stopped: number; onPrune: (what: 'containers' | 'images') => void
}) {
  const by = new Map(usage.map(u => [u.kind, u]))
  const kinds = KIND_ORDER.filter(k => by.has(k))
  const total = usage.reduce((n, u) => n + u.size, 0) || 1
  const color = (i: number) => PALETTE[i][x.dark ? 1 : 0]
  const containersReclaim = by.get('containers')?.reclaimable ?? 0
  return (
    <Panel x={x} icon="HardDrive" flex title={<><Title x={x}>{x.t('docker.disk.title')}</Title><Why x={x} text={x.t('docker.disk.why')} /></>}
      right={<Text style={{ color: x.c.foregroundMuted, fontSize: 12, ...NUM }}>{x.t('docker.disk.total', { size: fmtBytes(total) })}</Text>}>
      <View style={{ flexDirection: 'row', height: 14, gap: 2, borderRadius: 4, backgroundColor: x.c.surface2 }}>
        {kinds.map((k, i) => {
          const u = by.get(k)!
          return u.size / total < 0.004 ? null : (
            <Tip key={k} x={x} below align={i > 1 ? 'right' : 'left'} style={{ width: `${(u.size / total) * 100}%` }}
              content={`${x.t(`docker.disk.${k}`)} · ${fmtBytes(u.size)} · ${x.t('docker.disk.reclaim', { size: fmtBytes(u.reclaimable) })}`}>
              <View style={{ height: 14, borderRadius: 4, backgroundColor: color(i) }} />
            </Tip>
          )
        })}
      </View>
      <View style={{ gap: 10 }}>
        {kinds.map((k, i) => {
          const u = by.get(k)!
          return (
            <View key={k} style={{ gap: 5 }}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                <View style={{ width: 10, height: 10, borderRadius: 3, backgroundColor: color(i) }} />
                <Text style={{ color: x.c.foreground, fontSize: 13 }}>{x.t(`docker.disk.${k}`)}</Text>
                {k === 'volumes' ? <Why x={x} text={x.t('docker.disk.volumesWhy')} /> : null}
                <Text style={{ color: x.c.foregroundMuted, fontSize: 12, ...NUM }}>{k === 'cache' ? '' : x.t('docker.disk.inUse', { active: u.active, total: u.total })}</Text>
                <View style={{ flex: 1 }} />
                <Text style={{ color: x.c.foreground, fontSize: 13, ...NUM }}>{fmtBytes(u.size)}</Text>
              </View>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, marginLeft: 18 }}>
                <View style={{ flex: 1 }}><Meter x={x} value={u.size ? u.reclaimable / u.size : 0} tone="warn" height={4} /></View>
                <Text style={{ width: 150, textAlign: 'right', color: u.reclaimable > 0 && k !== 'volumes' ? x.c.statusWarning : x.c.foregroundMuted, fontSize: 12, ...NUM }}>
                  {x.t('docker.disk.reclaim', { size: fmtBytes(u.reclaimable) })}
                </Text>
              </View>
            </View>
          )
        })}
      </View>
      {stopped || dangling ? (
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
          {stopped ? <ArmButton x={x} icon="Trash2" label={x.t('docker.disk.pruneContainers', { size: fmtBytes(containersReclaim) })} armed={x.t('docker.disk.confirmContainers')} onConfirm={() => onPrune('containers')} /> : null}
          {dangling ? <ArmButton x={x} icon="Trash2" label={x.t('docker.disk.pruneImages', { size: fmtBytes(danglingSize) })} armed={x.t('docker.disk.confirmImages')} onConfirm={() => onPrune('images')} /> : null}
        </View>
      ) : null}
    </Panel>
  )
}

type ImgKey = 'repo' | 'tag' | 'size' | 'since' | 'used'
const IMG_COLS: { key: ImgKey; flex?: number; width?: number; right?: boolean }[] = [
  { key: 'repo', flex: 2 }, { key: 'tag', flex: 1 }, { key: 'size', width: 70, right: true }, { key: 'used', width: 76, right: true }, { key: 'since', width: 104, right: true },
]

function Images({ x, images, compact, menuId, onMenu }: { x: Ctx; images: Image[]; compact: boolean; menuId: string | null; onMenu: (im: Image, at: Point) => void }) {
  const [sort, setSort] = useState<{ key: ImgKey; desc: boolean }>({ key: 'size', desc: true })
  const [all, setAll] = useState(false)
  const val = (im: Image): string | number => sort.key === 'size' ? im.size : sort.key === 'used' ? im.containers
    : sort.key === 'since' ? im.since : sort.key === 'repo' ? (im.dangling ? '~' : im.repo.toLowerCase()) : im.tag
  const sorted = [...images].sort((a, b) => {
    const [p, q] = [val(a), val(b)]
    const n = typeof p === 'string' ? p.localeCompare(q as string) : p - (q as number)
    return (sort.desc ? -n : n) || b.size - a.size
  })
  const shown = all ? sorted : sorted.slice(0, 15)
  const by = (key: ImgKey) => setSort(s => (s.key === key ? { key, desc: !s.desc } : { key, desc: key === 'size' || key === 'used' }))
  return (
    <Panel x={x} icon="Layers" flex title={<Title x={x}>{x.t('docker.images.title')}</Title>}
      right={<Text style={{ color: x.c.foregroundMuted, fontSize: 12, ...NUM }}>{x.t('docker.images.count', { count: images.length, size: fmtBytes(images.reduce((n, i) => n + i.size, 0)) })}</Text>}>
      <View style={{ gap: 2 }}>
        <View style={{ flexDirection: 'row', gap: 12, paddingHorizontal: 8, paddingBottom: 6, borderBottomWidth: 1, borderColor: x.c.border }}>
          {IMG_COLS.filter(col => !compact || col.key !== 'since').map(col => {
            const on = sort.key === col.key
            return (
              <Pressable key={col.key} accessibilityRole="button" onPress={() => by(col.key)}
                style={{ flex: col.flex, width: col.width, flexDirection: 'row', alignItems: 'center', gap: 3, justifyContent: col.right ? 'flex-end' : 'flex-start' }}>
                <Text style={{ color: on ? x.c.foreground : x.c.foregroundMuted, fontSize: 12, fontWeight: on ? '600' : '400' }}>{x.t(`docker.images.col.${col.key}`)}</Text>
                {on ? <Icon name={sort.desc ? 'ArrowDown' : 'ArrowUp'} size={12} color={x.c.foreground} /> : null}
              </Pressable>
            )
          })}
        </View>
        {shown.map(im => (
          <Pressable key={`${im.id}:${im.repo}:${im.tag}`} accessibilityRole="button" onPress={e => onMenu(im, pointOf(e))} {...menuProps(at => onMenu(im, at))}
            style={st => ({ flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 8, paddingVertical: 6, borderRadius: 7, backgroundColor: menuId === im.id || hov(st) ? x.c.surface2 : 'transparent' })}>
            <View style={{ flex: 2, flexDirection: 'row', alignItems: 'center', gap: 6, minWidth: 0 }}>
              {im.dangling ? (
                <Tip x={x} content={x.t('docker.images.danglingWhy')}><Pill x={x} tone="warn" label={x.t('docker.images.dangling')} /></Tip>
              ) : <Text numberOfLines={1} style={{ flexShrink: 1, color: x.c.foreground, fontSize: 13 }}>{im.repo}</Text>}
              {im.dangling ? <Text style={{ color: x.c.foregroundMuted, fontSize: 11, fontFamily: 'Menlo' }}>{im.id}</Text> : null}
            </View>
            <Text numberOfLines={1} style={{ flex: 1, color: x.c.foregroundMuted, fontSize: 12 }}>{im.dangling ? '' : im.tag}</Text>
            <Text style={{ width: 70, textAlign: 'right', color: x.c.foreground, fontSize: 13, ...NUM }}>{fmtBytes(im.size)}</Text>
            <Text style={{ width: 76, textAlign: 'right', color: x.c.foregroundMuted, fontSize: 12, ...NUM }}>{im.containers || '–'}</Text>
            {compact ? null : <Text numberOfLines={1} style={{ width: 104, textAlign: 'right', color: x.c.foregroundMuted, fontSize: 12 }}>{im.since}</Text>}
          </Pressable>
        ))}
        {images.length > 15 ? (
          <Pressable accessibilityRole="button" onPress={() => setAll(a => !a)} style={{ alignSelf: 'flex-start', paddingVertical: 8, paddingHorizontal: 8 }}>
            <Text style={{ color: x.c.foreground, fontSize: 13, fontWeight: '500' }}>{all ? x.t('docker.images.fewer') : x.t('docker.images.more', { n: images.length })}</Text>
          </Pressable>
        ) : null}
      </View>
    </Panel>
  )
}

function EnginePill({ x, d, starting }: { x: Ctx; d: DockerView; starting: boolean }) {
  const label = starting && d.engine !== 'running' ? x.t('docker.engine.starting', { app: d.app ?? 'Docker' })
    : d.engine === 'running' ? x.t('docker.engine.running', { v: d.version }) : x.t(`docker.engine.${d.engine}`)
  const tone: Tone = d.engine === 'running' ? 'good' : d.engine === 'stopped' || starting ? 'warn' : 'bad'
  return d.bin ? <Tip x={x} content={x.t('docker.binTip', { bin: d.bin })} align="right"><Pill x={x} tone={tone} label={label} /></Tip> : <Pill x={x} tone={tone} label={label} />
}

type Menu = { kind: 'ctr'; c: Container; at: Point } | { kind: 'img'; im: Image; at: Point }

export function DockerTab({ c, t, locale, compact, arg, go }: TabProps) {
  const [machine, setMachine] = useState<MachineId>('mac')
  const [paused, setPaused] = useState(false)
  const [menu, setMenu] = useState<Menu | null>(null)
  const [logs, setLogs] = useState<Container | null>(null)
  const [notice, setNotice] = useState<{ tone: Tone; text: string } | null>(null)
  const [closed, setClosed] = useState<Set<string>>(new Set())
  const [focus, setFocus] = useState<string | null>(null)
  const [startedAt, setStartedAt] = useState(0)
  const toast = useToast()

  useEffect(() => { // opened from the Ports tab on one container
    if (!arg) return
    const [m, name] = arg.split('|')
    setMachine(m); setFocus(name ?? null)
  }, [arg])

  const read = useRpc(dockerReadRpc)
  const control = useRpc(dockerControlRpc)
  const rmi = useRpc(dockerImageRemoveRpc)
  const pruneRpc = useRpc(dockerPruneRpc)
  const engineRpc = useRpc(dockerEngineRpc)
  const starting = machine === 'mac' && Date.now() - startedAt < START_WAIT
  const q = useQuery({
    queryKey: ['runner-pool', 'docker', machine],
    queryFn: () => read({ machine }),
    refetchInterval: paused || menu ? false : starting ? 3_000 : 10_000,
    placeholderData: keepPreviousData,
  })
  const d = q.data?.machine === machine ? q.data : undefined
  const nodes = q.data?.nodes ?? []
  useEffect(() => {
    if (machine !== 'mac' && q.data && !q.data.nodes.includes(machine)) setMachine('mac')
  }, [machine, q.data])
  useEffect(() => { if (d?.engine === 'running') setStartedAt(0) }, [d?.engine])
  const x: P = { ...ctxOf(c, t, locale, Date.now()), slot: new Map() }

  const say = (r: ActOutput, ok: string, name = '') => {
    const text = r.outcome === 'done' ? ok : r.outcome === 'failed' ? t('docker.out.failed', { msg: r.error ?? '' }) : t(`docker.out.${r.outcome}`, { name })
    setNotice({ tone: r.outcome === 'done' ? 'good' : r.outcome === 'failed' ? 'bad' : 'warn', text })
    void q.refetch()
  }
  const fail = (e: unknown) => setNotice({ tone: 'bad', text: t('docker.out.failed', { msg: (e as Error).message }) })
  const controlM = useMutation({
    mutationFn: ({ ct, action }: { ct: Container; action: Action }) => control({ machine, id: ct.id, name: ct.name, action }),
    onSuccess: (r, { ct, action }) => say(r, t(`docker.out.done.${action}`, { name: ct.name }), ct.name), onError: fail,
  })
  const rmiM = useMutation({
    mutationFn: (im: Image) => rmi({ machine, id: im.id }),
    onSuccess: r => (r.outcome === 'changed' ? (setNotice({ tone: 'warn', text: t('docker.out.rmiChanged') }), void q.refetch()) : say(r, t('docker.out.rmi', { size: fmtBytes(r.reclaimed ?? 0) }))),
    onError: fail,
  })
  const pruneM = useMutation({
    mutationFn: (what: 'containers' | 'images') => pruneRpc({ machine, what }),
    onSuccess: r => say(r, t('docker.out.pruned', { size: fmtBytes(r.reclaimed ?? 0) })), onError: fail,
  })
  const engineM = useMutation({
    mutationFn: () => engineRpc({}),
    onSuccess: r => { if (r.outcome === 'done') { setStartedAt(Date.now()); toast.show(t('docker.out.engine', { app: d?.app ?? 'Docker' })) } else say(r, '', '') },
    onError: fail,
  })

  const copy = (s: string) => copyText(s).then(() => toast.show(t('ports.copied', { text: s })), () => toast.show(t('ports.copyFailed')))
  const toPorts = (p: Published) => go('ports', `${machine}|${p.host}`)
  const ctrItems = (ct: Container): MenuItem[] => {
    const run = RUNNING.has(ct.state)
    const out: MenuItem[] = [{ icon: 'ScrollText', label: t('docker.menu.logs'), onPress: () => setLogs(ct) }]
    if (machine === 'mac' && run) for (const p of ct.ports.filter(p => p.proto === 'tcp').slice(0, 3)) {
      out.push({ icon: 'ExternalLink', label: t('docker.menu.open', { port: p.host }), onPress: () => { openExternalUrl(`http://localhost:${p.host}`).catch(e => toast.show(t('ports.openFailed', { msg: (e as Error).message }))) } })
    }
    if (ct.ports[0]) out.push({ icon: 'Network', label: t('docker.menu.port', { port: ct.ports[0].host }), onPress: () => toPorts(ct.ports[0]) })
    const act = (action: Action, icon: string, confirm: string) => out.push({ icon, label: t(`docker.menu.${action}`), confirm, onPress: () => controlM.mutate({ ct, action }) })
    if (run) {
      act('restart', 'RotateCw', t('docker.menu.restartConfirm', { name: ct.name }))
      act('stop', 'Square', t('docker.menu.stopConfirm', { name: ct.name }))
    } else {
      act('start', 'Play', t('docker.menu.startConfirm', { name: ct.name }))
      act('remove', 'Trash2', t('docker.menu.removeConfirm', { name: ct.name }))
    }
    out.push({ icon: 'Copy', label: t('docker.menu.copyId'), onPress: () => { void copy(ct.id) } })
    return out
  }
  const imgItems = (im: Image): MenuItem[] => [
    ...(im.dangling ? [{ icon: 'Trash2', label: t('docker.menu.rmi'), confirm: t('docker.menu.rmiConfirm', { size: fmtBytes(im.size) }), onPress: () => rmiM.mutate(im) }] : []),
    { icon: 'Copy', label: t('docker.menu.copyId'), onPress: () => { void copy(im.id) } },
  ]

  const groups = new Map<string, Container[]>()
  for (const ct of d?.containers ?? []) {
    const k = ct.project ?? ''
    if (!groups.has(k)) groups.set(k, [])
    groups.get(k)!.push(ct)
  }
  const running = (d?.containers ?? []).filter(ct => RUNNING.has(ct.state)).length
  // projects with something running first, then by name; the hand-started ones last
  const order = [...groups.entries()].sort(([a, la], [b, lb]) => (a === '' ? 1 : 0) - (b === '' ? 1 : 0)
    || Number(lb.some(ct => RUNNING.has(ct.state))) - Number(la.some(ct => RUNNING.has(ct.state))) || a.localeCompare(b))
  const isOpen = (k: string) => !closed.has(k) || (!!focus && groups.get(k)!.some(ct => ct.name === focus))
  const toggle = (k: string) => setClosed(s => { const n = new Set(s); if (n.has(k)) n.delete(k); else n.add(k); return n })
  const dangling = (d?.images ?? []).filter(im => im.dangling)

  return (
    <View style={{ gap: 20, maxWidth: 1180, width: '100%', alignSelf: 'center' }}>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 10, zIndex: 5 }}>
        <MachinePicker x={x} value={machine} nodes={nodes} onChange={m => { setMachine(m); setLogs(null); setFocus(null) }} />
        <LiveToggle x={x} paused={paused} held={!!menu} onToggle={() => setPaused(p => !p)} label={t('live.every', { s: starting ? 3 : 10 })} />
        <View style={{ flex: 1 }} />
        {d && !d.error ? <EnginePill x={x} d={d} starting={starting} /> : null}
      </View>
      {notice ? <Notice x={x} tone={notice.tone} text={notice.text} onDismiss={() => setNotice(null)} /> : null}
      {!d ? (
        <Text style={{ color: c.foregroundMuted }}>{q.error ? t('error', { msg: (q.error as Error).message }) : t('loading')}</Text>
      ) : d.error ? (
        <Notice x={x} tone="bad" text={readFailed(x, d)} onDismiss={() => void q.refetch()} />
      ) : d.engine !== 'running' ? (
        <Panel x={x} icon="Container" title={<Title x={x}>{t(`docker.engine.${d.engine}`)}</Title>}>
          <Text style={{ color: c.foreground, fontSize: 13 }}>
            {d.engine === 'missing' ? t('docker.missingLine') : t('docker.stoppedLine')}
            {d.engine === 'stopped' && machine !== 'mac' ? ` ${t('docker.nodeStopped', { host: machineName(x, machine) })}` : ''}
          </Text>
          {d.engine === 'stopped' && machine === 'mac' ? (
            d.app ? (
              <Pressable accessibilityRole="button" disabled={starting} onPress={() => engineM.mutate()}
                style={{ alignSelf: 'flex-start', flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 12, paddingVertical: 6, borderRadius: 8, backgroundColor: c.accent, opacity: starting ? 0.6 : 1 }}>
                <Icon name="Play" size={13} color={c.accentForeground} />
                <Text style={{ color: c.accentForeground, fontSize: 13, fontWeight: '600' }}>{starting ? t('docker.engine.starting', { app: d.app }) : t('docker.start', { app: d.app })}</Text>
              </Pressable>
            ) : <Text style={{ color: c.foregroundMuted, fontSize: 12 }}>{t('docker.noApp')}</Text>
          ) : null}
        </Panel>
      ) : (
        <>
          <Panel x={x} icon="Container" title={<Title x={x}>{t('docker.containers')}</Title>}
            right={<Text style={{ color: c.foregroundMuted, fontSize: 12, ...NUM }}>{t('docker.running', { n: running, total: d.containers.length })}</Text>}>
            <View style={{ gap: 4 }}>
              {compact || !d.containers.length ? null : <ContainerHeader x={x} />}
              {!d.containers.length ? <Text style={{ color: c.foregroundMuted, fontSize: 13 }}>{t('docker.none')}</Text> : null}
              {order.map(([k, list]) => (
                <Project key={k} x={x} id={k || null} list={list} open={isOpen(k)} onToggle={() => toggle(k)}>
                  {[...list].sort((a, b) => Number(RUNNING.has(b.state)) - Number(RUNNING.has(a.state)) || a.name.localeCompare(b.name)).map(ct => (
                    <ContainerRow key={ct.id} x={x} c={ct} compact={compact} active={(menu?.kind === 'ctr' && menu.c.id === ct.id) || focus === ct.name || logs?.id === ct.id}
                      onMenu={(cc, at) => setMenu({ kind: 'ctr', c: cc, at })} onPort={toPorts} />
                  ))}
                </Project>
              ))}
            </View>
          </Panel>
          {logs ? <Logs key={logs.id} x={x} machine={machine} c={logs} onClose={() => setLogs(null)} /> : null}
          <View style={{ flexDirection: compact ? 'column' : 'row', gap: 20, alignItems: 'flex-start' }}>
            <Disk x={x} usage={d.usage} dangling={dangling.length} danglingSize={dangling.reduce((n, im) => n + im.size, 0)}
              stopped={d.containers.filter(ct => ct.state === 'exited' || ct.state === 'created' || ct.state === 'dead').length} onPrune={w => pruneM.mutate(w)} />
            <Images x={x} images={d.images} compact={compact} menuId={menu?.kind === 'img' ? menu.im.id : null} onMenu={(im, at) => setMenu({ kind: 'img', im, at })} />
          </View>
        </>
      )}
      <ContextMenu x={x} at={menu?.at ?? null}
        title={menu ? (menu.kind === 'ctr' ? `${menu.c.name} · ${menu.c.image}` : menu.im.dangling ? `${t('docker.images.dangling')} · ${menu.im.id}` : `${menu.im.repo}:${menu.im.tag}`) : undefined}
        items={menu ? (menu.kind === 'ctr' ? ctrItems(menu.c) : imgItems(menu.im)) : []} onClose={() => setMenu(null)} />
    </View>
  )
}
