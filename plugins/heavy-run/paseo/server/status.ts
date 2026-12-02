import { execFile } from 'node:child_process'
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { hourSummary, type LoggedRun, parseRuns, type StatusView } from '../shared/status'
import { withEta } from '../shared/eta'
import { toSpans } from '../shared/view'

const CACHE = join(homedir(), '.claude', 'plugins', 'cache', 'awesome-claude-harness', 'heavy-run')

/** HEAVY_RUN, else the newest installed heavy-run plugin's wrapper. */
export function heavyRunPath(): string | null {
  if (process.env.HEAVY_RUN && existsSync(process.env.HEAVY_RUN)) return process.env.HEAVY_RUN
  if (!existsSync(CACHE)) return null
  const newest = readdirSync(CACHE)
    .filter(v => /^\d+\.\d+\.\d+$/.test(v) && existsSync(join(CACHE, v, 'scripts', 'heavy-run')))
    .sort((a, b) => a.split('.').map(Number).reduce((d, x, i) => d || x - Number(b.split('.')[i]), 0))
    .pop()
  return newest ? join(CACHE, newest, 'scripts', 'heavy-run') : null
}

function statusJson(bin: string): Promise<Record<string, any>> {
  return new Promise((resolve, reject) =>
    execFile(bin, ['--status', '--json'], { timeout: 20_000 }, (err, stdout) => (err ? reject(err) : resolve(JSON.parse(stdout)))))
}

/** The last ~200 KB of the run log: enough for the recent list and the last hour. */
function tail(path: string): string {
  if (!existsSync(path)) return ''
  const size = statSync(path).size
  const text = readFileSync(path, 'utf8')
  return size > 200_000 ? text.slice(-200_000) : text
}

const empty = (error: string): StatusView =>
  ({ now: Date.now(), mac: null, nodes: [], spans: [], hour: hourSummary([], Date.now()), error })

/** The view from `heavy-run --status --json` and the run log: each node as configured, every run on every node. */
export function toView(s: Record<string, any>, runs: LoggedRun[], now: number): StatusView {
  const nodes: Record<string, any>[] = s.nodes ?? []
  const view: StatusView = {
    now,
    mac: { cores: s.cores, tokens: s.tokens, used: s.tokens_in_use, load: s.load?.[0] ?? null, memFree: s.mem_free ?? null, lane: s.small_lane ?? 0 },
    nodes: nodes.map(n => ({ host: n.host, slots: n.slots, down: !!n.down, load: n.down ? null : (n.load?.[0] ?? null), cores: n.cores ?? null })),
    spans: toSpans(runs, {
      holders: s.holders ?? [], waiting: s.waiting ?? [],
      node: nodes.flatMap(n => (n.running ?? []).map((h: Record<string, any>) => ({ ...h, host: h.host ?? n.host }))),
    }, now),
    hour: hourSummary(runs, now),
    error: null,
  }
  return { ...view, spans: withEta(view, runs) }
}

export async function loadStatus(): Promise<StatusView> {
  const bin = heavyRunPath()
  if (!bin) return empty('heavy-run is not installed')
  try {
    const s = await statusJson(bin)
    return toView(s, parseRuns(tail(s.runs_log ?? join(homedir(), '.cache', 'heavy-run', 'runs.jsonl'))), Date.now())
  } catch (e) {
    return empty(`heavy-run --status failed: ${(e as Error).message.slice(0, 200)}`)
  }
}
