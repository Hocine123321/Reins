/**
 * Types shared by the main process, the renderer and the headless scorer.
 *
 * Nothing here may import from `electron`, from the DOM, or from Node's
 * standard library: the same file is compiled into the Electron renderer and
 * into a plain Node script that scores the suite in CI.
 */

import type { Ledger } from './ledger'

export type AppId = 'sheet' | 'mail' | 'files' | 'form' | 'settings' | 'desktop'

export interface Rect {
  x: number
  y: number
  w: number
  h: number
}

export type ElementRole =
  | 'button'
  | 'field'
  | 'cell'
  | 'row'
  | 'toggle'
  | 'tab'
  | 'label'
  | 'dock'

export interface Element {
  id: string
  app: AppId
  role: ElementRole
  /** Human-readable name. The model may target an element by this name. */
  name: string
  rect: Rect
}

export type MouseButton = 'left' | 'right' | 'middle'

export type Command =
  | { verb: 'move'; x: number; y: number; speed?: number }
  | { verb: 'click'; x: number; y: number; button?: MouseButton; times?: number }
  | { verb: 'double'; x: number; y: number }
  | { verb: 'drag'; x1: number; y1: number; x2: number; y2: number }
  | { verb: 'scroll'; x: number; y: number; dx: number; dy: number }
  | { verb: 'type'; text: string; target?: string }
  | { verb: 'key'; keys: string }
  | { verb: 'release' }
  | { verb: 'wait'; ms: number }
  | { verb: 'find'; description: string }
  | { verb: 'press'; target: string }
  | { verb: 'focus'; target: string }
  | { verb: 'done'; summary: string }
  | { verb: 'abort'; reason: string }
  | { verb: 'point'; x: number; y: number }
  | { verb: 'circle'; x: number; y: number; r: number }
  | { verb: 'arrow'; x1: number; y1: number; x2: number; y2: number }
  | { verb: 'label'; x: number; y: number; text: string }
  | { verb: 'text'; text: string }
  | { verb: 'clear' }

/** An annotation the model draws on the overlay instead of acting on the machine. */
export type Annotation = Extract<
  Command,
  { verb: 'point' | 'circle' | 'arrow' | 'label' | 'text' | 'clear' }
>

/** What the overlay window draws: the annotations so far, over a frame of this size. */
export interface OverlayState {
  annotations: Annotation[]
  width: number
  height: number
}

export interface Screenshot {
  /** `data:image/png;base64,…` — the same shape a DOM canvas produces. */
  dataUrl: string
  width: number
  height: number
  /** Monotonic per executor. Every action is fenced by the frame it came from. */
  frameId: number
  at: number
}

export interface ActResult {
  ok: boolean
  note: string
  frameId: number
}

/**
 * The contract the agent runtime is written against.
 *
 * Two implementations exist: one drives the in-app fixture desktop, the other
 * drives a real X11 desktop. The runtime cannot tell them apart, which is what
 * keeps the harness portable to a real machine.
 */
export interface Executor {
  readonly id: string
  readonly label: string
  /** Capability report shown in the UI before a run starts. */
  capability(): Promise<ExecutorCapability>
  reset(taskId: string): Promise<void>
  screenshot(): Promise<Screenshot>
  elements(): Promise<Element[]>
  act(cmd: Command): Promise<ActResult>
  /** Opaque fixture state, consumed by task check predicates. */
  snapshot(): Promise<unknown>
  /**
   * A textual rendering of what is on screen, values included — the analogue of
   * an accessibility tree. Empty when the surface cannot produce one, in which
   * case the verifier has to work from the screenshot alone.
   */
  describe(): Promise<string>
  /** Misclick counters, used for the report. */
  stats(): Promise<{ noChangeClicks: number; interrupts: number }>
  /**
   * Milliseconds since this machine last received mouse or keyboard input,
   * when the surface can say — null or absent when it cannot. The runtime
   * uses it to let the user's own input outrank the agent's.
   */
  idleMs?(): Promise<number | null>
  /** Advance virtual time so fixture-side effects (a moving button) can fire. */
  tick?(step: number): Promise<void>
  /** Release the desktop helper process, when the executor keeps one alive. */
  stop?(): void
}

export interface CapabilityCheck {
  /** What is being checked: "Capture tool", "xdotool", "DISPLAY". */
  label: string
  ok: boolean
  /** What was found, or what to install. Never a bare verdict. */
  detail: string
}

export interface ExecutorCapability {
  kind: 'fixture' | 'x11' | 'wayland' | 'windows' | 'macos' | 'unavailable'
  capture: string
  input: string
  /** Every prerequisite, so the UI can show what was found and what was not. */
  checks: CapabilityCheck[]
  /** One plain-language sentence per missing prerequisite. Empty means a run can start. */
  problems: string[]
}

