import { openExternalUrl, useRpc } from '@getpaseo/plugin/client'
import { copyText, Icon, TextInput, useToast } from '@getpaseo/plugin/client/ui'
import { keepPreviousData, useMutation, useQuery } from '@tanstack/react-query'
import { useEffect, useState } from 'react'
import { Pressable, Text, View } from 'react-native'
import { type PortRow, portListRpc, type Scope, urlOf } from '../shared/ports'
import { agentSlots, type Group, type MachineId, type Proc, procExplainRpc, procSignalRpc, type Verdict } from '../shared/processes'
import {
  type Colors, ContextMenu, dur, LiveToggle, luminance, MachinePicker, menuProps, type MenuItem, NUM, PALETTE, Panel, type Point, pointOf,
  Segmented, Tip, Title, Why,
} from './kit'
import { hov, nameOf, Notice, outcomeText, type P, Swatch, VerdictCard } from './processes'
import type { TabProps } from './tabs'

type SortKey = 'port' | 'proto' | 'scope' | 'name' | 'owner' | 'since'
type Tone = 'good' | 'warn' | 'bad'

/** Reachable from the network wears the warning colour (as machine-status does); one interface the accent; loopback stays grey. */
export const scopeColor = (c: Colors, s: Scope) => (s === 'public' ? c.statusWarning : s === 'lan' ? c.accent : c.foregroundMuted)

interface Owner { key: string; kind: 'container' | 'forward' | 'group' | 'unknown'; label: string; detail: string | null; g?: Group; rank: number }

const GROUP_RANK: Record<Group['kind'], number> = { agent: 0, run: 0, leftover: 0, paseo: 2, os: 3, other: 4 }

function ownerOf(x: P, r: PortRow, byId: Map<string, Group>): Owner {
  if (r.container) return { key: `ctr:${r.container.id}`, kind: 'container', label: r.container.name, detail: r.container.project, rank: 0 }
  if (r.forward?.dir === 'from') return { key: 'fwd', kind: 'forward', label: x.t('ports.fwdFrom'), detail: null, rank: 1 }
  const g = r.group ? byId.get(r.group) : undefined
  if (g) return { key: g.id, kind: 'group', label: nameOf(x, g), detail: g.detail && g.kind !== 'agent' ? x.t('procs.by', { agent: g.detail }) : null, g, rank: GROUP_RANK[g.kind] }
  return { key: 'unknown', kind: 'unknown', label: x.t('ports.unknown'), detail: null, rank: 5 }
}

function OwnerMark({ x, o, size = 10 }: { x: P; o: Owner; size?: number }) {
  if (o.kind === 'group') return <Swatch x={x} g={o.g} size={size} />
  const icon = o.kind === 'container' ? 'Container' : o.kind === 'forward' ? 'ArrowLeftRight' : 'CircleHelp'
  return <Icon name={icon} size={size + 4} color={o.kind === 'unknown' ? x.c.foregroundMuted : x.c.foreground} />
}

function ScopeDot({ x, s, size = 7 }: { x: P; s: Scope; size?: number }) {
  return <View style={{ width: size, height: size, borderRadius: size / 2, backgroundColor: scopeColor(x.c, s) }} />
}

const scopeTip = (x: P, r: PortRow) => x.t(`ports.scopeTip.${r.scope}`, { addrs: r.addrs.join(', ') })

/** A port as a chip; press (or right-click, hold) opens its menu, hover tells who can reach it. */
export function PortChip({ x, r, onMenu, active }: { x: P; r: PortRow; onMenu: (r: PortRow, at: Point) => void; active?: boolean }) {
  return (
    <Tip x={x} content={scopeTip(x, r)} onPress={at => onMenu(r, at)} onMenu={at => onMenu(r, at)}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 5, paddingHorizontal: 8, paddingVertical: 3, borderRadius: 999,
        borderWidth: 1, borderColor: active ? x.c.foregroundMuted : x.c.border, backgroundColor: active ? x.c.surface2 : 'transparent' }}>
        <ScopeDot x={x} s={r.scope} size={6} />
        <Text style={{ color: x.c.foreground, fontSize: 12, ...NUM }}>{r.port}</Text>
        {r.proto === 'udp' ? <Text style={{ color: x.c.foregroundMuted, fontSize: 10 }}>UDP</Text> : null}
        {r.forward ? <Icon name="ArrowLeftRight" size={11} color={x.c.foregroundMuted} /> : null}
      </View>
    </Tip>
  )
}

