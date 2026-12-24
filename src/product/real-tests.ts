import { runMission } from './run-mission'
import { createMission, type Mission } from './mission'
import type { BrainChoice } from './brain'
import type { Models } from '../shared/routing'
import type { Annotation, Executor, Screenshot, Verdict } from '../shared/types'
import type { Provider } from '../providers'
import { log } from '../shared/log'

/**
 * The real-world tests: the one end-to-end test of Reins on the machine you are
 * sitting in front of.
 *
 * Each test opens the Reins test pad window on the real desktop, runs a short
 * goal through the real mission loop — the same executor, planner, ledger,
 * verifier and review rules a user's mission gets — and then reads the pad's
 * own state to decide pass or fail. The model's "done" is never the verdict.
 */

export interface PadState {
  notes: string
  search: string
  searchSubmitted: string | null
  enterCount: number
  clicks: number
  transcript: boolean
  priority: 'Low' | 'Medium' | 'High'
  timerStarted: boolean
  timerFinished: boolean
  finishVisible: boolean
  name: string
  submitted: { name: string } | null
}

export interface PadReader {
  /** Show the test pad, bring it to the front and keep it there for the run. */
  focus(): Promise<void>
  /** Put the pad back into its starting state. */
  reset(): Promise<void>
  /** Read the pad's state from the page itself. */
  state(): Promise<PadState>
  /** Stop keeping the pad above other windows after the run. */
  release?(): void
}

export interface RealTestDef {
  id: string
  title: string
  description: string
  goal: string
  maxSteps: number
  guide?: boolean
  verify: (state: PadState, annotations: Annotation[]) => { pass: boolean; evidence: string }
}

export interface RealTestInfo {
  id: string
  title: string
  description: string
  goal: string
  maxSteps: number
  guide: boolean
}

export interface RealTestResult {
  id: string
  title: string
  goal: string
  pass: boolean
  /** Why the deterministic check passed or failed, in its own words. */
  evidence: string
  verdict?: Verdict
  verifierPass?: boolean
  steps: number
  durationMs: number
  cost: number
  gateSkips: number
  latenciesMs: number[]
  annotations: number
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
  pad: PadReader
  /** Run only these test ids; absent runs all of them. */
  ids?: string[]
  shouldStop?: () => boolean
  /** Answers the safety review pause for consequential commands. */
  confirm?: (question: string) => Promise<boolean>
  /** Called for every guide annotation with the frame size it was drawn for. */
  onAnnotate?: (cmd: Annotation, width: number, height: number) => void
  onOverlayClear?: () => void
  onShot?: (shot: Screenshot) => void
  onEvent?: (event: RealTestEvent) => void
}

const sleep = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms))

const EXPECTED_NOTE = 'reins-e2e-4821'
const EXPECTED_QUERY = 'quarterly report'
const EXPECTED_NAME = 'Reins Test'