export interface TokenUsage {
  input: number
  output: number
  cached: number
}

export interface StepRecord {
  index: number
  frameId: number
  commands: string[]
  results: ActResult[]
  /** Wall-clock milliseconds from "frame ready" to "first action executed". */
  latencyMs: number
  usage: TokenUsage
  /** True when the prompt prefix was byte-identical to the previous step. */
  prefixStable: boolean
  prefixHash: string
  /** The frame the step acted on, as a data URL — what the replay shows. */
  frame?: string
  /** The ledger as it stood when this step ended. Absent on the baseline, which has none. */
  ledger?: Ledger
  /** True when this step was a repair round after verification failed. */
  retried?: boolean
  /** Ticks the change gate waited on an unchanged screen before this step's call. */
  gateSkipped?: number
}

export interface RunResult {
  taskId: string
  mode: RunMode
  passed: boolean
  evidence: string
  steps: StepRecord[]
  usage: TokenUsage
  /** Total milliseconds the run occupied. */
  durationMs: number
  /** True when the verifier rejected the agent's claim of completion. */
  verifierRejected: boolean
  verifierEvidence: string[]
  /** Clicks that produced no visible change in the fixture. */
  noChangeClicks: number
  /** Times the user had to take over (fixture: a moving target defeated a click). */
  interrupts: number
  /** What the agent said when it declared completion. Never used for scoring. */
  claimedSummary?: string
  /** What the planner produced, and how it compares with the task's own list. */
  plan?: PlanReport
  /** The verifier's last verdict, when it ran — a mission ends on this. */
  verdict?: Verdict
  /** The frame the verifier was shown when it wrote that verdict, as a data URL. */
  verifierFrame?: string
  /** The run's cost in USD, from its usage at the models' published prices. */
  cost: number
  /** True when the run stopped because its budget was spent — it says so in evidence. */
  budgetExceeded?: boolean
  /** The providers that answered during this run, when there was more than one. */
  answeredBy?: string[]
}

export type RunMode = 'naive' | 'harness'

/** Which desktop the app drives: the in-app fixture, or a real one. */
export type DesktopId = 'fixture' | 'x11' | 'wayland' | 'windows' | 'macos'

/** One value the agent changed, with what it was before. */
export interface UndoChange {
  /** A cell, a form field, a settings toggle, or a file's folder. */
  kind: 'cell' | 'field' | 'toggle' | 'file'
  /** The identifier the revert targets: cell ref, field index, toggle id, file id. */
  target: string
  /** Named the way it appears on screen: "cell B2", "field Amount". */
  what: string
  before: string
  after: string
}

/** One action in the undo journal: the command, and the prior values it changed. */
export interface UndoEntry {
  /** The command that made the change. */
  action: string
  changes: UndoChange[]
}

/** One thing that must become true, as the planner writes it. */
export interface PlannedItem {
  id: string
  label: string
}

/** What the planner produced, and how it compares with the task's own list. */
export interface PlanReport {
  /** Where the items that seeded the ledger came from. */
  source: 'planner' | 'task'
  /** What the planner returned; empty when it was not called or produced nothing. */
  produced: PlannedItem[]
  /** Task item ids the planner did not produce. */
  missed: string[]
  /** Planner item ids the task does not declare. */
  extra: string[]
  /** Why the planner was skipped, or why it produced nothing. */
  note?: string
}

/** A subscription the user already pays for, used to answer the planning call. */
export type SubscriptionId = 'claude' | 'codex' | 'opencode'

export interface SubscriptionInfo {
  id: SubscriptionId
  label: string
  /** True when the CLI is on the PATH. */
  installed: boolean
  /** The command that would be run, shown so it is never a mystery. */
  command: string
}

/** Who answers the planning call: the worker model on the key, or a subscription. */
export type PlannerChoice = 'worker' | SubscriptionId

/** Answers the one planning call from the goal. Throws when the call fails. */
export interface Planner {
  /** Named in the Run tab: the subscription that answers the planning call. */
  readonly label: string
  plan(goal: string): Promise<string>
}

/** One criterion the verifier judged, with the evidence that decided it. */
export interface VerdictCheck {
  criterion: string
  passed: boolean
  evidence: string
}

/** What the verifier said about the final state of a run. */
export interface Verdict {
  pass: boolean
  checks: VerdictCheck[]
  /** The concrete shortfall, fed back into a repair round. */
  missing: string[]
}

export interface ProviderInfo {
  id: 'mock' | 'openrouter'
  label: string
  workers: string[]
  verifiers: string[]
  deciders: string[]
}
