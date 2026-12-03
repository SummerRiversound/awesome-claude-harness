// A vitest reporter runner-pool adds next to the run's own reporters. It prints nothing; it keeps
// {done, total, failed, updated} (test files, epoch ms) in the JSON file $RUNNER_POOL_PROGRESS names, so the dashboard
// shows how far the run is. Uses only reporter hooks vitest 3 and 4 both call.
import { renameSync, writeFileSync } from 'node:fs'

const EVERY = 500 // ms between writes
const BEAT = 10_000 // ms: a rewrite while one file runs long, so a reader can tell a live run from a dead one

export default class RunnerPoolProgress {
  /** vitest passes the reporter's options from its config ({} here); `path` and `now` are for tests. */
  constructor({ path = process.env.RUNNER_POOL_PROGRESS, now = Date.now } = {}) {
    Object.assign(this, { path, now, done: 0, total: 0, failed: 0, last: 0, timer: null, beat: null })
  }

  onTestRunStart(specifications) {
    Object.assign(this, { done: 0, total: specifications.length, failed: 0 })
    clearInterval(this.beat)
    this.beat = setInterval(() => this.flush(), BEAT)
    this.beat.unref?.()
    this.flush()
  }

  onTestModuleEnd(testModule) {
    this.done++
    if (testModule.state() === 'failed') this.failed++
    this.soon()
  }

  onTestRunEnd() {
    clearInterval(this.beat)
    this.flush()
  }

  /** A write now, or once EVERY ms have passed since the last one. */
  soon() {
    if (this.timer) return
    const wait = this.last + EVERY - this.now()
    if (wait <= 0) return this.flush()
    this.timer = setTimeout(() => this.flush(), wait)
    this.timer.unref?.()
  }

  flush() {
    clearTimeout(this.timer)
    this.timer = null
    if (!this.path) return
    this.last = this.now()
    const tmp = `${this.path}.${process.pid}.tmp`
    try {
      writeFileSync(tmp, JSON.stringify({ done: this.done, total: this.total, failed: this.failed, updated: this.last }))
      renameSync(tmp, this.path)
    } catch {
      // the dashboard falls back to the log or the time; never fail the run over it
    }
  }
}