/** Every listener grouped by who it works for, each with its ports as chips. */
function Apps({ x, rows, owners, compact, menuKey, onMenu }: {
  x: P; rows: PortRow[]; owners: Map<string, Owner>; compact: boolean; menuKey: string | null; onMenu: (r: PortRow, at: Point) => void
}) {
  const [all, setAll] = useState(false)
  const apps = new Map<string, { o: Owner; rows: PortRow[] }>()
  for (const r of rows) {
    const o = owners.get(r.key)!
    if (!apps.has(o.key)) apps.set(o.key, { o, rows: [] })
    apps.get(o.key)!.rows.push(r)
  }
  const list = [...apps.values()].sort((a, b) => a.o.rank - b.o.rank || b.rows.length - a.rows.length || a.o.label.localeCompare(b.o.label))
  const shown = all ? list : list.slice(0, compact ? 8 : 12)
  return (
    <View style={{ flexDirection: 'row', flexWrap: 'wrap', rowGap: 2 }}>
      {shown.map(({ o, rows: rs }) => {
        const procs = [...new Set(rs.map(r => r.name).filter(Boolean))]
        const detail = [o.detail, o.kind === 'container' || o.kind === 'unknown' ? null : procs.slice(0, 3).join(', ') + (procs.length > 3 ? ` +${procs.length - 3}` : '')]
          .filter(Boolean).join(' · ')
        return (
          <View key={o.key} style={{ width: compact ? '100%' : '50%', flexDirection: compact ? 'column' : 'row', alignItems: compact ? 'stretch' : 'center', gap: compact ? 6 : 12, paddingVertical: 7, paddingHorizontal: 6 }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, width: compact ? undefined : '48%' }}>
              <View style={{ width: 16, alignItems: 'center' }}><OwnerMark x={x} o={o} /></View>
              <View style={{ flex: 1, minWidth: 0 }}>
                <Text numberOfLines={1} style={{ color: x.c.foreground, fontSize: 13, fontWeight: '500' }}>{o.label}</Text>
                {detail ? <Text numberOfLines={1} style={{ color: x.c.foregroundMuted, fontSize: 12 }}>{detail}</Text> : null}
              </View>
            </View>
            <View style={{ flex: 1, flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginLeft: compact ? 26 : 0 }}>
              {rs.map(r => <PortChip key={r.key} x={x} r={r} onMenu={onMenu} active={menuKey === r.key} />)}
            </View>
          </View>
        )
      })}
      {list.length > shown.length || all ? (
        <Pressable accessibilityRole="button" onPress={() => setAll(a => !a)} style={{ width: '100%', paddingVertical: 5, paddingHorizontal: 6 }}>
          <Text style={{ color: x.c.foregroundMuted, fontSize: 12 }}>{all ? x.t('procs.fewer') : x.t('procs.allGroups', { n: list.length })}</Text>
        </Pressable>
      ) : null}
    </View>
  )
}

const COLS: { key: SortKey; width?: number; flex?: number; right?: boolean }[] = [
  { key: 'port', width: 64 }, { key: 'proto', width: 54 }, { key: 'scope', width: 72 }, { key: 'name', flex: 1.4 }, { key: 'owner', flex: 1.6 },
  { key: 'since', width: 72, right: true },
]

