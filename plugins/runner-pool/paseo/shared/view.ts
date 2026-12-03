import type { FileCount, Kind, LoggedRun, Span, StatusView } from './status'

export type { Kind, Span }

export function kindOf(cmd: string): Kind {
  if (/\bgit\s+(?:-\S+\s+(?:\S+\s+)?)*(?:commit|push)\b/.test(cmd)) return 'git'
  if (/type-?check|\btsc\b|pyright|mypy/.test(cmd)) return 'check'
  if (/\blint\b|eslint|prettier|ruff|markdownlint/.test(cmd)) return 'lint'
  if (/vitest|jest|pytest|playwright|mocha|\bnpm\s+(?:run\s+)?(?:test|t)\b/.test(cmd)) return 'test'
  return 'other'
}

/** Rows of spans that do not overlap (waits included), earliest first, each span in the first row it fits. */
export function packRows(spans: Span[]): Span[][] {
  const rows: Span[][] = []
  for (const s of [...spans].sort((a, b) => a.queued - b.queued)) {
    const row = rows.find(r => r[r.length - 1].end <= s.queued)
    if (row) row.push(s)
    else rows.push([s])
  }
  return rows
}

/** "11:42:10" from runner-pool's lock files, as today's epoch ms (yesterday when it would be in the future). */
export function sinceMs(since: string | null | undefined, now: number): number | null {
  const m = since?.match(/^(\d\d):(\d\d):(\d\d)$/)
  if (!m) return null
  const d = new Date(now)
  d.setHours(Number(m[1]), Number(m[2]), Number(m[3]), 0)
  const t = d.getTime()
  return t > now + 60_000 ? t - 86_400_000 : t
}

/** A lock file's entry as runner-pool --status --json prints it. */
export interface Live { pid?: number | null; tokens?: number | null; held?: number | null; cmd?: string | null; cwd?: string | null; since?: string | null; node?: boolean; host?: string; log?: string | null; progress?: string | null; progress_now?: FileCount | null }

/** Logged runs that ended inside the window, plus what runs and waits now, as timeline spans. */
export function toSpans(
  runs: LoggedRun[],
  /** `node`: runs on the nodes, each naming its node's host. */
  live: { holders: Live[]; waiting: Live[]; node: Live[] },
  now: number,
  windowMs = 15 * 60_000,
): Span[] {
  const out: Span[] = []
  for (const r of runs) {
    const queued = Date.parse(r.start)
    const start = queued + r.waited * 1000
    const end = start + r.ran * 1000
    if (Number.isNaN(queued) || end < now - windowMs) continue
    out.push({ queued, start, end, kind: kindOf(r.cmd), state: 'done', where: r.host, tokens: r.host === 'local' ? r.tokens : null, code: r.code, cmd: r.cmd, cwd: r.cwd, note: r.note, pid: null, since: null })
  }
  const add = (h: Live, state: Span['state'], where: string) => {
    const at = sinceMs(h.since, now) ?? now
    const cmd = h.cmd ?? '?'
    out.push({ queued: at, start: state === 'waiting' ? now : at, end: now, kind: kindOf(cmd), state, where, tokens: h.held ?? h.tokens ?? null, code: null, cmd, cwd: h.cwd ?? null, note: null, pid: h.pid ?? null, since: h.since ?? null, ...(state === 'waiting' ? { node: !!h.node } : { log: h.log ?? null, progressFile: h.progress ?? null, progressNow: h.progress_now ?? null }) })
  }
  live.holders.forEach(h => add(h, 'running', 'local'))
  live.node.forEach(h => add(h, 'running', h.host ?? 'node'))
  live.waiting.forEach(h => add(h, 'waiting', 'queue'))
  return out
}

/** Where a 0..max value sits on a bar, in percent, clamped. */
export const pct = (v: number, max: number) => `${Math.max(0, Math.min(100, (v / max) * 100))}%` as `${number}%`

export interface Situation {
  key: 'nodeDown' | 'someDown' | 'nodeIdle' | 'busy' | 'calm' | 'idle'
  tone: 'good' | 'warn' | 'bad'
  running: number
  waiting: number
  /** Free slots, summed over the nodes that answer. */
  free: number
  /** Seconds the oldest waiting run has waited. */
  oldest: number
  /** Hosts of the nodes that do not answer, joined for the headline. */
  down: string
}

/** The one-line answer at the top of the screen: the most pressing state wins. */
export function situation(s: StatusView): Situation {
  const running = s.spans.filter(x => x.state === 'running').length
  const queue = s.spans.filter(x => x.state === 'waiting')
  const waiting = queue.length
  const up = s.nodes.filter(n => !n.down)
  const busyOn = (host: string) => s.spans.filter(x => x.state === 'running' && x.where === host).length
  const free = up.reduce((n, node) => n + Math.max(0, node.slots - busyOn(node.host)), 0)
  const oldest = waiting ? Math.round((s.now - Math.min(...queue.map(x => x.queued))) / 1000) : 0
  const down = s.nodes.filter(n => n.down).map(n => n.host)
  const base = { running, waiting, free, oldest, down: down.join(', ') }
  if (down.length && !up.length) return { ...base, key: 'nodeDown', tone: waiting ? 'bad' : 'warn' }
  if (down.length) return { ...base, key: 'someDown', tone: 'warn' }
  if (waiting && free) return { ...base, key: 'nodeIdle', tone: 'warn' }
  if (waiting) return { ...base, key: 'busy', tone: 'warn' }
  return { ...base, key: running ? 'calm' : 'idle', tone: 'good' }
}

/** Seconds as the unit a person would say: under 90 s in seconds, under 90 min in minutes, under 36 h in hours, else days. */
export function duration(sec: number): ['sec' | 'min' | 'hour' | 'day', number] {
  if (sec < 90) return ['sec', Math.round(sec)]
  if (sec < 5400) return ['min', Math.round(sec / 60)]
  if (sec < 129_600) return ['hour', Math.round(sec / 360) / 10]
  return ['day', Math.round(sec / 8640) / 10]
}
