import type { CheckResult, Task } from '../tasks/tasks'

/**
 * Score a finished run against the task's own predicate.
 *
 * The predicates read the fixture desktop's state. A real desktop has no such
 * state, so the predicate throws rather than returning a verdict. That is not a
 * failed task — it is a task that could not be scored, and the evidence says
 * so instead of letting the exception end the run. A fixture run is scored
 * exactly as before.
 */
export function scoreTask(task: Task, snapshot: unknown): CheckResult {
  try {
    return task.check(snapshot as Parameters<Task['check']>[0])
  } catch (err) {
    const why = err instanceof Error ? err.message : String(err)
    return {
      pass: false,
      evidence: `not scored: this task's predicate reads the fixture desktop's state, and this run did not drive it (${why})`
    }
  }
}