function Header({ x, sort, onSort }: { x: P; sort: { key: SortKey; desc: boolean }; onSort: (k: SortKey) => void }) {
  return (
    <View style={{ flexDirection: 'row', gap: 12, paddingHorizontal: 8, paddingBottom: 6, borderBottomWidth: 1, borderColor: x.c.border }}>
      {COLS.map(col => {
        const on = sort.key === col.key
        return (
          <Pressable key={col.key} accessibilityRole="button" onPress={() => onSort(col.key)}
            style={{ width: col.width, flex: col.flex, flexDirection: 'row', alignItems: 'center', gap: 3, justifyContent: col.right ? 'flex-end' : 'flex-start' }}>
            <Text style={{ color: on ? x.c.foreground : x.c.foregroundMuted, fontSize: 12, fontWeight: on ? '600' : '400' }}>{x.t(`ports.col.${col.key}`)}</Text>
            {on ? <Icon name={sort.desc ? 'ArrowDown' : 'ArrowUp'} size={12} color={x.c.foreground} /> : null}
          </Pressable>
        )
      })}
    </View>
  )
}

function ForwardTag({ x, r }: { x: P; r: PortRow }) {
  const f = r.forward
  // a node's forward is already the owner's name; only what it carries is new
  if (!f || (f.dir === 'from' && !f.container)) return null
  const label = [f.dir === 'from' ? null : x.t('ports.fwdTo', { host: f.host }), f.container ? x.t('ports.carries', { name: f.container }) : null].filter(Boolean).join(' · ')
  return (
    <Tip x={x} content={x.t(`ports.fwdTip.${f.dir}`, { host: f.host })} style={{ alignSelf: 'flex-start' }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
        <Icon name="ArrowLeftRight" size={11} color={x.c.accent} />
        <Text numberOfLines={1} style={{ color: x.c.accent, fontSize: 11 }}>{label}</Text>
      </View>
    </Tip>
  )
}

function Row({ x, r, o, compact, active, onMenu }: { x: P; r: PortRow; o: Owner; compact: boolean; active: boolean; onMenu: (r: PortRow, at: Point) => void }) {
  const port = (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
      <Text style={{ color: x.c.foreground, fontSize: 13, fontWeight: '600', ...NUM }}>{r.port}</Text>
      {compact ? <Text style={{ color: x.c.foregroundMuted, fontSize: 11 }}>{r.proto.toUpperCase()}</Text> : null}
    </View>
  )
  const scope = (
    <Tip x={x} content={scopeTip(x, r)} style={{ alignSelf: 'flex-start' }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 5 }}>
        <ScopeDot x={x} s={r.scope} />
        <Text style={{ color: x.c.foreground, fontSize: 12 }}>{x.t(`ports.scope.${r.scope}`)}</Text>
      </View>
    </Tip>
  )
  const proc = (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 5, minWidth: 0 }}>
      {r.guard ? <Icon name="Lock" size={12} color={x.c.foregroundMuted} /> : null}
      <Text numberOfLines={1} style={{ flexShrink: 1, color: r.name ? x.c.foreground : x.c.foregroundMuted, fontSize: 13 }}>{r.name ?? '–'}</Text>
      {r.pid ? <Text style={{ color: x.c.foregroundMuted, fontSize: 11, ...NUM }}>{r.pid}</Text> : null}
    </View>
  )
  const owner = (
    <View style={{ gap: 2, minWidth: 0 }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
        <OwnerMark x={x} o={o} size={8} />
        <Text numberOfLines={1} style={{ flexShrink: 1, color: x.c.foregroundMuted, fontSize: 12 }}>{o.label}</Text>
      </View>
      <ForwardTag x={x} r={r} />
    </View>
  )
  const since = r.elapsed != null ? dur(x, r.elapsed) : '–'
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={`${r.port} ${r.name ?? ''}`} onPress={e => onMenu(r, pointOf(e))} {...menuProps(at => onMenu(r, at))}
      style={st => ({ paddingHorizontal: 8, paddingVertical: compact ? 8 : 6, borderRadius: 7, backgroundColor: active || hov(st) ? x.c.surface2 : 'transparent' })}>
      {compact ? (
        <View style={{ gap: 4 }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>{port}{scope}<View style={{ flex: 1 }}>{proc}</View></View>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
            <View style={{ flex: 1 }}>{owner}</View>
            <Text style={{ color: x.c.foregroundMuted, fontSize: 12, ...NUM }}>{since}</Text>
          </View>
        </View>
      ) : (
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
          <View style={{ width: 64 }}>{port}</View>
          <Text style={{ width: 54, color: x.c.foregroundMuted, fontSize: 12 }}>{r.proto.toUpperCase()}</Text>
          <View style={{ width: 72 }}>{scope}</View>
          <View style={{ flex: 1.4, minWidth: 0 }}>{proc}</View>
          <View style={{ flex: 1.6, minWidth: 0 }}>{owner}</View>
          <Text style={{ width: 72, textAlign: 'right', color: x.c.foregroundMuted, fontSize: 12, ...NUM }}>{since}</Text>
        </View>
      )}
    </Pressable>
  )
}

