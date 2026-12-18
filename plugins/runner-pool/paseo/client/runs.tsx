import { useRpc } from '@getpaseo/plugin/client'
import { copyText, Icon, TextInput, useToast } from '@getpaseo/plugin/client/ui'
import { keepPreviousData, useQuery } from '@tanstack/react-query'
import { type ReactNode, useState } from 'react'
import { Pressable, Text, View } from 'react-native'
import {
  filterRuns, type Filter, hostOrder, NO_FILTER, type Result, type Run, RUNS_RANGE, runsRpc, type RunsRange, type RunsView, summarize,
} from '../shared/runs'
import type { Kind } from '../shared/status'
import { pct } from '../shared/view'
import {
  Chart, clock, type Colors, ContextMenu, type Ctx, ctxOf, day, dur, KIND_ICON, KindBadge, kindColor, KINDS, type MenuItem, menuProps, NUM, PALETTE, Panel,
  type Point, pointOf, Segmented, type T, Tip, Title, Why,
} from './kit'
import { Setup } from './setup'
import type { TabProps } from './tabs'

const RANGES: RunsRange[] = ['1h', '6h', '24h', '7d']
const RESULTS: Result[] = ['ok', 'failed', 'stopped']
const RESULT_ICON: Record<Result, string> = { ok: 'CircleCheck', failed: 'OctagonX', stopped: 'CircleSlash' }
const hostIcon = (host: string) => (host === 'local' ? 'Monitor' : 'Server')
const resultColor = (x: Ctx, r: Result) => (r === 'ok' ? x.c.statusSuccess : r === 'failed' ? x.c.statusDanger : x.c.foregroundMuted)
/** This Mac grey; each node the next palette colour in host order, never reused. */
// shortcut: hosts past the palette's eight share the border colour; give them their own once someone attaches that many.
const hostColor = (x: Ctx, host: string, order: string[]) => {
  const i = order.indexOf(host) - 1
  return host === 'local' ? x.c.foregroundMuted : i >= 0 && i < PALETTE.length ? PALETTE[i][x.dark ? 1 : 0] : x.c.border
}
const muted = (x: Ctx, size = 12) => ({ color: x.c.foregroundMuted, fontSize: size })
const hovered = (st: { pressed: boolean }) => (st as { hovered?: boolean }).hovered || st.pressed

/** A clock time in the app's language, with the day when it is not today. */
function when(x: Ctx, t: number, seconds = false) {
  const time = clock(x, t, seconds)
  return new Date(t).toDateString() === new Date(x.now).toDateString() ? time : `${day(x, t)} ${time}`
}

export function RunsTab({ c, t, locale, compact, setup, go }: TabProps) {
  const [range, setRange] = useState<RunsRange>('24h')
  const read = useRpc(runsRpc)
  const toast = useToast()
  const q = useQuery({ queryKey: ['runner-pool', 'runs', range], queryFn: () => read({ range }), refetchInterval: 30_000, placeholderData: keepPreviousData })
  // Without runner-pool there is no run log: say what it is and how to get it, not an empty dashboard.
  if (setup && !q.data?.runs.length) return <Setup x={ctxOf(c, t, locale, Date.now())} error={setup} compact={compact} go={go} />
  if (!q.data) return <Text style={{ color: c.foregroundMuted }}>{q.error ? t('error', { msg: (q.error as Error).message }) : t('loading')}</Text>
  return <RunsBody c={c} t={t} locale={locale} compact={compact} data={q.data} range={range} onRange={setRange} say={m => toast.show(m)} />
}

function Chip({ x, on, label, count, icon, mark, onPress }: {
  x: Ctx; on: boolean; label: string; count?: number; icon?: string; mark?: ReactNode; onPress: () => void
}) {
  return (
    <Pressable accessibilityRole="button" accessibilityState={{ selected: on }} onPress={onPress}
      style={st => ({ flexDirection: 'row', alignItems: 'center', gap: 6, height: 28, paddingHorizontal: 10, borderRadius: 999, borderWidth: 1,
        borderColor: on ? x.c.accent : x.c.border, backgroundColor: on ? x.c.surface2 : hovered(st) ? x.c.surface1 : 'transparent' })}>
      {mark ?? (icon ? <Icon name={icon} size={13} color={on ? x.c.foreground : x.c.foregroundMuted} /> : null)}
      <Text style={{ color: on ? x.c.foreground : x.c.foregroundMuted, fontSize: 12, fontWeight: on ? '600' : '400' }}>{label}</Text>
      {count != null ? <Text style={{ ...muted(x, 11), ...NUM }}>{count}</Text> : null}
    </Pressable>
  )
}

