import { execFile } from 'node:child_process'
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { type Outcome, RUNS_RANGE, type RunsRange, type RunsView, summarize, type Target, toRuns } from '../shared/runs'
import { parseRuns } from '../shared/status'
import { nodeHosts } from './metrics'
import { LOCK_FILE } from './processes'

const DIR = process.env.RUNNER_POOL_DIR ?? join(homedir(), '.cache', 'runner-pool')

/** The whole run log: runner-pool trims it to the last week, and the week range needs all of it. */
export function readRuns({ range }: { range: RunsRange }): RunsView {
  const now = Date.now()
  const from = now - RUNS_RANGE[range].ms
  try {
    const path = join(DIR, 'runs.jsonl')
    const runs = toRuns(parseRuns(existsSync(path) ? readFileSync(path, 'utf8') : ''), from)
    return { now, from, range, runs, summary: summarize(runs, range, now), nodes: nodeHosts(), error: null }
  } catch (e) {
    return { now, from, range, runs: [], summary: summarize([], range, now), nodes: nodeHosts(), error: (e as Error).message.slice(0, 200) }
  }
}

/** What an action needs from the machine; tests pass fakes. */
export interface Sys {
  dir: string
  uid: number
  list(dir: string): string[]
  read(path: string): string | null
  /** `ps -o uid=,pgid=,command= -p <pid>`, or null when no such process. */
  ps(pid: number): Promise<string | null>
  kill(pid: number, signal: 'SIGTERM'): void
}

export const realSys: Sys = {
  dir: DIR,
  uid: process.getuid?.() ?? -1,
  list: dir => (existsSync(dir) ? readdirSync(dir) : []),
  read: path => { try { return readFileSync(path, 'utf8') } catch { return null } },
  ps: pid => new Promise(resolve =>
    execFile('ps', ['-o', 'uid=,pgid=,command=', '-p', String(pid)], { timeout: 5_000 }, (err, out) => resolve(err || !out.trim() ? null : out))),
  kill: (pid, sig) => process.kill(pid, sig),
}

const WRAPPER = /(?:^|\/)scripts\/runner-pool(?:\s|$)/

/** Lock files that may hold the run: the queue for a waiting run, local tokens and node slots for a running one. */
function locks(sys: Sys, waiting: boolean): string[] {
  if (waiting) return sys.list(join(sys.dir, 'queue')).filter(f => /^q-.*\.lock$/.test(f)).map(f => join(sys.dir, 'queue', f))
  return sys.list(sys.dir).filter(f => LOCK_FILE.test(f)).map(f => join(sys.dir, f))
}

/**
 * Cancel a waiting run or stop a running one, re-checking at this moment that a lock file still names this pid
 * with the same `since` and command, and that the pid is this user's runner-pool wrapper. A cancelled wrapper dies
 * on TERM before it holds a token; its queue file is then free and the next runner-pool that reads the queue
 * removes it. A running wrapper stops its command's own process group on TERM.
 */
export async function act(action: 'cancel' | 'stop', t: Target, sys: Sys = realSys): Promise<Outcome> {
  const pid = t.pid
  const named = locks(sys, action === 'cancel').some(p => {
    try {
      const h = JSON.parse(sys.read(p) ?? 'null')
      return h?.pid === pid && h.since === t.since && h.cmd === t.cmd
    } catch {
      return false
    }
  })
  if (!named) return { outcome: action === 'cancel' ? 'notWaiting' : 'notRunning', pid }
  const ps = await sys.ps(pid)
  const m = ps?.trim().match(/^(\d+)\s+(\d+)\s+(.*)$/s)
  if (!m) return { outcome: 'ended', pid }
  if (Number(m[1]) !== sys.uid) return { outcome: 'otherUser', pid }
  if (!WRAPPER.test(m[3])) return { outcome: 'notWrapper', pid }
  try {
    // A wrapper that leads its own process group takes it down whole; otherwise only the wrapper, never its caller's group.
    sys.kill(action === 'stop' && Number(m[2]) === pid ? -pid : pid, 'SIGTERM')
    return { outcome: action === 'cancel' ? 'cancelled' : 'stopped', pid }
  } catch {
    return { outcome: 'failed', pid }
  }
}
