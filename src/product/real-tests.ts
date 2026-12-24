import { runMission } from './run-mission'
import { createMission, type Mission, type MissionStatus } from './mission'
import type { BrainChoice } from './brain'
import type { Models } from '../shared/routing'
import type { Executor, Screenshot, Verdict } from '../shared/types'
import type { Provider } from '../providers'
import { log } from '../shared/log'

/**
 * The real-world tests: real tasks carried out on the real desktop by the AI
 * brain you chose, and judged by the AI verifier on the final screen.
 *
 * There is no test page and no hardcoded check. Each test is an ordinary
 * mission — the same planner, prompt bands, streaming commands, change gate,
 * review pause and verifier a user's mission gets — and its pass/fail is the
 * verifier's verdict with its per-criterion evidence. You can add your own
 * tests (goals) in the app; they are kept on disk and run the same way.
 */

export interface RealTestDef {
  id: string
  title: string
  description: string
  goal: string
  maxSteps: number
  /** A test shipped with the app; custom tests have builtin unset. */
  builtin?: boolean
}

export interface RealTestInfo {
  id: string
  title: string
  description: string
  goal: string
  maxSteps: number
  builtin: boolean
}

/** What the app takes when you add your own real-world test. */
export interface RealTestInput {
  title?: string
  description?: string
  goal: string
  maxSteps?: number
}

export interface RealTestResult {
  id: string
  title: string
  goal: string
  pass: boolean
  /** What the verifier left the mission in: done, failed or unverified. */
  status: MissionStatus
  verdict?: Verdict
  /** The verifier's per-criterion evidence, or why no verdict exists. */
  evidence: string
  steps: number
  durationMs: number
  cost: number
  gateSkips: number
  latenciesMs: number[]
  error?: string
  stopped?: boolean
}

export type RealTestEvent =
  | { type: 'started'; runId: string; tests: string[] }
  | { type: 'test-start'; testId: string; index: number; total: number }
  | { type: 'test-progress'; testId: string; stepIndex: number; commands: string[] }
  | { type: 'test-done'; result: RealTestResult }
  | { type: 'finished'; run: RealTestRun }
  | { type: 'error'; message: string }

export interface RealTestRun {
  startedAt: number
  durationMs: number
  results: RealTestResult[]
  passed: number
  total: number
}

export interface RealTestStart {
  started: boolean
  tests: string[]
}

export interface RealTestOptions {
  choice: BrainChoice
  models: Models
  provider: Provider
  executor: Executor
  /** The tests available to choose from: the built-ins plus any custom ones. */
  tests: RealTestDef[]
  /** Run only these test ids; absent runs every test in `tests`. */
  ids?: string[]
  shouldStop?: () => boolean
  /** Answers the safety review pause for consequential commands. */
  confirm?: (question: string) => Promise<boolean>
  onShot?: (shot: Screenshot) => void
  onEvent?: (event: RealTestEvent) => void
}

/** The built-in real-world tests: safe, read-only tasks on the real desktop. */
export const BUILTIN_REAL_TESTS: RealTestDef[] = [
  {
    id: 'browser-example',
    title: 'Open a web page in the browser',
    description: 'Launches the web browser, navigates to example.com and leaves the page showing.',
    goal: 'Open the web browser, go to https://example.com, and leave the page showing.',
    maxSteps: 15,
    builtin: true
  },
  {
    id: 'file-manager-downloads',
    title: 'Show the Downloads folder',
    description: 'Opens the file manager and shows the Downloads folder without changing anything.',
    goal: 'Open the file manager and show the Downloads folder.',
    maxSteps: 15,
    builtin: true
  },
  {
    id: 'settings-display',
    title: 'Find the display settings',
    description: 'Opens the system Settings app and shows its display settings page without changing a setting.',
    goal: 'Open the system Settings app and show the display settings page. Do not change any setting.',
    maxSteps: 18,
    builtin: true
  },
  {
    id: 'notes-unsaved',
    title: 'Type a sentence in a text editor',
    description: 'Opens a text editor and types a sentence into a new document without saving it.',
    goal: 'Open a text editor and type this sentence into a new document: Reins can do this. Do not save the file.',
    maxSteps: 15,
    builtin: true
  },
  {
    id: 'browser-search',
    title: 'Search the web',
    description: 'Uses the browser to search for OSWorld 2.1 and leaves the results showing.',
    goal: 'Use the web browser to search for "OSWorld 2.1" and leave the search results showing.',
    maxSteps: 18,
    builtin: true
  }
]

export function realTestInfos(tests: RealTestDef[]): RealTestInfo[] {
  return tests.map((test) => ({
    id: test.id,
    title: test.title,
    description: test.description,
    goal: test.goal,
    maxSteps: test.maxSteps,
    builtin: test.builtin === true
  }))
}