/** Run time solid, wait faint after it, both against the longest row. */
function Bars({ x, ran, wait, max, color }: { x: Ctx; ran: number; wait: number; max: number; color: string }) {
  return (
    <View style={{ flex: 1, height: 8, borderRadius: 4, backgroundColor: x.c.surface2, flexDirection: 'row', overflow: 'hidden' }}>
      <View style={{ width: pct(ran, max), backgroundColor: color }} />
      <View style={{ width: pct(wait, max), backgroundColor: color, opacity: 0.35 }} />
    </View>
  )
}

function BarsLegend({ x }: { x: Ctx }) {
  const item = (label: string, opacity: number) => (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 5 }}>
      <View style={{ width: 10, height: 8, borderRadius: 2, backgroundColor: x.c.foregroundMuted, opacity }} />
      <Text style={muted(x)}>{label}</Text>
    </View>
  )
  return <View style={{ flexDirection: 'row', gap: 14 }}>{item(x.t('runs.ran'), 1)}{item(x.t('runs.waited'), 0.35)}</View>
}

function Legend({ x, items }: { x: Ctx; items: [string, string][] }) {
  return (
    // Shrinks and wraps beside the chart's title, so a phone in German keeps "build-box" and "Gestoppt" inside the panel.
    <View style={{ flexShrink: 1, flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'flex-end', columnGap: 12, rowGap: 4 }}>
      {items.map(([color, label]) => (
        <View key={label} style={{ flexDirection: 'row', alignItems: 'center', gap: 5 }}>
          <View style={{ width: 8, height: 8, borderRadius: 2, backgroundColor: color }} />
          <Text style={muted(x)}>{label}</Text>
        </View>
      ))}
    </View>
  )
}

function Field({ x, label, children }: { x: Ctx; label: string; children: ReactNode }) {
  return <View style={{ gap: 3, minWidth: 120 }}><Text style={muted(x, 11)}>{label}</Text>{children}</View>
}

function Detail({ x, r, onCopy }: { x: Ctx; r: Run; onCopy: () => void }) {
  const col = kindColor(x, r.kind)
  const line = { color: x.c.foreground, fontSize: 13 }
  return (
    <View style={{ backgroundColor: x.c.surface0, borderColor: x.c.border, borderWidth: 1, borderRadius: 10, padding: 14, gap: 14, marginVertical: 6 }}>
      <View style={{ flexDirection: 'row', alignItems: 'flex-start', gap: 12 }}>
        <Field x={x} label={x.t('runs.detail.cmd')}>
          <Text selectable style={{ color: x.c.foreground, fontSize: 12, lineHeight: 18, fontFamily: 'Menlo' }}>{r.cmd}</Text>
          {r.cmd.length >= 160 ? <Text style={muted(x, 11)}>{x.t('runs.detail.cut')}</Text> : null}
        </Field>
        <View style={{ flex: 1 }} />
        <Pressable accessibilityRole="button" onPress={onCopy}
          style={st => ({ flexDirection: 'row', alignItems: 'center', gap: 6, height: 30, paddingHorizontal: 10, borderRadius: 8, borderWidth: 1, borderColor: x.c.border,
            backgroundColor: hovered(st) ? x.c.surface2 : 'transparent' })}>
          <Icon name="Copy" size={13} color={x.c.foreground} />
          <Text style={{ color: x.c.foreground, fontSize: 12 }}>{x.t('menu.copy')}</Text>
        </Pressable>
      </View>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', columnGap: 28, rowGap: 10 }}>
        <Field x={x} label={x.t('runs.detail.cwd')}><Text style={line}>{r.project}</Text></Field>
        <Field x={x} label={x.t('runs.detail.host')}><Text style={line}>{r.host === 'local' ? x.t('runs.machine.mac') : r.host}</Text></Field>
        <Field x={x} label={x.t('runs.col.result')}>
          <Text style={{ ...line, color: resultColor(x, r.result) }}>{r.code ? x.t('runs.detail.exit', { code: r.code }) : x.t('runs.result.ok')}</Text>
        </Field>
        {r.note ? <Field x={x} label={x.t('runs.detail.note')}><Text style={{ ...line, color: x.c.statusWarning }}>{r.note}</Text></Field> : null}
      </View>
      <View style={{ gap: 6 }}>
        <View style={{ height: 10, borderRadius: 5, flexDirection: 'row', overflow: 'hidden', backgroundColor: x.c.surface2 }}>
          {r.wait > 0 ? <View style={{ flex: r.wait, backgroundColor: col, opacity: 0.35 }} /> : null}
          <View style={{ flex: Math.max(r.ran, (r.wait + r.ran) * 0.01), backgroundColor: col }} />
        </View>
        <Text style={{ ...muted(x), ...NUM }}>
          {[x.t('runs.detail.queued', { t: when(x, r.queued, true) }), r.wait >= 1 ? x.t('tip.waited', { d: dur(x, r.wait) }) : null,
            x.t('runs.detail.started', { t: when(x, r.start, true) }), x.t('tip.ran', { d: dur(x, r.ran) }),
            x.t('runs.detail.ended', { t: when(x, r.end, true) })].filter(Boolean).join(' · ')}
        </Text>
      </View>
    </View>
  )
}

