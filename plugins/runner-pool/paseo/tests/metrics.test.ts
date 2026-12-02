import assert from 'node:assert/strict'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { nodeHosts, parseNodes, reconcile } from '../server/metrics'
import { columnsOf } from '../shared/metrics'

test('the node file gives one host per line, in order, skipping comments, blanks, repeats and option-like words', () => {
  assert.deepEqual(parseNodes('# machines\nwsl slots=4 workers=3\n\n  desk slots=2   # the tower\nwsl\n-oProxyCommand=x\nlaptop\n'), ['wsl', 'desk', 'laptop'])
  assert.deepEqual(parseNodes(''), [])
})

test('the sampled machines follow the node file as it changes, keeping the history of nodes that stay', () => {
  const dir = mkdtempSync(join(tmpdir(), 'heavy-nodes-'))
  const before = process.env.RUNNER_POOL_NODES
  process.env.RUNNER_POOL_NODES = join(dir, 'nodes')
  try {
    assert.deepEqual(nodeHosts(), []) // no file: no nodes
    writeFileSync(process.env.RUNNER_POOL_NODES, 'wsl slots=4\n')
    let probes = reconcile(new Map<string, { host: string }>(), nodeHosts(), host => ({ host }))
    const wsl = probes.get('wsl')
    writeFileSync(process.env.RUNNER_POOL_NODES, 'desk slots=2\nwsl slots=4\n')
    probes = reconcile(probes, nodeHosts(), host => ({ host }))
    assert.deepEqual([...probes.keys()], ['desk', 'wsl'])
    assert.equal(probes.get('wsl'), wsl)
    writeFileSync(process.env.RUNNER_POOL_NODES, 'desk\n')
    assert.deepEqual([...reconcile(probes, nodeHosts(), host => ({ host })).keys()], ['desk'])
  } finally {
    if (before == null) delete process.env.RUNNER_POOL_NODES
    else process.env.RUNNER_POOL_NODES = before
    rmSync(dir, { recursive: true })
  }
})

test('a chart holds one column per reading of its range, at most ninety', () => {
  assert.equal(columnsOf('3m'), 36)
  assert.equal(columnsOf('15m'), 90)
  assert.equal(columnsOf('1h'), 90)
})