function verdictEvidence(status: MissionStatus, verdict: Verdict | undefined): string {
  const checks = verdict?.checks ?? []
  if (checks.length > 0) {
    return checks
      .map((check) => `${check.passed ? 'PASS' : 'FAIL'} ${check.criterion}: ${check.evidence}`)
      .join('; ')
  }
  if (status === 'unverified') return 'No verifier ran — the mission is unverified, not passed.'
  return status === 'done' ? 'The verifier passed.' : 'The verifier failed.'
}

/**
 * Run the selected real-world tests one after another on the real desktop. The
 * AI worker does the task; the AI verifier judges the final screen and its
 * verdict decides pass or fail. Everything is logged and emitted as events.
 */
export async function runRealTests(opts: RealTestOptions): Promise<RealTestRun> {
  const wanted = opts.ids !== undefined && opts.ids.length > 0 ? new Set(opts.ids) : null
  const selected = opts.tests.filter((test) => wanted === null || wanted.has(test.id))
  if (selected.length === 0) throw new Error('No real-world test matches the selected ids.')

  const startedAt = Date.now()
  const results: RealTestResult[] = []
  const runId = `rt-${startedAt.toString(36)}`
  log('info', 'realtests', 'run started', {
    runId,
    tests: selected.map((test) => test.id),
    engine: opts.choice.engine,
    executor: opts.executor.id,
    provider: opts.provider.id,
    models: opts.models
  })
  opts.onEvent?.({ type: 'started', runId, tests: selected.map((test) => test.id) })

  for (let index = 0; index < selected.length; index += 1) {
    const def = selected[index]
    if (def === undefined) continue
    if (opts.shouldStop?.()) break

    opts.onEvent?.({ type: 'test-start', testId: def.id, index, total: selected.length })
    log('info', 'realtests', `test ${def.id} — start`, {
      title: def.title,
      goal: def.goal.slice(0, 240),
      index: index + 1,
      total: selected.length,
      maxSteps: def.maxSteps
    })

    let error: string | undefined
    let mission: Mission | null = null

    try {
      mission = await runMission({
        mission: createMission(def.goal, opts.models),
        executor: opts.executor,
        provider: opts.provider,
        models: opts.models,
        maxSteps: def.maxSteps,
        ...(opts.shouldStop ? { shouldStop: opts.shouldStop } : {}),
        confirm: opts.confirm ?? (async () => true),
        ...(opts.onShot ? { onShot: opts.onShot } : {}),
        onStep: (step) => {
          opts.onEvent?.({
            type: 'test-progress',
            testId: def.id,
            stepIndex: step.index,
            commands: step.commands
          })
        }
      })
    } catch (err) {
      error = err instanceof Error ? err.message : String(err)
      log('error', 'realtests', `test ${def.id} crashed`, { message: error })
    }

    const stopped = opts.shouldStop?.() === true
    const steps = mission?.steps ?? []
    const status: MissionStatus = error !== undefined ? 'failed' : (mission?.status ?? 'unverified')
    const rawEvidence =
      error !== undefined ? `The run failed: ${error}` : verdictEvidence(status, mission?.verdict)
    const pass = !stopped && error === undefined && status === 'done'
    const result: RealTestResult = {
      id: def.id,
      title: def.title,
      goal: def.goal,
      pass,
      status,
      ...(mission?.verdict ? { verdict: mission.verdict } : {}),
      evidence: stopped ? 'Stopped before the verifier finished.' : rawEvidence,
      steps: steps.length,
      durationMs: mission?.durationMs ?? 0,
      cost: mission?.cost ?? 0,
      gateSkips: steps.reduce((sum, step) => sum + (step.gateSkipped ?? 0), 0),
      latenciesMs: steps.map((step) => step.latencyMs).filter((ms) => ms > 0),
      ...(error !== undefined ? { error } : {}),
      ...(stopped ? { stopped: true } : {})
    }
    results.push(result)

    log(pass ? 'info' : 'warn', 'realtests', `test ${def.id} — ${pass ? 'PASS' : 'FAIL'}`, {
      status,
      evidence: result.evidence.slice(0, 400),
      steps: result.steps,
      durationMs: result.durationMs,
      cost: result.cost,
      ...(result.error !== undefined ? { error: result.error } : {})
    })
    opts.onEvent?.({ type: 'test-done', result })
    if (stopped) break
  }

  const run: RealTestRun = {
    startedAt,
    durationMs: Date.now() - startedAt,
    results,
    passed: results.filter((result) => result.pass).length,
    total: results.length
  }
  log(run.total > 0 && run.passed === run.total ? 'info' : 'warn', 'realtests', 'run finished', {
    runId,
    passed: run.passed,
    total: run.total,
    durationMs: run.durationMs
  })
  opts.onEvent?.({ type: 'finished', run })
  return run
}