type Col = 'kind' | 'project' | 'machine' | 'queued' | 'wait' | 'ran' | 'result'
const ORDER: Record<Col, (a: Run, b: Run) => number> = {
  kind: (a, b) => KINDS.indexOf(a.kind) - KINDS.indexOf(b.kind), project: (a, b) => a.project.localeCompare(b.project),
  machine: (a, b) => a.host.localeCompare(b.host), queued: (a, b) => a.queued - b.queued,
  wait: (a, b) => a.wait - b.wait, ran: (a, b) => a.ran - b.ran, result: (a, b) => RESULTS.indexOf(a.result) - RESULTS.indexOf(b.result),
}
const NUMERIC: Col[] = ['queued', 'wait', 'ran']

function Table({ x, runs, compact, hosts, onMenu, onCopy }: {
  x: Ctx; runs: Run[]; compact: boolean; hosts: string[]; onMenu: (r: Run, at: Point) => void; onCopy: (r: Run) => void
}) {
  const [sort, setSort] = useState<{ col: Col; desc: boolean }>({ col: 'queued', desc: true })
  const [limit, setLimit] = useState(50)
  const [sel, setSel] = useState<string | null>(null)
  const cols: Col[] = compact ? ['kind', 'project', 'wait', 'ran', 'result'] : ['kind', 'project', 'machine', 'queued', 'wait', 'ran', 'result']
  const width: Partial<Record<Col, number>> = compact
    ? { kind: 28, wait: 52, ran: 52, result: 24 }
    : { kind: 128, machine: 64, queued: 92, wait: 70, ran: 70, result: 124 } // result fits "Fehlgeschlagen 1"
  const cell = (col: Col) => ({ width: width[col], flex: width[col] ? undefined : 1, alignItems: NUMERIC.includes(col) ? 'flex-end' as const : 'flex-start' as const })
  const sorted = [...runs].sort((a, b) => (sort.desc ? -1 : 1) * ORDER[sort.col](a, b))
  return (
    <View>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 8, paddingBottom: 8, borderBottomWidth: 1, borderColor: x.c.border }}>
        {cols.map(col => {
          const on = sort.col === col
          return (
            <Pressable key={col} accessibilityRole="button" accessibilityLabel={x.t(`runs.col.${col}`)}
              onPress={() => setSort(s => ({ col, desc: s.col === col ? !s.desc : NUMERIC.includes(col) }))}
              style={{ ...cell(col), flexDirection: 'row', alignItems: 'center', justifyContent: NUMERIC.includes(col) ? 'flex-end' : 'flex-start', gap: 3 }}>
              {compact && (col === 'kind' || col === 'result') ? null
                : <Text numberOfLines={1} style={{ color: on ? x.c.foreground : x.c.foregroundMuted, fontSize: 12, fontWeight: on ? '600' : '400' }}>{x.t(`runs.col.${col}`)}</Text>}
              {on ? <Icon name={sort.desc ? 'ArrowDown' : 'ArrowUp'} size={12} color={x.c.foreground} /> : null}
            </Pressable>
          )
        })}
      </View>
      {sorted.length === 0 ? <Text style={{ ...muted(x, 13), padding: 12 }}>{x.t('runs.none')}</Text> : null}
      {sorted.slice(0, limit).map(r => (
        <View key={r.id} style={{ borderBottomWidth: 1, borderColor: x.c.border }}>
          <Pressable accessibilityRole="button" accessibilityState={{ expanded: sel === r.id }} onPress={() => setSel(s => (s === r.id ? null : r.id))}
            {...menuProps(at => onMenu(r, at))}
            style={st => ({ flexDirection: 'row', alignItems: 'center', gap: 12, height: 38, paddingHorizontal: 8, borderRadius: 6,
              backgroundColor: sel === r.id || hovered(st) ? x.c.surface2 : 'transparent' })}>
            {cols.map(col => (
              <View key={col} style={cell(col)}>
                {col === 'kind' ? (
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                    <KindBadge x={x} kind={r.kind} size={20} />
                    {compact ? null : <Text numberOfLines={1} style={{ color: x.c.foreground, fontSize: 13 }}>{x.t(`kind.${r.kind}`)}</Text>}
                  </View>
                ) : col === 'project' ? <Text numberOfLines={1} style={{ color: x.c.foreground, fontSize: 13 }}>{r.project}</Text>
                  : col === 'machine' ? (
                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 5 }}>
                      <Icon name={hostIcon(r.host)} size={14} color={hostColor(x, r.host, hosts)} />
                      <Text numberOfLines={1} style={{ ...muted(x), flexShrink: 1 }}>{r.host === 'local' ? 'Mac' : r.host}</Text>
                    </View>
                  ) : col === 'queued' ? <Text style={{ ...muted(x), ...NUM }}>{when(x, r.queued)}</Text>
                  : col === 'wait' ? <Text style={{ color: r.wait >= 60 ? x.c.statusWarning : x.c.foregroundMuted, fontSize: 12, ...NUM }}>{r.wait >= 1 ? dur(x, r.wait) : '–'}</Text>
                  : col === 'ran' ? <Text style={{ color: x.c.foreground, fontSize: 12, ...NUM }}>{dur(x, r.ran)}</Text>
                  : (
                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 5 }}>
                      <Icon name={RESULT_ICON[r.result]} size={14} color={resultColor(x, r.result)} />
                      {compact ? null : <Text numberOfLines={1} style={{ flexShrink: 1, color: resultColor(x, r.result), fontSize: 12, ...NUM }}>{r.code ? x.t(`runs.result.${r.result}`) + ` ${r.code}` : x.t('runs.result.ok')}</Text>}
                    </View>
                  )}
              </View>
            ))}
          </Pressable>
          {sel === r.id ? <Detail x={x} r={r} onCopy={() => onCopy(r)} /> : null}
        </View>
      ))}
      {sorted.length > limit ? (
        <Pressable accessibilityRole="button" onPress={() => setLimit(l => l + 50)} style={{ alignSelf: 'center', paddingVertical: 10, paddingHorizontal: 14 }}>
          <Text style={{ color: x.c.accent, fontSize: 13, fontWeight: '500' }}>{x.t('runs.more', { n: Math.min(50, sorted.length - limit) })}</Text>
        </Pressable>
      ) : null}
    </View>
  )
}

