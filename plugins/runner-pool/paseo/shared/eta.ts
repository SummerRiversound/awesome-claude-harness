import { percentile } from './runs'
import type { Eta, LoggedRun, Span, StatusView } from './status'
import { kindOf } from './view'

/** How long a run usually takes, in seconds, and what that rests on. */
export interface Estimate { p50: number; p90: number; basis: Eta['basis']; n: number }

const LAST = 20 // the recent runs a guess is made from

/** The command as runner-pool logs it (first 160 characters), without its output redirections or scratch paths. */
export function tidy(cmd: string): string {
  return cmd.slice(0, 160)
    .replace(/\s*(?:\d?>>?&?\s*\S+|\|\s*(?:tail|head)\b[^|;&]*)/g, '')
    .replace(/\/(?:private\/)?tmp\/\S+/g, '<tmp>')
    .trim()
}

const base = (cwd: string | null) => (cwd ?? '').split('/').filter(Boolean).pop() ?? ''

/** The kind a run is compared by, with a test run split by how much it covers: a whole suite, `related`, a name
 * filter, or one, a few (2-5) or many named test files. A 200-file `related` is not timed against one-file runs. */
export function shapeOf(cmd: string): string {
  const k = kindOf(cmd)
  if (k !== 'test') return k
  if (/\brelated\b|--findRelatedTests/.test(cmd)) return 'test:related'
  const files = (cmd.match(/\S+\.(?:test|spec)\.[cm]?[jt]sx?\b|\S*test_\w+\.py\b|\S+_test\.(?:py|go)\b/g) ?? []).length
  if (!files) return /\s(?:-k|-t|-g|--grep|--testNamePattern)[\s=]|::/.test(cmd) ? 'test:filtered' : 'test:suite'
  return files === 1 ? 'test:1' : files <= 5 ? 'test:few' : 'test:many'
}

/** A guess per run from the log, on the machine it runs on (this Mac and a node can differ several times over): the
 * same command in the same project, else the same shape there, else the same shape anywhere on that machine, and only
 * when that machine has none, the same command then the same shape on any machine (the narrower ones need fewer runs to be trusted). Stopped
 * runs are left out. */
export function estimator(runs: LoggedRun[]): (cmd: string, cwd: string | null, host?: string) => Estimate | null {
  const byCmd = new Map<string, number[]>()
  const byProject = new Map<string, number[]>()
  const byKind = new Map<string, number[]>()
  const anyHost = new Map<string, number[]>()
  const cmdAnyHost = new Map<string, number[]>()
  const add = (m: Map<string, number[]>, k: string, v: number) => (m.get(k) ?? m.set(k, []).get(k)!).push(v)
  for (const r of runs) {
    if (r.code >= 128) continue
    const k = shapeOf(r.cmd)
    add(byCmd, `${r.host}\n${r.cwd}\n${tidy(r.cmd)}`, r.ran)
    add(byProject, `${r.host}\n${r.cwd}\n${k}`, r.ran)
    add(byKind, `${r.host}\n${k}`, r.ran)
    add(anyHost, k, r.ran)
    add(cmdAnyHost, `${r.cwd}\n${tidy(r.cmd)}`, r.ran)
  }
  return (cmd, cwd, host = 'local') => {
    const k = shapeOf(cmd)
    const tiers: [Map<string, number[]>, string, number, Estimate['basis']][] = [
      [byCmd, `${host}\n${base(cwd)}\n${tidy(cmd)}`, 1, 'cmd'], [byProject, `${host}\n${base(cwd)}\n${k}`, 3, 'project'],
      [byKind, `${host}\n${k}`, 3, 'kind'], [cmdAnyHost, `${base(cwd)}\n${tidy(cmd)}`, 1, 'cmd'], [anyHost, k, 3, 'kind'],
    ]
    for (const [m, key, min, basis] of tiers) {
      const v = m.get(key)?.slice(-LAST)
      if (v && v.length >= min) return { p50: percentile(v, 0.5)!, p90: percentile(v, 0.9)!, basis, n: v.length }
    }
    return null
  }
}

