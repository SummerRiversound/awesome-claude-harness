import { execFile } from 'node:child_process'
import { existsSync, readdirSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { hourSummary, type LoggedRun, parseRuns, type StatusView } from '../shared/status'
import { withEta } from '../shared/eta'
import { toSpans } from '../shared/view'
import { readTail, withProgress } from './progress'

/** What finding runner-pool reads from the machine; tests pass fakes. */
export interface Where { env: Record<string, string | undefined>; home: string; exists(path: string): boolean; list(dir: string): string[] }

const realWhere: Where = {
  env: process.env, get home() { return homedir() }, exists: existsSync,
  list: dir => { try { return readdirSync(dir) } catch { return [] } },
}

const newer = (a: string, b: string) => a.split('.').map(Number).reduce((d, x, i) => d || x - Number(b.split('.')[i]), 0)

/**
 * runner-pool's wrapper, and the places looked in, in order: RUNNER_POOL_BIN; the newest runner-pool in Claude Code's
 * plugin cache under $CLAUDE_CONFIG_DIR, then under ~/.claude, from any marketplace; then `runner-pool` on PATH.
 */
export function findRunnerPool(w: Where = realWhere): { bin: string | null; searched: string[] } {
  const searched: string[] = []
  const bin = w.env.RUNNER_POOL_BIN
  if (bin) {
    searched.push(bin)
    if (w.exists(bin)) return { bin, searched }
  }
  const roots = [w.env.CLAUDE_CONFIG_DIR, join(w.home, '.claude')].filter((r, i, all): r is string => !!r && all.indexOf(r) === i)
  for (const root of roots) {
    const cache = join(root, 'plugins', 'cache')
    searched.push(join(cache, '*', 'runner-pool'))
    const found = w.list(cache).flatMap(market => {
      const dir = join(cache, market, 'runner-pool')
      return w.list(dir).filter(v => /^\d+\.\d+\.\d+$/.test(v) && w.exists(join(dir, v, 'scripts', 'runner-pool'))).map(v => ({ v, path: join(dir, v, 'scripts', 'runner-pool') }))
    }).sort((a, b) => newer(a.v, b.v)).pop()
    if (found) return { bin: found.path, searched }
  }
  searched.push('PATH')
  for (const dir of (w.env.PATH ?? '').split(':').filter(Boolean)) {
    if (w.exists(join(dir, 'runner-pool'))) return { bin: join(dir, 'runner-pool'), searched }
  }
  return { bin: null, searched }
}

function statusJson(bin: string): Promise<Record<string, any>> {
  return new Promise((resolve, reject) =>
    execFile(bin, ['--status', '--json'], { timeout: 20_000 }, (err, stdout) => (err ? reject(err) : resolve(JSON.parse(stdout)))))
}

/** The last ~200 KB of the run log, read from its end: enough for the recent list and the last hour. */
const tail = (path: string): string => readTail(path, 200_000)?.text ?? ''

const empty = (error: NonNullable<StatusView['error']>): StatusView =>
  ({ now: Date.now(), mac: null, nodes: [], spans: [], hour: hourSummary([], Date.now()), error })

/** The view from `runner-pool --status --json` and the run log: each node as configured, every run on every node. */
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

const FRESH_MS = 3_000
let last: { at: number; view: Promise<StatusView> } | null = null

/** The status, shared by every read within three seconds, so the sidebar, the screen and other windows cost one run. */
export function loadStatus(): Promise<StatusView> {
  const now = Date.now()
  if (!last || now - last.at >= FRESH_MS) last = { at: now, view: readStatus() }
  return last.view
}

async function readStatus(): Promise<StatusView> {
  const { bin, searched } = findRunnerPool()
  if (!bin) return empty({ code: 'notInstalled', detail: null, searched })
  try {
    const s = await statusJson(bin)
    const view = toView(s, parseRuns(tail(s.runs_log ?? join(homedir(), '.cache', 'runner-pool', 'runs.jsonl'))), Date.now())
    return { ...view, spans: await withProgress(view.spans, view.now) }
  } catch (e) {
    return empty({ code: 'statusFailed', detail: (e as Error).message.slice(0, 200), searched: [] })
  }
}
