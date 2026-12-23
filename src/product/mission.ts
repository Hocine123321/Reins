import { createLedger, type Ledger } from '../shared/ledger'
import type { Models } from '../shared/routing'
import type { StepRecord, TokenUsage, Verdict } from '../shared/types'

/** What the main process sends the mission window while a mission runs. */
export type MissionEvent =
  | { type: 'step'; step: StepRecord }
  | { type: 'shot'; dataUrl: string }
  | { type: 'ledger'; ledger: Ledger }
  | { type: 'confirm'; question: string; seconds?: number }
  | { type: 'done'; mission: Mission }
  | { type: 'error'; message: string }

/** Where a mission stands: still running, or how the verifier left it. */
export type MissionStatus = 'running' | 'done' | 'failed' | 'unverified'

/** What the history list shows for a mission on disk. */
export interface MissionSummary {
  id: string
  goal: string
  createdAt: number
  status: MissionStatus
}

export interface Mission {
  id: string
  /** The user's words, verbatim — the goal is never restated by the model. */
  goal: string
  createdAt: number
  status: MissionStatus
  /** The ledger as it stood at the end of the mission. */
  ledger: Ledger
  /** Every step: the frame it saw, the commands it ran, the ledger it ended with. */
  steps: StepRecord[]
  /** The routing the mission ran on: the model each tier used. Named in the history and the report. */
  models: Models
  /** The providers that answered during this mission, when more than one did — a failover. */
  answeredBy?: string[]
  /** The verifier's last verdict, when it ran. */
  verdict?: Verdict
  /** The frame the verifier was shown when it wrote that verdict. Kept in memory, never saved. */
  verifierFrame?: string
  /** A short text description of what was on screen at the end — what a saved mission keeps instead of pixels. */
  screenSummary?: string
  /** The mission's cost in USD, from its usage at the models' published prices. */
  cost?: number
  usage: TokenUsage
  durationMs: number
}

let counter = 0

/** A mission id: when it started and a counter — unique within a session. */
export function newMissionId(now = Date.now()): string {
  counter += 1
  return `m-${now.toString(36)}-${counter.toString(36)}`
}

export function createMission(goal: string, models: Models, now = Date.now()): Mission {
  return {
    id: newMissionId(now),
    goal,
    createdAt: now,
    status: 'running',
    ledger: createLedger(goal),
    steps: [],
    models,
    usage: { input: 0, output: 0, cached: 0 },
    durationMs: 0
  }
}

/**
 * Where a finished run leaves the mission.
 *
 * The verifier decides: a PASS is done, a FAIL is failed. A verdict that
 * never ran proves nothing, and is recorded as unverified rather than passed.
 */
export function missionStatus(verdict: Verdict | undefined): MissionStatus {
  if (!verdict) return 'unverified'
  return verdict.pass ? 'done' : 'failed'
}