const SCOPE_RANK: Record<Scope, number> = { public: 2, lan: 1, local: 0 }

export function PortsTab({ c, t, compact, arg, go }: TabProps) {
  const [machine, setMachine] = useState<MachineId>('mac')
  const [text, setText] = useState('')
  const [scope, setScope] = useState<'all' | Scope>('all')
  const [sort, setSort] = useState<{ key: SortKey; desc: boolean }>({ key: 'port', desc: false })
  const [paused, setPaused] = useState(false)
  const [menu, setMenu] = useState<{ r: PortRow; at: Point } | null>(null)
  const [verdict, setVerdict] = useState<Verdict | null>(null)
  const [notice, setNotice] = useState<{ tone: Tone; text: string } | null>(null)
  const [termed, setTermed] = useState<Set<string>>(new Set())
  const toast = useToast()

  useEffect(() => { // opened from the Docker tab on one port
    if (!arg) return
    const [m, port] = arg.split('|')
    setMachine(m); setText(port ?? ''); setScope('all')
  }, [arg])

  const list = useRpc(portListRpc)
  const signal = useRpc(procSignalRpc)
  const explain = useRpc(procExplainRpc)
  const q = useQuery({
    queryKey: ['runner-pool', 'ports', machine],
    queryFn: () => list({ machine }),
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
  const owners = new Map((d?.rows ?? []).map(r => [r.key, ownerOf(x, r, byId)]))

  const asProc = (r: PortRow) => ({ pid: r.pid!, name: r.name ?? '' }) as Proc
  const explainM = useMutation({ mutationFn: (r: PortRow) => explain({ machine, pid: r.pid! }), onSuccess: v => setVerdict(v) })
  const signalM = useMutation({
    mutationFn: ({ r, sig }: { r: PortRow; sig: 'TERM' | 'KILL' }) => signal({ machine, pid: r.pid!, started: r.started!, args: r.args!, signal: sig }),
    onSuccess: (out, { r, sig }) => {
      setNotice(outcomeText(x, asProc(r), sig, out))
      if (out.outcome === 'still-running' && sig === 'TERM') setTermed(s => new Set(s).add(`${machine}:${r.pid}:${r.started}`))
      void q.refetch()
    },
    onError: e => setNotice({ tone: 'bad', text: t('procs.out.failed', { msg: (e as Error).message }) }),
  })
  const copy = (s: string) => copyText(s).then(() => toast.show(t('ports.copied', { text: s })), () => toast.show(t('ports.copyFailed')))

  const items = (r: PortRow): MenuItem[] => {
    const url = machine === 'mac' ? urlOf(r) : null
    const addr = `${machine === 'mac' ? 'localhost' : d?.host ?? machine}:${r.port}`
    const name = r.name ?? String(r.pid)
    const out: MenuItem[] = []
    if (url) out.push({ icon: 'ExternalLink', label: t('ports.menu.open', { url: url.replace('http://', '') }), onPress: () => { openExternalUrl(url).catch(e => toast.show(t('ports.openFailed', { msg: (e as Error).message }))) } })
    out.push({ icon: 'Copy', label: url ? t('ports.menu.copyUrl') : t('ports.menu.copyAddr', { addr }), onPress: () => { void copy(url ?? addr) } })
    if (r.pid) out.push({ icon: 'Info', label: t('ports.menu.what'), onPress: () => { setVerdict(null); explainM.mutate(r) } })
    if (r.container) out.push({ icon: 'Container', label: t('ports.menu.inDocker', { name: r.container.name }), onPress: () => go('docker', `${machine}|${r.container!.name}`) })
    if (r.pid && r.started && r.args && !r.guard) {
      out.push({ icon: 'Square', label: t('ports.menu.stop', { name }), confirm: t('ports.menu.stopConfirm', { name }), onPress: () => signalM.mutate({ r, sig: 'TERM' }) })
      if (termed.has(`${machine}:${r.pid}:${r.started}`)) out.push({ icon: 'OctagonX', label: t('ports.menu.kill', { name }), confirm: t('ports.menu.killConfirm'), onPress: () => signalM.mutate({ r, sig: 'KILL' }) })
    }
    return out
  }
  const menuTitle = (r: PortRow) => {
    const head = `${r.port}/${r.proto} · ${r.name ?? t('ports.unknown')}${r.pid ? ` ${r.pid}` : ''}`
    return r.guard ? t('ports.menu.locked', { name: head, why: t(`procs.guard.${r.guard}`) }) : head
  }

  const needle = text.trim().toLowerCase()
  const rows = (d?.rows ?? []).filter(r => (scope === 'all' || r.scope === scope) && (!needle
    || String(r.port).startsWith(needle) || String(r.pid) === needle || (r.name ?? '').toLowerCase().includes(needle)
    || (r.args ?? '').toLowerCase().includes(needle) || owners.get(r.key)!.label.toLowerCase().includes(needle)
    || (r.container?.name ?? '').toLowerCase().includes(needle)))
  const val = (r: PortRow): number | string => sort.key === 'port' ? r.port : sort.key === 'proto' ? r.proto : sort.key === 'scope' ? SCOPE_RANK[r.scope]
    : sort.key === 'name' ? (r.name ?? '~').toLowerCase() : sort.key === 'owner' ? owners.get(r.key)!.label.toLowerCase() : r.elapsed ?? -1
  rows.sort((a, b) => {
    const [p, q2] = [val(a), val(b)]
    const n = typeof p === 'string' ? p.localeCompare(q2 as string) : p - (q2 as number)
    return (sort.desc ? -n : n) || a.port - b.port
  })
  const sortBy = (key: SortKey) => setSort(s => (s.key === key ? { key, desc: !s.desc } : { key, desc: key === 'since' || key === 'scope' }))
  const counts = (s: Scope) => (d?.rows ?? []).filter(r => r.scope === s).length

  const flags = d ? (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
      {d.unattributed ? (
        <Tip x={x} content={t('ports.why.unattributed', { n: d.unattributed })} align="right">
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
            <Icon name="EyeOff" size={14} color={c.foregroundMuted} />
            <Text style={{ color: c.foregroundMuted, fontSize: 12, ...NUM }}>{d.unattributed}</Text>
          </View>
        </Tip>
      ) : null}
      {d.missing ? <Tip x={x} content={t('ports.why.missing', { tool: d.missing })} align="right"><Icon name="TriangleAlert" size={14} color={c.statusWarning} /></Tip> : null}
      {d.notes.map(n => <Tip key={n} x={x} content={t('procs.note', { msg: n })} align="right"><Icon name="CircleAlert" size={14} color={c.foregroundMuted} /></Tip>)}
      {machine === 'mac' ? <Why x={x} text={t('ports.why.ownOnly')} align="right" /> : null}
    </View>
  ) : null

  return (
    <View style={{ gap: 20, maxWidth: 1180, width: '100%', alignSelf: 'center' }}>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 10, zIndex: 5 }}>
        <MachinePicker x={x} value={machine} nodes={nodes} onChange={m => { setMachine(m); setVerdict(null) }} />
        <LiveToggle x={x} paused={paused} held={!!menu} onToggle={() => setPaused(p => !p)} />
        <View style={{ flex: 1 }} />
        {flags}
      </View>
      {!d ? (
        <Text style={{ color: c.foregroundMuted }}>{q.error ? t('error', { msg: (q.error as Error).message }) : t('loading')}</Text>
      ) : d.error ? (
        <Notice x={x} tone="bad" text={t('procs.offline', { host: d.host, msg: d.error })} onDismiss={() => void q.refetch()} />
      ) : (
        <>
          <Panel x={x} icon="AppWindow" title={<><Title x={x}>{t('ports.apps')}</Title><Why x={x} text={t('ports.why.apps')} /></>}>
            {d.rows.length ? <Apps x={x} rows={d.rows} owners={owners} compact={compact} menuKey={menu?.r.key ?? null} onMenu={(r, at) => setMenu({ r, at })} />
              : <Text style={{ color: c.foregroundMuted, fontSize: 13 }}>{t('ports.empty')}</Text>}
          </Panel>

          {verdict ? <VerdictCard x={x} v={verdict} onDismiss={() => setVerdict(null)} /> : null}
          {explainM.isPending ? <Text style={{ color: c.foregroundMuted, fontSize: 12 }}>{t('procs.explaining')}</Text> : null}
          {notice ? <Notice x={x} tone={notice.tone} text={notice.text} onDismiss={() => setNotice(null)} /> : null}

          <Panel x={x} icon="Network" title={<Title x={x}>{t('ports.table')}</Title>}
            right={<Text style={{ color: c.foregroundMuted, fontSize: 12, ...NUM }}>{t('ports.count', { shown: rows.length, total: d.rows.length })}</Text>}>
            <View style={{ flexDirection: compact ? 'column' : 'row', gap: 10, alignItems: compact ? 'stretch' : 'center' }}>
              <TextInput value={text} onChangeText={setText} placeholder={t('ports.search')} placeholderTextColor={c.foregroundMuted} accessibilityLabel={t('ports.search')}
                style={{ flex: compact ? undefined : 1, color: c.foreground, fontSize: 13, paddingHorizontal: 10, paddingVertical: 7, borderRadius: 8, borderWidth: 1, borderColor: c.border, backgroundColor: c.surface0 }} />
              <View style={{ flexDirection: 'row' }}>
                <Segmented x={x} value={scope} onChange={setScope} options={[
                  { value: 'all', label: t('ports.all') },
                  ...(['public', 'lan', 'local'] as const).map(s => ({ value: s, label: `${t(`ports.scope.${s}`)} ${counts(s)}` })),
                ]} />
              </View>
              {compact ? (
                <Segmented x={x} value={sort.key} onChange={k => sortBy(k)}
                  options={(['port', 'scope', 'name', 'since'] as const).map(k => ({ value: k, label: t(`ports.col.${k}`), icon: sort.key === k ? (sort.desc ? 'ArrowDown' : 'ArrowUp') : undefined }))} />
              ) : null}
            </View>
            <View style={{ gap: 2 }}>
              {compact ? null : <Header x={x} sort={sort} onSort={sortBy} />}
              {rows.length === 0 ? <Text style={{ color: c.foregroundMuted, fontSize: 13, padding: 8 }}>{d.rows.length ? t('ports.noMatch') : t('ports.empty')}</Text> : null}
              {rows.map(r => <Row key={r.key} x={x} r={r} o={owners.get(r.key)!} compact={compact} active={menu?.r.key === r.key} onMenu={(row, at) => setMenu({ r: row, at })} />)}
            </View>
          </Panel>
        </>
      )}
      <ContextMenu x={x} at={menu?.at ?? null} title={menu ? menuTitle(menu.r) : undefined} items={menu ? items(menu.r) : []} onClose={() => setMenu(null)} />
    </View>
  )
}