type ProjectSort = 'count' | 'ran' | 'wait' | 'failed'

export function RunsBody({ c, t, locale, compact, data, range, onRange, say }: {
  c: Colors; t: T; locale: string; compact: boolean; data: RunsView; range: RunsRange; onRange: (r: RunsRange) => void; say: (msg: string) => void
}) {
  const x = ctxOf(c, t, locale, data.now)
  const [f, setF] = useState<Filter>(NO_FILTER)
  const [hoverT, setHoverT] = useState<number | null>(null)
  const [menu, setMenu] = useState<{ at: Point; title?: string; items: MenuItem[] } | null>(null)
  const [projectSort, setProjectSort] = useState<ProjectSort>('ran')
  const [allProjects, setAllProjects] = useState(false)
  const [topSel, setTopSel] = useState<string | null>(null)

  const active = f.machine.length + f.kind.length + f.result.length > 0 || f.project != null || f.q.trim() !== ''
  const shown = active ? filterRuns(data.runs, f) : data.runs
  const sum = active ? summarize(shown, range, data.now) : data.summary
  const toggle = <K extends 'machine' | 'kind' | 'result'>(k: K, v: Filter[K][number]) =>
    setF(p => ({ ...p, [k]: (p[k] as string[]).includes(v) ? (p[k] as string[]).filter(y => y !== v) : [...p[k], v] }))
  const copy = (r: Run) => copyText(r.cmd).then(() => say(t('menu.copied')), () => say(t('menu.copyFailed')))
  const runMenu = (r: Run, at: Point) => setMenu({
    at, title: `${t(`kind.${r.kind}`)} · ${r.project}`,
    items: [
      { icon: 'Copy', label: t('menu.copy'), onPress: () => copy(r) },
      { icon: 'Folder', label: t('runs.onlyProject'), onPress: () => setF(p => ({ ...p, project: r.project })) },
      { icon: KIND_ICON[r.kind], label: t('runs.onlyKind', { kind: t(`kind.${r.kind}`) }), onPress: () => setF(p => ({ ...p, kind: [r.kind] })) },
    ],
  })
  const projectMenu = (at: Point) => setMenu({
    at, items: [
      { icon: 'Layers', label: t('runs.allProjects'), checked: f.project == null, onPress: () => setF(p => ({ ...p, project: null })) },
      ...[...data.summary.projects].sort((a, b) => a.project.localeCompare(b.project)).map(p => ({
        icon: 'Folder', label: `${p.project} · ${p.count}`, checked: f.project === p.project, onPress: () => setF(q => ({ ...q, project: p.project })),
      })),
    ],
  })

  const count = (pred: (r: Run) => boolean) => data.runs.filter(pred).length
  const hosts = hostOrder(data.nodes, data.runs)
  const hostName = (h: string) => (h === 'local' ? t('runs.machine.mac') : h)
  const { ms, bucket } = RUNS_RANGE[range]
  const times = sum.buckets.map(b => b.t)
  const stamp = (tm: number) => (ms > 6 * 3_600_000 ? `${day(x, tm)} ` : '') + clock(x, tm)
  const chart = { x, times, hoverT, onHover: setHoverT, stamp, from: times.length ? stamp(times[0]) : '', to: t('cpu.now') }
  const o = sum.overall
  const byId = new Map(shown.map(r => [r.id, r]))
  const top = sum.topWaits.map(id => byId.get(id)!).filter(Boolean)
  const kindMax = Math.max(1, ...sum.kinds.map(k => k.ran + k.wait))
  const projects = [...sum.projects].sort((a, b) => b[projectSort] - a[projectSort] || b.ran - a.ran)
  const projectMax = Math.max(1, ...projects.map(p => p.ran + p.wait))
  const metric = (p: (typeof projects)[number]) => (projectSort === 'count' ? String(p.count) : projectSort === 'failed' ? String(p.failed) : dur(x, p[projectSort]))

  return (
    <View style={{ gap: 16, maxWidth: 1180, width: '100%', alignSelf: 'center' }}>
      {data.error ? <Text style={{ color: c.statusDanger }}>{t('error', { msg: data.error })}</Text> : null}

      <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 10, zIndex: 5 }}>
        <Segmented x={x} value={range} onChange={onRange} options={RANGES.map(r => ({ value: r, label: t(`runs.range.${r}`) }))} />
        <View style={{ flex: 1, minWidth: 220, flexDirection: 'row', alignItems: 'center', gap: 6, height: 32, paddingHorizontal: 10, borderRadius: 8,
          borderWidth: 1, borderColor: c.border, backgroundColor: c.surface1 }}>
          <Icon name="Search" size={14} color={c.foregroundMuted} />
          <TextInput value={f.q} onChangeText={q => setF(p => ({ ...p, q }))} placeholder={t('runs.search')} placeholderTextColor={c.foregroundMuted}
            accessibilityLabel={t('runs.search')} style={{ flex: 1, color: c.foreground, fontSize: 13, paddingVertical: 0 }} />
          {f.q ? (
            <Pressable accessibilityRole="button" accessibilityLabel={t('runs.clear')} hitSlop={6} onPress={() => setF(p => ({ ...p, q: '' }))}>
              <Icon name="X" size={14} color={c.foregroundMuted} />
            </Pressable>
          ) : null}
        </View>
        <Pressable accessibilityRole="button" accessibilityLabel={t('runs.projects')} onPress={e => projectMenu(pointOf(e))}
          style={st => ({ flexDirection: 'row', alignItems: 'center', gap: 6, height: 32, paddingHorizontal: 10, borderRadius: 8, borderWidth: 1,
            borderColor: f.project ? c.accent : c.border, backgroundColor: hovered(st) ? c.surface2 : c.surface1, maxWidth: 240 })}>
          <Icon name="Folder" size={14} color={c.foregroundMuted} />
          <Text numberOfLines={1} style={{ flexShrink: 1, color: c.foreground, fontSize: 12 }}>{f.project ?? t('runs.allProjects')}</Text>
          <Icon name="ChevronDown" size={14} color={c.foregroundMuted} />
        </Pressable>
      </View>

      <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 6 }}>
        {hosts.map(h => (
          <Chip key={h} x={x} on={f.machine.includes(h)} label={hostName(h)} count={count(r => r.host === h)} onPress={() => toggle('machine', h)}
            mark={<Icon name={hostIcon(h)} size={13} color={hostColor(x, h, hosts)} />} />
        ))}
        <View style={{ width: 1, height: 18, backgroundColor: c.border, marginHorizontal: 4 }} />
        {KINDS.map(k => (
          <Chip key={k} x={x} on={f.kind.includes(k)} label={t(`kind.${k}`)} count={count(r => r.kind === k)} onPress={() => toggle('kind', k)}
            mark={<View style={{ width: 8, height: 8, borderRadius: 2, backgroundColor: kindColor(x, k) }} />} />
        ))}
        <View style={{ width: 1, height: 18, backgroundColor: c.border, marginHorizontal: 4 }} />
        {RESULTS.map(r => (
          <Chip key={r} x={x} on={f.result.includes(r)} label={t(`runs.result.${r}`)} count={count(y => y.result === r)} onPress={() => toggle('result', r)}
            mark={<Icon name={RESULT_ICON[r]} size={13} color={resultColor(x, r)} />} />
        ))}
        {active ? (
          <Pressable accessibilityRole="button" onPress={() => setF(NO_FILTER)} style={{ flexDirection: 'row', alignItems: 'center', gap: 4, height: 28, paddingHorizontal: 8 }}>
            <Icon name="X" size={13} color={c.accent} />
            <Text style={{ color: c.accent, fontSize: 12 }}>{t('runs.clear')}</Text>
          </Pressable>
        ) : null}
      </View>

      <Panel x={x} icon="ChartColumn" title={<><Title x={x}>{t('runs.overTime')}</Title><Why x={x} text={t('runs.why.overTime')} /></>}
        right={compact ? null : <Text style={{ ...muted(x), ...NUM }}>{t('runs.perBucket', { d: dur(x, bucket / 1000) })}</Text>}>
        <Text style={{ color: c.foreground, fontSize: 13, ...NUM }}>
          {active ? t('runs.of', { shown: o.count, total: data.runs.length }) : t('runs.count', { count: o.count })}
          {o.count ? ` · ${t('runs.facts', { node: Math.round((o.onNode / o.count) * 100), p50: dur(x, o.waitP50 ?? 0), p90: dur(x, o.waitP90 ?? 0) })}` : ''}
        </Text>
        <View style={{ gap: 6 }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
            <Text style={{ color: c.foreground, fontSize: 12, fontWeight: '500' }}>{t('runs.chartRuns')}</Text>
            <Why x={x} text={t('runs.why.node')} />
            <View style={{ flex: 1 }} />
            <Legend x={x} items={hosts.map(h => [hostColor(x, h, hosts), hostName(h)])} />
          </View>
          <Chart {...chart} height={96} max={Math.max(1, ...sum.buckets.map(b => Object.values(b.hosts).reduce((n, v) => n + v, 0)))} format={v => String(v)}
            layers={hosts.map(h => ({ label: hostName(h), color: hostColor(x, h, hosts), values: sum.buckets.map(b => b.hosts[h] ?? 0) }))} />
        </View>
        <View style={{ gap: 6 }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
            <Text style={{ color: c.foreground, fontSize: 12, fontWeight: '500' }}>{t('runs.chartWait')}</Text>
            <View style={{ flex: 1 }} />
            <Legend x={x} items={[[c.statusWarning, t('runs.p90')], [c.foregroundMuted, t('runs.p50')]]} />
          </View>
          <Chart {...chart} overlay height={72} max={Math.max(60, ...sum.buckets.map(b => b.waitP90 ?? 0))} format={v => dur(x, v)}
            layers={[{ label: t('runs.p90'), color: c.statusWarning, values: sum.buckets.map(b => b.waitP90) },
              { label: t('runs.p50'), color: c.foregroundMuted, values: sum.buckets.map(b => b.waitP50) }]} />
        </View>
        <View style={{ gap: 6 }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
            <Text style={{ color: c.foreground, fontSize: 12, fontWeight: '500' }}>{t('runs.chartFail')}</Text>
            <View style={{ flex: 1 }} />
            <Legend x={x} items={[[c.statusDanger, t('runs.result.failed')], [c.foregroundMuted, t('runs.result.stopped')]]} />
          </View>
          <Chart {...chart} height={44} max={Math.max(1, ...sum.buckets.map(b => b.failed + b.stopped))} format={v => String(v)}
            layers={[{ label: t('runs.result.failed'), color: c.statusDanger, values: sum.buckets.map(b => b.failed) },
              { label: t('runs.result.stopped'), color: c.foregroundMuted, values: sum.buckets.map(b => b.stopped) }]} />
        </View>
      </Panel>

      <View style={{ flexDirection: compact ? 'column' : 'row', flexWrap: compact ? 'nowrap' : 'wrap', gap: 16, alignItems: 'stretch' }}>
        <Panel x={x} flex={!compact} icon="Shapes" title={<Title x={x}>{t('runs.byKind')}</Title>}>
          {/* Column heads as icons, so a long word ("Fehlgeschlagen") never pushes the numbers out of line. */}
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 6 }}>
            <View style={{ flex: 1 }}><BarsLegend x={x} /></View>
            <Tip x={x} content={t('runs.sort.count')} align="right" style={{ width: 36, alignItems: 'flex-end' }}>
              <Icon name="Hash" size={12} color={c.foregroundMuted} />
            </Tip>
            <Tip x={x} content={t('runs.result.failed')} align="right" style={{ width: 36, alignItems: 'flex-end' }}>
              <Icon name={RESULT_ICON.failed} size={12} color={c.statusDanger} />
            </Tip>
          </View>
          <View style={{ gap: 4 }}>
            {sum.kinds.map(k => (
              <Tip key={k.kind} x={x} content={`${t(`kind.${k.kind}`)} · ${t('runs.count', { count: k.count })} · ${t('tip.ran', { d: dur(x, k.ran) })} · ${t('tip.waited', { d: dur(x, k.wait) })}`}>
                <Pressable accessibilityRole="button" accessibilityState={{ selected: f.kind.includes(k.kind) }} onPress={() => toggle('kind', k.kind as Kind)}
                  style={st => ({ flexDirection: 'row', alignItems: 'center', gap: 10, height: 34, paddingHorizontal: 6, borderRadius: 6,
                    backgroundColor: f.kind.includes(k.kind) || hovered(st) ? c.surface2 : 'transparent' })}>
                  <KindBadge x={x} kind={k.kind} size={20} />
                  <Text numberOfLines={1} style={{ width: 96, color: c.foreground, fontSize: 13 }}>{t(`kind.${k.kind}`)}</Text>
                  <Bars x={x} ran={k.ran} wait={k.wait} max={kindMax} color={kindColor(x, k.kind)} />
                  <Text numberOfLines={1} style={{ width: 36, color: c.foreground, fontSize: 12, textAlign: 'right', ...NUM }}>{k.count}</Text>
                  <Text numberOfLines={1} style={{ width: 36, color: k.failed ? c.statusDanger : c.foregroundMuted, fontSize: 12, textAlign: 'right', ...NUM }}>
                    {k.failed || '–'}
                  </Text>
                </Pressable>
              </Tip>
            ))}
            {sum.kinds.length === 0 ? <Text style={muted(x, 13)}>{t('runs.none')}</Text> : null}
          </View>
        </Panel>

        <Panel x={x} flex={!compact} icon="Folders" title={<Title x={x}>{t('runs.byProject')}</Title>}>
          {/* Under the title, not beside it: four sort labels and a title do not fit one row in German. */}
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', columnGap: 14, rowGap: 8 }}>
            <Segmented x={x} value={projectSort} onChange={setProjectSort}
              options={(['ran', 'wait', 'count', 'failed'] as const).map(v => ({ value: v, label: t(`runs.sort.${v}`) }))} />
            <BarsLegend x={x} />
          </View>
          <View style={{ gap: 4 }}>
            {(allProjects ? projects : projects.slice(0, 8)).map(p => (
              <Pressable key={p.project} accessibilityRole="button" accessibilityState={{ selected: f.project === p.project }}
                onPress={() => setF(q => ({ ...q, project: q.project === p.project ? null : p.project }))}
                style={st => ({ flexDirection: 'row', alignItems: 'center', gap: 10, height: 30, paddingHorizontal: 6, borderRadius: 6,
                  backgroundColor: f.project === p.project || hovered(st) ? c.surface2 : 'transparent' })}>
                <Text numberOfLines={1} style={{ width: compact ? 110 : 150, color: c.foreground, fontSize: 13 }}>{p.project}</Text>
                <Bars x={x} ran={p.ran} wait={p.wait} max={projectMax} color={c.accent} />
                <Text numberOfLines={1} style={{ minWidth: 52, color: projectSort === 'failed' && p.failed ? c.statusDanger : c.foreground, fontSize: 12, textAlign: 'right', ...NUM }}>{metric(p)}</Text>
              </Pressable>
            ))}
            {projects.length > 8 ? (
              <Pressable accessibilityRole="button" onPress={() => setAllProjects(a => !a)} style={{ alignSelf: 'flex-start', paddingVertical: 6, paddingHorizontal: 6 }}>
                <Text style={{ color: c.accent, fontSize: 12, fontWeight: '500' }}>{allProjects ? t('runs.showLess') : t('runs.showAll', { n: projects.length })}</Text>
              </Pressable>
            ) : null}
            {projects.length === 0 ? <Text style={muted(x, 13)}>{t('runs.none')}</Text> : null}
          </View>
        </Panel>

        <Panel x={x} flex={!compact} icon="Hourglass" title={<Title x={x}>{t('runs.topWaits')}</Title>}>
          <View style={{ gap: 4 }}>
            {top.slice(0, 8).map(r => (
              <View key={r.id}>
                <Pressable accessibilityRole="button" accessibilityState={{ expanded: topSel === r.id }} onPress={() => setTopSel(s => (s === r.id ? null : r.id))}
                  {...menuProps(at => runMenu(r, at))}
                  style={st => ({ flexDirection: 'row', alignItems: 'center', gap: 10, height: 30, paddingHorizontal: 6, borderRadius: 6,
                    backgroundColor: topSel === r.id || hovered(st) ? c.surface2 : 'transparent' })}>
                  <KindBadge x={x} kind={r.kind} size={18} />
                  <Text numberOfLines={1} style={{ width: compact ? 100 : 120, color: c.foreground, fontSize: 13 }}>{r.project}</Text>
                  <View style={{ flex: 1, height: 6, borderRadius: 3, backgroundColor: c.surface2, overflow: 'hidden' }}>
                    <View style={{ width: pct(r.wait, top[0].wait), height: 6, borderRadius: 3, backgroundColor: c.statusWarning }} />
                  </View>
                  <Text numberOfLines={1} style={{ minWidth: 48, color: c.foreground, fontSize: 12, textAlign: 'right', ...NUM }}>{dur(x, r.wait)}</Text>
                </Pressable>
                {topSel === r.id ? <Detail x={x} r={r} onCopy={() => copy(r)} /> : null}
              </View>
            ))}
            {top.length === 0 ? <Text style={muted(x, 13)}>{t('runs.none')}</Text> : null}
          </View>
        </Panel>
      </View>

      <Panel x={x} icon="ListTree" title={<Title x={x}>{t('tab.runs')}</Title>}
        right={<Text style={{ ...muted(x), ...NUM }}>{active ? t('runs.of', { shown: shown.length, total: data.runs.length }) : t('runs.count', { count: shown.length })}</Text>}>
        {data.runs.length === 0 ? <Text style={muted(x, 13)}>{t('runs.empty')}</Text>
          : <Table x={x} runs={shown} compact={compact} hosts={hosts} onMenu={runMenu} onCopy={copy} />}
      </Panel>

      <ContextMenu x={x} at={menu?.at ?? null} title={menu?.title} items={menu?.items ?? []} onClose={() => setMenu(null)} />
    </View>
  )
}