export const REAL_TESTS: RealTestDef[] = [
  {
    id: 'click-button',
    title: 'Click a button',
    description: 'Finds the "Run check" button on the test pad and clicks it once; the page’s click counter must read 1.',
    goal: 'On the Reins test pad window, click the button labelled "Run check" once.',
    maxSteps: 4,
    verify: (state) => ({
      pass: state.clicks === 1,
      evidence: `clicks = ${state.clicks} (expected 1)`
    })
  },
  {
    id: 'type-text',
    title: 'Type into a field',
    description: 'Clicks the Notes field and types an exact string; the field must match character for character.',
    goal: `Click the Notes field on the Reins test pad and type exactly: ${EXPECTED_NOTE}`,
    maxSteps: 5,
    verify: (state) => ({
      pass: state.notes === EXPECTED_NOTE,
      evidence: `notes = ${JSON.stringify(state.notes)} (expected ${JSON.stringify(EXPECTED_NOTE)})`
    })
  },
  {
    id: 'search-enter',
    title: 'Type and press Enter',
    description: 'Types a query in the Search field and submits it with the Enter key; the page records what was submitted.',
    goal: `On the Reins test pad, click the Search field, type ${EXPECTED_QUERY}, and press Enter.`,
    maxSteps: 5,
    verify: (state) => {
      const pass = state.searchSubmitted === EXPECTED_QUERY && state.enterCount === 1
      return {
        pass,
        evidence: `submitted = ${JSON.stringify(state.searchSubmitted)} (expected ${JSON.stringify(EXPECTED_QUERY)}), enterCount = ${state.enterCount} (expected 1)`
      }
    }
  },
  {
    id: 'toggle-switch',
    title: 'Turn on a switch',
    description: 'Clicks the "Enable transcript" checkbox; the page state must show it checked.',
    goal: 'On the Reins test pad, turn the "Enable transcript" switch on.',
    maxSteps: 4,
    verify: (state) => ({
      pass: state.transcript === true,
      evidence: `transcript = ${String(state.transcript)} (expected true)`
    })
  },
  {
    id: 'pick-option',
    title: 'Pick an option',
    description: 'Chooses High from the Priority three-way control.',
    goal: 'On the Reins test pad, set Priority to High.',
    maxSteps: 4,
    verify: (state) => ({
      pass: state.priority === 'High',
      evidence: `priority = ${state.priority} (expected High)`
    })
  },
  {
    id: 'delayed-button',
    title: 'Wait for a delayed control',
    description:
      'Starts a timer, waits for the Finish button to appear and clicks it — exercising the change gate and screen-change detection.',
    goal: 'On the Reins test pad, click "Start timer". Wait for the "Finish" button to appear, then click it.',
    maxSteps: 7,
    verify: (state) => ({
      pass: state.timerStarted && state.timerFinished,
      evidence: `timerStarted = ${String(state.timerStarted)}, timerFinished = ${String(state.timerFinished)}`
    })
  },
  {
    id: 'submit-form',
    title: 'Fill a form and submit',
    description:
      'Types a name into the Name field and clicks Submit — the safety review may pause briefly, and the page records the submitted name.',
    goal: `On the Reins test pad, type "${EXPECTED_NAME}" in the Name field, then click Submit.`,
    maxSteps: 6,
    verify: (state) => ({
      pass: state.submitted !== null && state.submitted.name === EXPECTED_NAME,
      evidence: `submitted = ${JSON.stringify(state.submitted)} (expected {"name":${JSON.stringify(EXPECTED_NAME)}})`
    })
  },
  {
    id: 'guide-annotate',
    title: 'Guide mode points without clicking',
    description:
      'Runs in Guide mode: the model must point at the Run check button and circle the Notes field on the overlay, and must not click or type on the pad.',
    goal: 'Guide mode: point at the "Run check" button on the Reins test pad and circle the Notes field. Do not click or type.',
    maxSteps: 4,
    guide: true,
    verify: (state, annotations) => {
      const verbs = new Set(annotations.map((cmd) => cmd.verb))
      const pointed = verbs.has('point')
      const circled = verbs.has('circle')
      return {
        pass: pointed && circled && state.clicks === 0 && state.notes === '',
        evidence: `annotations = [${[...verbs].join(', ')}] (expected point and circle), clicks = ${state.clicks}, notes = ${JSON.stringify(state.notes)}`
      }
    }
  }
]

export function realTestInfos(): RealTestInfo[] {
  return REAL_TESTS.map((test) => ({
    id: test.id,
    title: test.title,
    description: test.description,
    goal: test.goal,
    maxSteps: test.maxSteps,
    guide: test.guide === true
  }))
}

/**
 * Run the selected real-world tests, one after another, on the real desktop.
 * Every test is logged and emitted as an event so the window and the log file
 * both show exactly what happened.
 */
