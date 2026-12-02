import assert from 'node:assert/strict'
import { test } from 'node:test'
import { hourSummary, parseRuns } from '../shared/status'

// runs.jsonl writes local time without a zone, as Date.parse reads it
const at = (min: number) => (min < 0 ? `2026-12-02T09:${String(60 + min).padStart(2, '0')}:00` : `2026-12-02T10:${String(min).padStart(2, '0')}:00`)
const line = (start: string, host: string, waited: number, note: string | null = null) =>
  JSON.stringify({ start, host, tokens: host === 'local' ? 3 : 0, waited, ran: 60, code: 0, cmd: 'npm run type-check', cwd: 'portal', note })

test('the last hour counts node runs, local fallbacks and the median wait of runs that waited', () => {
  const now = Date.parse('2026-12-02T11:00:00')
  const runs = parseRuns([
    line(at(-30), 'wsl', 0), // over an hour ago: left out
    line(at(5), 'wsl', 0),
    line(at(10), 'local', 120, 'remote wsl recently unreachable'),
    line(at(20), 'local', 30),
    line(at(40), 'wsl', 300),
    '{"torn',
  ].join('\n'))
  assert.equal(runs.length, 5)
  assert.deepEqual(hourSummary(runs, now), { runs: 4, onNode: 2, fellBack: 1, medianWait: 120 })
})

test('no runs means no median rather than zero', () => {
  assert.deepEqual(hourSummary([], Date.now()), { runs: 0, onNode: 0, fellBack: 0, medianWait: null })
})
