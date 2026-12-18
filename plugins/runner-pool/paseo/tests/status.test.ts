import assert from 'node:assert/strict'
import { chmodSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { findRunnerPool, loadStatus, toView, type Where } from '../server/status'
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

/** A file system holding only `files`, listing the directories they imply. */
function fakeWhere(files: string[], env: Where['env'] = {}): Where {
  return {
    env, home: '/home/u',
    exists: p => files.includes(p),
    list: dir => [...new Set(files.filter(f => f.startsWith(`${dir}/`)).map(f => f.slice(dir.length + 1).split('/')[0]))],
  }
}

test('runner-pool is found in the plugin cache under CLAUDE_CONFIG_DIR before ~/.claude', () => {
  const moved = '/cfg/plugins/cache/awesome-claude-harness/runner-pool/2.17.0/scripts/runner-pool'
  const home = '/home/u/.claude/plugins/cache/awesome-claude-harness/runner-pool/2.18.0/scripts/runner-pool'
  assert.equal(findRunnerPool(fakeWhere([moved, home], { CLAUDE_CONFIG_DIR: '/cfg' })).bin, moved)
})

test('runner-pool is found under a marketplace added by another name, newest version first', () => {
  const old = '/home/u/.claude/plugins/cache/my-fork/runner-pool/2.9.0/scripts/runner-pool'
  const fresh = '/home/u/.claude/plugins/cache/my-fork/runner-pool/2.10.0/scripts/runner-pool'
  assert.equal(findRunnerPool(fakeWhere([old, fresh])).bin, fresh)
})

test('runner-pool is found on PATH when no plugin cache holds it', () => {
  assert.equal(findRunnerPool(fakeWhere(['/opt/bin/runner-pool'], { PATH: '/usr/bin:/opt/bin' })).bin, '/opt/bin/runner-pool')
})

test('RUNNER_POOL_BIN wins over every other place', () => {
  const cached = '/home/u/.claude/plugins/cache/awesome-claude-harness/runner-pool/2.17.0/scripts/runner-pool'
  assert.equal(findRunnerPool(fakeWhere(['/x/runner-pool', cached], { RUNNER_POOL_BIN: '/x/runner-pool' })).bin, '/x/runner-pool')
})

test('runner-pool not found names every place it looked, in order', () => {
  const r = findRunnerPool(fakeWhere([], { RUNNER_POOL_BIN: '/x/runner-pool', CLAUDE_CONFIG_DIR: '/cfg', PATH: '/usr/bin' }))
  assert.equal(r.bin, null)
  assert.deepEqual(r.searched, ['/x/runner-pool', '/cfg/plugins/cache/*/runner-pool', '/home/u/.claude/plugins/cache/*/runner-pool', 'PATH'])
})

test('runner-pool not installed is a notInstalled error code, not an English sentence', async () => {
  const before = { ...process.env }
  process.env.RUNNER_POOL_BIN = '/nonexistent/runner-pool'
  process.env.CLAUDE_CONFIG_DIR = '/nonexistent/cfg'
  process.env.HOME = '/nonexistent/home'
  process.env.PATH = '/nonexistent/bin'
  try {
    await new Promise(r => setTimeout(r, 3_100)) // past the shared read of the test above
    const v = await loadStatus()
    assert.equal(v.error?.code, 'notInstalled')
    assert.ok(v.error?.searched.includes('/nonexistent/runner-pool'))
    assert.equal(v.mac, null)
    assert.ok(statusView.safeParse(v).success)
  } finally {
    for (const k of ['RUNNER_POOL_BIN', 'CLAUDE_CONFIG_DIR', 'HOME', 'PATH']) {
      if (before[k] == null) delete process.env[k]
      else process.env[k] = before[k]
    }
  }
})
