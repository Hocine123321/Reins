import { runTask } from '../agent/runtime'
import { createLedger, type Ledger } from '../shared/ledger'
import type { Models } from '../shared/routing'
import type { Annotation, Executor, Planner, Screenshot, StepRecord } from '../shared/types'
import type { Provider } from '../providers'
import type { Task } from '../tasks/tasks'
import { log } from '../shared/log'
import { missionStatus, type Mission } from './mission'

export interface MissionOptions {
  mission: Mission
  executor: Executor
  provider: Provider
  models: Models
  planner?: Planner
  maxSteps?: number
  /** True when the user has stopped the mission — checked between steps and commands. */
  shouldStop?: () => boolean
  /** True while the mission is paused — the loop waits between steps. */
  shouldPause?: () => boolean
  /** Asks the user before an irreversible command runs; absent means nothing is held back. */
  confirm?: (question: string) => Promise<boolean>
  /** True when the mission only annotates the screen: it never clicks or types. */
  guide?: boolean
  /** Called for every annotation command in guide mode, so the overlay can draw it. */
  onAnnotate?: (cmd: Annotation) => void
  onStep?: (step: StepRecord) => void
  onLedger?: (ledger: Ledger) => void
  onShot?: (shot: Screenshot) => void
}

/**
 * Run one mission from the user's goal.
 *
 * It is the same loop the lab measures — planner, bands, ledger, streaming,
 * verifier — fed a goal instead of one of the twenty fixture tasks. The one
 * difference is the score: there is no fixture state to check, so the
 * verifier's verdict is the outcome, and a verdict that never ran is not a
 * pass.
 */
export async function runMission(opts: MissionOptions): Promise<Mission> {
  const { mission } = opts

  const task: Task = {
    id: mission.id,
    title: mission.goal.slice(0, 80) || 'mission',
    category: 'long-horizon',
    goal: mission.goal,
    constraints: [],
    script: [],
    check: () => ({ pass: false, evidence: 'a mission is scored by the verifier, not by a predicate' })
  }

  let ledger: Ledger = createLedger(mission.goal)
  log('info', 'mission', 'started', {
    id: mission.id,
    goal: mission.goal.slice(0, 240),
    guide: opts.guide === true,
    models: opts.models
  })

  const result = await runTask({
    task,
    executor: opts.executor,
    provider: opts.provider,
    models: opts.models,
    mode: 'harness',
    ...(opts.maxSteps ? { maxSteps: opts.maxSteps } : {}),
    ...(opts.planner ? { planner: opts.planner } : {}),
    ...(opts.shouldStop ? { shouldStop: opts.shouldStop } : {}),
    ...(opts.shouldPause ? { shouldPause: opts.shouldPause } : {}),
    ...(opts.confirm ? { confirm: opts.confirm } : {}),
    ...(opts.guide ? { guide: true } : {}),
    ...(opts.onAnnotate ? { onAnnotate: opts.onAnnotate } : {}),
    judge: (verdict) =>
      verdict
        ? {
            pass: verdict.pass,
            evidence:
              verdict.checks
                .map((c) => `${c.passed ? 'pass' : 'FAIL'} ${c.criterion}: ${c.evidence}`)
                .join('; ') || (verdict.pass ? 'the verifier passed' : 'the verifier failed')
          }
        : { pass: false, evidence: 'unverified: no verifier ran, so nothing was proven' },
    onLedger: (l) => {
      ledger = l
      opts.onLedger?.(l)
    },
    ...(opts.onStep ? { onStep: opts.onStep } : {}),
    ...(opts.onShot ? { onShot: opts.onShot } : {})
  }).catch((err: unknown) => {
    log('error', 'mission', 'failed', {
      id: mission.id,
      message: err instanceof Error ? err.message : String(err)
    })
    throw err
  })

  const status = missionStatus(result.verdict)
  log(status === 'done' ? 'info' : 'warn', 'mission', 'finished', {
    id: mission.id,
    status,
    steps: result.steps.length,
    durationMs: result.durationMs,
    cost: result.cost,
    verdictPass: result.verdict ? result.verdict.pass : null
  })

  // What a saved mission keeps instead of frames: a few lines describing the
  // final screen, or the verdict's own words when the surface has no text.
  const described = await opts.executor.describe().catch(() => '')
  const screenSummary = summarizeScreen(described, result.verdict)

  return {
    ...mission,
    status,
    ledger,
    steps: result.steps,
    // The routing the mission actually ran with, and the providers that
    // answered when a call failed over — both are part of the record.
    models: opts.models,
    ...(result.answeredBy ? { answeredBy: result.answeredBy } : {}),
    ...(result.verdict ? { verdict: result.verdict } : {}),
    ...(result.verifierFrame ? { verifierFrame: result.verifierFrame } : {}),
    ...(screenSummary !== undefined ? { screenSummary } : {}),
    cost: result.cost,
    usage: result.usage,
    durationMs: result.durationMs
  }
}

const SUMMARY_CHARS = 400

function summarizeScreen(description: string, verdict: Mission['verdict']): string | undefined {
  const text = description.trim()
  if (text !== '') return text.split('\n').slice(0, 12).join('\n').slice(0, SUMMARY_CHARS)
  if (verdict) {
    const checks = verdict.checks
      .map((c) => `${c.passed ? 'pass' : 'FAIL'} ${c.criterion}: ${c.evidence}`)
      .join('; ')
    if (checks !== '') return checks.slice(0, SUMMARY_CHARS)
  }
  return undefined
}
