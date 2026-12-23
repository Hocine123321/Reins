import { DSL_GRAMMAR } from './dsl'
import { fnv1a, stableStringify } from './hash'
import { renderLedger, type Ledger } from './ledger'
import type { Element } from './types'

/**
 * The four prompt bands.
 *
 *   band 1  immutable system text — the cache root
 *   band 2  the ledger            — changes only when reality changes
 *   band 3  the trajectory        — append-only, windowed by offset
 *   band 4  the volatile tail     — the newest frame, the clock, the hint
 *
 * Nothing above band 4 may vary between consecutive calls. A timestamp in the
 * system prompt costs about a second per step, because it invalidates the
 * provider's prefix cache, and it does so silently. `prefixHash` exists to make
 * that failure visible.
 */

export const BAND1_SYSTEM = `You operate a desktop by emitting commands, one per line.

${DSL_GRAMMAR}

Rules:
- Emit one command per line. Never wrap commands in prose, JSON or code fences.
- Coordinates are pixels in the screenshot you were given, origin top left.
- Prefer "find" then "press #N" over clicking a guessed pixel. A named control
  survives a layout change; a coordinate does not.
- Emit "release" before any "type": a held modifier would corrupt the text.
- If the screen has not changed since your last action, your last action did
  not work. Say so and try a different approach; do not repeat it verbatim.
- You cannot verify your own work by asserting it. State what you expect the
  screen to show after each action, and check the next frame against it.
- When the goal is met, emit "done" with a one-line summary. When it cannot be
  met, emit "abort" with the reason.`

export interface TrajectoryStep {
  index: number
  commands: string[]
  results: string[]
}

export interface BandInput {
  ledger: Ledger
  trajectory: TrajectoryStep[]
  elements: Element[]
  hint: string
  now: number
  /** How many trailing steps to include in band 3. */
  window?: number
  /**
   * Data URL of the newest frame, in band 4.
   *
   * A real desktop has no element tree; the frame is the only view of its
   * screen, so it is passed with the prompt. On the fixture the element list
   * already describes the screen and no frame is sent.
   */
  frame?: string
}

export interface PromptBands {
  band1: string
  band2: string
  band3: string
  band4: string
  /**
   * Hash over bands 1–3 for this step.
   *
   * Two consecutive steps with the same hash mean the provider could serve a
   * cached prefix. When the hash moves, the question is whether the *state*
   * moved with it: a ledger that changes legitimately invalidates the cache, but
   * a hash that moves while bands 2 and 3 are byte-identical means something
   * volatile leaked into the cached region, and every later step pays for it.
   */
  prefixHash: string
  /** Data URL of the newest frame; only ever in band 4, never in the prefix. */
  frame?: string
}

/** What a provider receives: the two text parts, and the frame when there is one. */
export interface RenderedPrompt {
  system: string
  user: string
  /** Data URL of the newest frame, when the executor gave one. */
  image?: string
}

export function buildBands(input: BandInput, previous?: PromptBands): PromptBands {
  const window = input.window ?? 8
  const tail = input.trajectory.slice(Math.max(0, input.trajectory.length - window))

  const band2 = renderLedger(input.ledger)

  // Band 3 is append-only and windowed by offset. It is never re-compacted,
  // re-worded or summary-rewritten: that would invalidate the prefix.
  const band3 = tail
    .map((s) => {
      const cmds = s.commands.map((c) => `  > ${c}`).join('\n')
      const res = s.results.map((r) => `  = ${r}`).join('\n')
      return `step ${s.index}\n${cmds}\n${res}`
    })
    .join('\n')

  const band4 = [
    `NOW: ${new Date(input.now).toISOString()}`,
    input.frame ? 'FRAME: the attached image is the current screen. Read the coordinates from it.' : '',
    input.elements.length === 0
      ? 'TARGETS: none — no element tree on this desktop. Read the frame and click the coordinates you see.'
      : `TARGETS: ${input.elements
          .map((e) => `#${e.id} ${e.role} "${e.name}" @${e.rect.x},${e.rect.y} ${e.rect.w}x${e.rect.h}`)
          .join(' | ')}`,
    input.hint.trim() === '' ? 'NEXT: choose one action.' : `NEXT: ${input.hint.trim()}`
  ]
    .filter((line) => line !== '')
    .join('\n')

  const prefixHash = fnv1a(stableStringify({ band1: BAND1_SYSTEM, band2, band3 }))

  return {
    band1: BAND1_SYSTEM,
    band2,
    band3,
    band4,
    prefixHash,
    ...(input.frame ? { frame: input.frame } : {})
  }
}

/**
 * Did the cached prefix survive, or did it change for a legitimate reason?
 *
 * A ledger update is a real state change and is allowed to break the cache. A
 * change with identical bands 2 and 3 is not legitimate, and is the failure this
 * measures.
 */
export function prefixSurvived(previous: PromptBands | undefined, current: PromptBands): boolean {
  if (!previous) return true
  if (previous.band2 !== current.band2) return true
  if (previous.band3 !== current.band3) return true
  return previous.prefixHash === current.prefixHash
}

/** What a provider actually receives. */
export function renderPrompt(bands: PromptBands): RenderedPrompt {
  return {
    system: `${bands.band1}\n\n=== TASK STATE ===\n${bands.band2}`,
    user: `=== HISTORY ===\n${bands.band3 || '(nothing yet)'}\n\n=== NOW ===\n${bands.band4}`,
    ...(bands.frame ? { image: bands.frame } : {})
  }
}

/**
 * The naive baseline's prompt: one string, rebuilt every step, no bands, no
 * ledger, no history discipline. It is what a competent person gets from the
 * raw provider API, and it is the number the harness has to beat.
 */
export function renderNaivePrompt(input: {
  goal: string
  history: string[]
  elements: Element[]
  /** Data URL of the newest frame; sent when the desktop has no element tree. */
  frame?: string
}): RenderedPrompt {
  return {
    system: `You control a computer screen. Reply with exactly one command, and nothing else.\n\n${DSL_GRAMMAR}`,
    user: [
      `Goal: ${input.goal}`,
      '',
      input.elements.length === 0
        ? 'Controls on screen: none — no element tree on this desktop. Read the attached frame and reply with the coordinates you see.'
        : 'Controls on screen:',
      ...input.elements.map((e) => `#${e.id} ${e.role} "${e.name}" at ${e.rect.x},${e.rect.y}`),
      '',
      'What has happened so far:',
      ...(input.history.length > 0 ? input.history : ['(nothing yet)']),
      '',
      'Reply with one command.'
    ].join('\n'),
    ...(input.frame ? { image: input.frame } : {})
  }
}
