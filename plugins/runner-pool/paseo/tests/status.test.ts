import assert from 'node:assert/strict'
import { chmodSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { loadStatus, toView } from '../server/status'
import { statusView } from '../shared/status'
import { situation } from '../shared/view'

// A real `runner-pool --status --json` with paths made generic, its single node moved under the `nodes` key (each
// running entry naming its host) and a second node `desk` added, down, as runner-pool reports one it cannot reach.
const STATUS = JSON.parse(readFileSync(join(import.meta.dirname, 'fixtures', 'status.json'), 'utf8'))
const NOW = new Date(2026, 11, 2, 16, 10, 0).getTime()

test('status: each node as configured, and every run on a node placed on its host', () => {
  const v = toView(STATUS, [], NOW)
  assert.deepEqual(statusView.parse(v), v)
  assert.deepEqual(v.nodes, [
    { host: 'wsl', slots: 4, down: false, load: 18.68, cores: 12 },
    { host: 'desk', slots: 2, down: true, load: null, cores: null },
  ])
  const at = (state: string, where: string) => v.spans.filter(s => s.state === state && s.where === where).length
  assert.deepEqual([at('running', 'local'), at('running', 'wsl'), at('running', 'desk'), at('waiting', 'queue')], [3, 4, 0, 2])
  const sit = situation(v)
  assert.deepEqual([sit.key, sit.free, sit.down], ['someDown', 0, 'desk'])
})

test('status: no nodes configured is an empty list, not a missing node', () => {
  const v = toView({ ...STATUS, nodes: [] }, [], NOW)
  assert.deepEqual(v.nodes, [])
  assert.equal(v.spans.filter(s => s.state === 'running' && s.where !== 'local').length, 0)
  assert.notEqual(situation(v).key, 'nodeDown')
})

test('status reads a few seconds apart share one runner-pool --status run', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'runner-pool-status-'))
  const before = process.env.RUNNER_POOL_BIN
  process.env.RUNNER_POOL_BIN = join(dir, 'runner-pool')
  writeFileSync(join(dir, 'status.json'), JSON.stringify({ ...STATUS, holders: [], waiting: [], nodes: [], runs_log: join(dir, 'runs.jsonl') }))
  writeFileSync(process.env.RUNNER_POOL_BIN, `#!/bin/sh\necho x >> ${join(dir, 'calls')}\ncat ${join(dir, 'status.json')}\n`)
  chmodSync(process.env.RUNNER_POOL_BIN, 0o755)
  try {
    const [a, b] = await Promise.all([loadStatus(), loadStatus()])
    await loadStatus()
    assert.equal(a.error, null)
    assert.equal(b, a)
    assert.equal(readFileSync(join(dir, 'calls'), 'utf8'), 'x\n')
  } finally {
    if (before == null) delete process.env.RUNNER_POOL_BIN
    else process.env.RUNNER_POOL_BIN = before
    rmSync(dir, { recursive: true })
  }
})
