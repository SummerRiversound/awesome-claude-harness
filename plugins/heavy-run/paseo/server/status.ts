import { execFile } from 'node:child_process'
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { hourSummary, parseRuns, type StatusView } from '../shared/status'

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

const run = (h: Record<string, any>) => ({ tokens: h.tokens ?? null, held: h.held ?? null, cmd: h.cmd ?? null, cwd: h.cwd ?? null, since: h.since ?? null })

export async function loadStatus(): Promise<StatusView> {
  const bin = heavyRunPath()
  if (!bin) return { mac: null, remote: null, recent: [], hour: hourSummary([], Date.now()), error: 'heavy-run is not installed' }
  try {
    const s = await statusJson(bin)
    const runs = parseRuns(tail(s.runs_log ?? join(homedir(), '.cache', 'heavy-run', 'runs.jsonl')))
    const r = s.remote
    return {
      mac: { cores: s.cores, tokens: s.tokens, used: s.tokens_in_use, load: s.load, memFree: s.mem_free ?? null, holders: s.holders.map(run), waiting: s.waiting.map(run) },
      remote: r ? { host: r.host, slots: r.slots, running: r.running.map(run), down: r.down, load: r.load ?? null, cores: r.cores ?? null } : null,
      recent: runs.slice(-20).reverse(),
      hour: hourSummary(runs, Date.now()),
      error: null,
    }
  } catch (e) {
    return { mac: null, remote: null, recent: [], hour: hourSummary([], Date.now()), error: `heavy-run --status failed: ${(e as Error).message.slice(0, 200)}` }
  }
}