interface Hold { start: number; end: number; tokens: number }

/** When each waiting run starts if every run takes `pick` of its guess: big runs in arrival order take the first
 * moment enough tokens are free here, or a free slot on any node when they may go there. Seconds from now. */
function simulate(spans: Span[], s: StatusView, guess: (x: Span) => Estimate | null, pick: 'p50' | 'p90'): Map<Span, number> {
  const now = s.now
  const dur = (x: Span) => guess(x)?.[pick] ?? 60
  // A run past its long guess says little about when it ends; the longer it has run, the longer it is taken to
  // keep going (a quarter of that again for the likely start, as long again for the long one).
  const endOf = (x: Span) => {
    const ran = now - x.start
    const g = guess(x)
    if (g && ran > g.p90 * 1000) return now + ran * (pick === 'p50' ? 0.25 : 1)
    return Math.max(now + 1000, x.start + dur(x) * 1000)
  }
  const holds: Hold[] = spans.filter(x => x.state === 'running' && x.where === 'local').map(x => ({ start: now, end: endOf(x), tokens: x.tokens ?? 1 }))
  // One pool of slots over the nodes that answer: a run takes whichever frees first, on any of them.
  const slots: number[] = []
  for (const n of s.nodes.filter(n => !n.down)) {
    const busy = spans.filter(x => x.state === 'running' && x.where === n.host).map(endOf)
    slots.push(...busy, ...Array<number>(Math.max(0, n.slots - busy.length)).fill(now))
  }
  const total = s.mac?.tokens ?? 1
  const out = new Map<Span, number>()
  let after = now
  for (const x of spans.filter(y => y.state === 'waiting').sort((a, b) => a.queued - b.queued)) {
    const need = Math.min(x.tokens ?? 1, total)
    const cap = need > 1 ? total - (s.mac?.lane ?? 0) : total
    const free = (t: number) => cap - holds.filter(h => h.start <= t && t < h.end).reduce((n, h) => n + h.tokens, 0)
    const here = [after, ...holds.map(h => h.end).filter(t => t > after)].sort((a, b) => a - b).find(t => free(t) >= need) ?? Infinity
    const i = x.node && slots.length ? slots.indexOf(Math.min(...slots)) : -1
    const there = i >= 0 ? Math.max(now, slots[i]) : Infinity
    const start = Math.min(here, there)
    if (start === Infinity) continue
    if (there < here) slots[i] = start + dur(x) * 1000
    else {
      holds.push({ start, end: start + dur(x) * 1000, tokens: need })
      after = start
    }
    out.set(x, (start - now) / 1000)
  }
  return out
}

/** Each running run's time left and each waiting run's time to start, as a range from the likely time to a long one. */
export function withEta(s: StatusView, runs: LoggedRun[]): Span[] {
  const guessOf = estimator(runs)
  const cache = new Map<Span, Estimate | null>()
  // A waiting run has no machine yet; it is guessed as it would run here.
  const guess = (x: Span) => (cache.has(x) ? cache.get(x)! : cache.set(x, guessOf(x.cmd, x.cwd, x.state === 'running' ? x.where : 'local')).get(x)!)
  const lo = simulate(s.spans, s, guess, 'p50')
  const hi = simulate(s.spans, s, guess, 'p90')
  return s.spans.map(x => {
    const g = guess(x)
    if (x.state === 'running' && g) {
      const ran = (s.now - x.start) / 1000
      return { ...x, eta: { lo: Math.max(0, g.p50 - ran), hi: Math.max(0, g.p90 - ran), over: ran > g.p90, basis: g.basis, n: g.n, usual: g.p50 } }
    }
    if (x.state === 'waiting' && lo.has(x)) {
      const a = lo.get(x)!
      return { ...x, eta: { lo: a, hi: Math.max(a, hi.get(x) ?? a), over: false, basis: g?.basis ?? null, n: g?.n ?? 0 } }
    }
    return x
  })
}