export async function runRealTests(opts: RealTestOptions): Promise<RealTestRun> {
  const wanted = opts.ids !== undefined && opts.ids.length > 0 ? new Set(opts.ids) : null
  const selected = REAL_TESTS.filter((test) => wanted === null || wanted.has(test.id))
  if (selected.length === 0) throw new Error('No real-world test matches the selected ids.')

  const startedAt = Date.now()
  const results: RealTestResult[] = []
  const runId = `rt-${startedAt.toString(36)}`
  log('info', 'realtests', 'run started', {
    runId,
    tests: selected.map((test) => test.id),
    engine: opts.choice.engine,
    executor: opts.executor.id,
    provider: opts.provider.id
  })
  opts.onEvent?.({ type: 'started', runId, tests: selected.map((test) => test.id) })

  for (let index = 0; index < selected.length; index += 1) {
    const def = selected[index]
    if (def === undefined) continue
    if (opts.shouldStop?.()) break

    opts.onEvent?.({ type: 'test-start', testId: def.id, index, total: selected.length })
    log('info', 'realtests', `test ${def.id} — start`, {
      title: def.title,
      index: index + 1,
      total: selected.length,
      guide: def.guide === true
    })

    const annotations: Annotation[] = []
    let dims = { width: 0, height: 0 }
    let mission: Mission | null = null
    let error: string | undefined

    try {
      await opts.pad.focus()
      await opts.pad.reset()
      // A short settle so the pad is painted and focused before the first frame.
      await sleep(250)

      const missionRecord = createMission(def.goal, opts.models)
      mission = await runMission({
        mission: missionRecord,
        executor: opts.executor,
        provider: opts.provider,
        models: opts.models,
        maxSteps: def.maxSteps,
        ...(def.guide ? { guide: true } : {}),
        ...(opts.shouldStop ? { shouldStop: opts.shouldStop } : {}),
        confirm: opts.confirm ?? (async () => true),
        onAnnotate: (cmd) => {
          annotations.push(cmd)
          opts.onAnnotate?.(cmd, dims.width, dims.height)
        },
        onShot: (shot) => {
          dims = { width: shot.width, height: shot.height }
          opts.onShot?.(shot)
        },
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

    let check: { pass: boolean; evidence: string }
    if (error !== undefined) {
      check = { pass: false, evidence: `The run failed: ${error}` }
    } else {
      try {
        const state = await opts.pad.state()
        check = def.verify(state, annotations)
      } catch (err) {
        const why = err instanceof Error ? err.message : String(err)
        check = { pass: false, evidence: `Could not read the test pad: ${why}` }
      }
    }

    const stopped = opts.shouldStop?.() === true
    const pass = !stopped && check.pass
    const steps = mission?.steps ?? []
    const result: RealTestResult = {
      id: def.id,
      title: def.title,
      goal: def.goal,
      pass,
      evidence: stopped ? 'Stopped before this test finished.' : check.evidence,
      ...(mission?.verdict ? { verdict: mission.verdict, verifierPass: mission.verdict.pass } : {}),
      steps: steps.length,
      durationMs: mission?.durationMs ?? 0,
      cost: mission?.cost ?? 0,
      gateSkips: steps.reduce((sum, step) => sum + (step.gateSkipped ?? 0), 0),
      latenciesMs: steps.map((step) => step.latencyMs).filter((ms) => ms > 0),
      annotations: annotations.length,
      ...(error !== undefined ? { error } : {}),
      ...(stopped ? { stopped: true } : {})
    }
    results.push(result)

    log(pass ? 'info' : 'warn', 'realtests', `test ${def.id} — ${pass ? 'PASS' : 'FAIL'}`, {
      evidence: result.evidence,
      verifierPass: result.verifierPass ?? null,
      steps: result.steps,
      durationMs: result.durationMs,
      cost: result.cost,
      annotations: result.annotations,
      ...(result.error !== undefined ? { error: result.error } : {})
    })
    if (def.guide) opts.onOverlayClear?.()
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
