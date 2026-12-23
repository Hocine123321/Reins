import type { Executor, Planner, RunMode, RunResult, Screenshot, StepRecord } from '../shared/types'
import type { Ledger } from '../shared/ledger'
import type { Provider } from '../providers'
import { TASKS, type Task } from '../tasks/tasks'
import { runTask } from '../agent/runtime'
import { runBaseline } from '../agent/baseline'
import type { Models } from '../shared/routing'

export interface SuiteOptions {
  tasks?: Task[]
  executor: Executor
  provider: Provider
  models: Models
  modes?: RunMode[]
  maxSteps?: number
  onResult?: (result: RunResult) => void
  onStep?: (step: StepRecord) => void
  /** Emitted while the harness works, so the ledger view is live rather than dead. */
  onLedger?: (ledger: Ledger) => void
  /** Called for every screenshot taken, so the Lab can show the live frame. */
  onShot?: (shot: Screenshot) => void
  /** Answers the planning call instead of the worker model; absent means the worker model. */
  planner?: Planner
  /** A budget in USD per task run; a run that spends it stops and says why. */
  budget?: number
}

export interface ModeSummary {
  mode: RunMode
  passed: number
  total: number
  rate: number
  medianLatencyMs: number
  p95LatencyMs: number
  /** Median wall-clock task time, in ms. */
  medianDurationMs: number
  totalTokens: number
  totalSteps: number
  misclicks: number
  /** Step records whose cached prefix survived from the previous step. */
  prefixStability: number
  /** The suite's cost in USD for this mode, from the models' published prices. */
  totalCost: number
  /** Steps asked again after the screen did not change. */
  retries: number
  /** Ticks the change gate waited on an unchanged screen before model calls. */
  gateSkips: number
  /** Input tokens served from the cache, across this mode. */
  totalCached: number
  /** Input tokens across this mode — the denominator of the cached share. */
  totalInput: number
}

export interface SuiteResult {
  startedAt: number
  durationMs: number
  executor: string
  provider: string
  /** The model that answered each tier for this run — what actually ran. */
  models: Models
  runs: RunResult[]
  summary: Record<RunMode, ModeSummary | null>
  /** harness rate ÷ baseline rate. Null when the baseline is missing. */
  lift: number | null
  /** Deterministic digest of everything that decided the scores. */
  digest: string
}

const percentile = (values: number[], p: number): number => {
  if (values.length === 0) return 0
  const sorted = [...values].sort((a, b) => a - b)
  const index = Math.min(sorted.length - 1, Math.max(0, Math.round((p / 100) * (sorted.length - 1))))
  return sorted[index] ?? 0
}

export function summarise(mode: RunMode, runs: RunResult[]): ModeSummary {
  const mine = runs.filter((r) => r.mode === mode)
  const passed = mine.filter((r) => r.passed).length
  const latencies = mine.flatMap((r) => r.steps.filter((s) => s.latencyMs > 0).map((s) => s.latencyMs))
  const stable = mine.flatMap((r) => r.steps.filter((s) => s.prefixStable)).length
  const allSteps = mine.reduce((n, r) => n + r.steps.length, 0)

  return {
    mode,
    passed,
    total: mine.length,
    rate: mine.length === 0 ? 0 : passed / mine.length,
    medianLatencyMs: percentile(latencies, 50),
    p95LatencyMs: percentile(latencies, 95),
    medianDurationMs: percentile(
      mine.map((r) => r.durationMs),
      50
    ),
    totalTokens: mine.reduce((n, r) => n + r.usage.input + r.usage.output, 0),
    totalSteps: allSteps,
    misclicks: mine.reduce((n, r) => n + r.noChangeClicks, 0),
    prefixStability: allSteps === 0 ? 0 : stable / allSteps,
    totalCost: mine.reduce((n, r) => n + r.cost, 0),
    retries: mine.flatMap((r) => r.steps.filter((s) => s.retried)).length,
    gateSkips: mine.reduce((n, r) => n + r.steps.reduce((m, s) => m + (s.gateSkipped ?? 0), 0), 0),
    totalCached: mine.reduce((n, r) => n + r.usage.cached, 0),
    totalInput: mine.reduce((n, r) => n + r.usage.input, 0)
  }
}

export async function runSuite(opts: SuiteOptions): Promise<SuiteResult> {
  const tasks = opts.tasks ?? TASKS
  const modes = opts.modes ?? ['naive', 'harness']
  const startedAt = Date.now()
  const runs: RunResult[] = []

  for (const task of tasks) {
    for (const mode of modes) {
      const result =
        mode === 'naive'
          ? await runBaseline({
              task,
              executor: opts.executor,
              provider: opts.provider,
              models: opts.models,
              ...(opts.maxSteps ? { maxSteps: opts.maxSteps } : {}),
              ...(opts.onShot ? { onShot: opts.onShot } : {})
            })
          : await runTask({
              task,
              executor: opts.executor,
              provider: opts.provider,
              models: opts.models,
              mode,
              ...(opts.onStep ? { onStep: opts.onStep } : {}),
              ...(opts.onLedger ? { onLedger: opts.onLedger } : {}),
              ...(opts.onShot ? { onShot: opts.onShot } : {}),
              ...(opts.planner ? { planner: opts.planner } : {}),
              ...(opts.budget !== undefined ? { budget: opts.budget } : {}),
              ...(opts.maxSteps ? { maxSteps: opts.maxSteps } : {})
            })
      runs.push(result)
      opts.onResult?.(result)
    }
  }

  const summary: Record<RunMode, ModeSummary | null> = {
    naive: modes.includes('naive') ? summarise('naive', runs) : null,
    harness: modes.includes('harness') ? summarise('harness', runs) : null
  }

  const lift =
    summary.naive && summary.harness && summary.naive.rate > 0
      ? summary.harness.rate / summary.naive.rate
      : null

  const digest = digestOf(runs)

  return {
    startedAt,
    durationMs: Date.now() - startedAt,
    executor: opts.executor.id,
    provider: opts.provider.id,
    models: opts.models,
    runs,
    summary,
    lift,
    digest
  }
}

/** Everything that decided a score, in a stable order. */
function digestOf(runs: RunResult[]): string {
  const payload = runs.map((r) => `${r.taskId}|${r.mode}|${r.passed}|${r.evidence}|${r.steps.length}`).join('\n')
  let hash = 0x811c9dc5
  for (let i = 0; i < payload.length; i += 1) {
    hash ^= payload.charCodeAt(i)
    hash = (hash + ((hash << 1) + (hash << 4) + (hash << 7) + (hash << 8) + (hash << 24))) >>> 0
  }
  return hash.toString(16).padStart(8, '0')
}
