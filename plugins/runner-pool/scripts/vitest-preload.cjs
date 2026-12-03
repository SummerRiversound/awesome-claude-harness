// runner-pool loads this into every node process of a vitest run (NODE_OPTIONS --require). In the vitest process
// whose arguments it planned for, it adds the --reporter flags it chose ($RUNNER_POOL_VITEST: [{args, flags}]): the
// reporters the run would have had, plus the progress one. Anywhere else (npm, vitest's workers, a vitest call with
// other arguments) it does nothing.
const plan = process.env.RUNNER_POOL_VITEST
if (plan && /(?:^|[\\/])vitest(?:\.mjs)?$/.test(process.argv[1] || '') && require('node:worker_threads').isMainThread) {
  try {
    const args = JSON.stringify(process.argv.slice(2))
    const call = JSON.parse(plan).find(c => JSON.stringify(c.args) === args)
    if (call) process.argv.push(...call.flags)
  } catch {
    // the run goes without the progress reporter
  }
}
