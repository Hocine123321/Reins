import { LineStream, isAnnotation } from '../shared/dsl'
import { buildBands, prefixSurvived, renderPrompt, type PromptBands, type TrajectoryStep } from '../shared/bands'
import { applyMutation, createLedger, ledgerComplete, type Ledger } from '../shared/ledger'
import type {
  ActResult,
  Annotation,
  Command,
  Executor,
  PlanReport,
  PlannedItem,
  Planner,
  RunMode,
  RunResult,
  Screenshot,
  StepRecord,
  TokenUsage,
  Verdict
} from '../shared/types'
import { diffPlan, parsePlan, PLAN_SYSTEM } from '../shared/plan'
import { costFor } from '../shared/cost'
import { log } from '../shared/log'
import type { Models } from '../shared/routing'
import { confirmReason } from '../product/safety'
import type { Provider } from '../providers'
import type { Task } from '../tasks/tasks'
import { verify } from './verifier'
import { scoreTask } from './score'

export interface RunOptions {
  task: Task
  executor: Executor
  provider: Provider
  models: Models
  mode: RunMode
  maxSteps?: number
  onStep?: (record: StepRecord) => void
  onLedger?: (ledger: Ledger) => void
  /** Called for every screenshot taken, so the Lab can show the live frame. */
  onShot?: (shot: Screenshot) => void
  /**
   * Answers the planning call instead of the worker model — a subscription
   * CLI the user already pays for. The worker still runs on the provider.
   */
  planner?: Planner
  /**
   * Decides the score instead of the task's own predicate.
   *
   * A mission has no fixture state to check: the verifier's verdict is the
   * outcome, and a verdict that never ran is not a pass. Absent for a fixture
   * task, whose score comes from `task.check`.
   */
  judge?: (verdict: Verdict | null) => { pass: boolean; evidence: string }
  /**
   * A budget in USD for this run. When it is spent the loop stops — the
   * verification is skipped too, so a stopped run does not quietly spend more
   * — and the run records why.
   */
  budget?: number
  /** True when the user has stopped the run — checked between steps. */
  shouldStop?: () => boolean
  /** True while the run is paused — the loop waits between steps, not spending tokens. */
  shouldPause?: () => boolean
  /**
   * Asks the user before an irreversible command runs. Absent means nothing is
   * confirmed; a declined command is recorded as `not confirmed` and skipped.
   */
  confirm?: (question: string) => Promise<boolean>
  /** True when the mission only annotates the screen: it never clicks or types. */
  guide?: boolean
  /** Called for every annotation command in guide mode, so the overlay can draw it. */
  onAnnotate?: (cmd: Annotation) => void
  /**
   * The change gate: before each model call the frame is captured cheaply and
   * compared with the last one; while it is unchanged the gate waits, bounded,
   * for the screen to change. Skips are counted on the step record.
   */
  changeGate?: { waitMs?: number; pollMs?: number }
  /**
   * Milliseconds of quiet after the user's own input before the agent acts
   * again. The user's input outranks the agent's. Absent means 400 ms; 0 turns
   * it off.
   */
  quietMs?: number
}

const GUIDE_HINT =
  'GUIDE MODE: do not click or type. Emit annotation commands only — point X Y, circle X Y R, ' +
  'arrow X1 Y1 X2 Y2, label X Y "text", text "words", clear — to show the user what to do. ' +
  'End with done "summary".'

const sleep = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, Math.max(0, ms)))

const emptyUsage = (): TokenUsage => ({ input: 0, output: 0, cached: 0 })

const addUsage = (a: TokenUsage, b: TokenUsage): TokenUsage => ({
  input: a.input + b.input,
  output: a.output + b.output,
  cached: a.cached + b.cached
})

/**
 * The harness loop.
 *
 * Four things happen here that the naive loop does not do:
 *
 *   1. the prompt is split into bands, so the provider can cache the prefix;
 *   2. the ledger is rebuilt from reality and injected every step, so a
 *      constraint cannot be quietly dropped halfway through;
 *   3. actions execute as their line completes, so the first click lands while
 *      the model is still writing the second;
 *   4. the run is verified before it is allowed to claim completion, and a
 *      failed verification triggers repair rounds rather than acceptance.
 */
export async function runTask(opts: RunOptions): Promise<RunResult> {
  const { task, executor, provider, models, mode } = opts
  const maxSteps = opts.maxSteps ?? 40
  const guide = opts.guide === true
  const startedAt = Date.now()
  // The fixture desktop applies its state synchronously, so waiting for pixels
  // to change there only costs time; a real desktop settles after an action.
  const gateWaitMs = opts.changeGate?.waitMs ?? (executor.id === 'fixture' ? 0 : 1200)
  const gatePollMs = opts.changeGate?.pollMs ?? 150
  const quietMs = opts.quietMs ?? 400

  log('info', 'runtime', 'run started', {
    taskId: task.id,
    mode,
    provider: provider.id,
    executor: executor.id,
    models,
    guide,
    maxSteps,
    ...(opts.budget !== undefined ? { budget: opts.budget } : {})
  })

  await executor.reset(task.id)
  provider.reset?.()

  // The timestamp of the agent's own last action. The executor's idle counter
  // includes that action, so an input newer than it is the user's, not ours.
  let lastAgentActAt = 0
  let releasedForStop = false

  const idleFn = typeof executor.idleMs === 'function' ? executor.idleMs.bind(executor) : null

  /**
   * Wait until the machine has been quiet for `quietMs` when the latest input
   * was the user's. Bounded so a busy machine cannot hold a mission forever.
   */
  const settleAfterUserInput = async (): Promise<void> => {
    if (quietMs <= 0 || guide || idleFn === null) return
    let budget = Math.max(2000, quietMs * 12)
    while (budget > 0 && !opts.shouldStop?.()) {
      const now = Date.now()
      let idle: number | null
      try {
        idle = await idleFn()
      } catch {
        return
      }
      if (idle === null || !Number.isFinite(idle)) return
      const inputAt = now - idle
      const fromUser = lastAgentActAt === 0 ? idle < quietMs : inputAt > lastAgentActAt + 80
      if (!fromUser) return
      if (idle >= quietMs) return
      const wait = Math.min(50, Math.max(10, quietMs - idle))
      await sleep(wait)
      budget -= wait
    }
  }

  /** Let go of every held key and button once, as soon as a stop is seen. */
  const releaseHeld = async (record?: (result: ActResult) => void): Promise<void> => {
    if (releasedForStop || guide) return
    releasedForStop = true
    try {
      const result = await executor.act({ verb: 'release' })
      record?.(result)
    } catch {
      // Releasing is best effort; the stop still stands.
    }
  }

  let ledger = createLedger(task.goal)
  for (const c of task.constraints) {
    ledger = applyMutation(ledger, { op: 'addConstraint', text: c.text, source: c.source }).ledger
  }

  // The planner: one call that reads the goal and names what must become
  // true. The task's own items are the floor, not the source — seeding them
  // would mean the harness was handed its own answers.
  const declaredItems: PlannedItem[] = task.items ?? [
    { id: 'goal', label: 'Complete the goal as written' }
  ]
  let produced: PlannedItem[] = []
  let planNote: string | undefined
  let usage = emptyUsage()
  let cost = 0
  let budgetExceeded = false

  if (mode === 'harness' && provider.id !== 'mock') {
    try {
      let text: string
      const planner = opts.planner
      if (planner) {
        // A subscription answers the planning call; its own login is the
        // credential, so no API key is involved and no token usage is known.
        text = await planner.plan(task.goal)
      } else {
        const planned = await provider.complete(models.worker, {
          system: PLAN_SYSTEM,
          user: `GOAL (verbatim): ${task.goal}`,
          maxTokens: 260,
          tier: 'worker'
        })
        usage = addUsage(usage, planned.usage)
        cost += costFor(models.worker, planned.usage) ?? 0
        text = planned.text
      }
      produced = parsePlan(text)
      if (produced.length === 0) {
        planNote = 'the planner returned no parsable item; the task’s own list was used instead'
      }
    } catch (err) {
      const why = err instanceof Error ? err.message : String(err)
      planNote = `the planner call failed (${why}); the task’s own list was used instead`
    }
  } else if (provider.id === 'mock') {
    // A scripted oracle has no judgement: it replays the task's own list.
    planNote = 'mock brain: the planner is not called; the task’s own list was used'
  }

  const items = produced.length > 0 ? produced : declaredItems
  for (const item of items) {
    ledger = applyMutation(ledger, { op: 'addItem', id: item.id, label: item.label }).ledger
  }

  // The diff is what makes a miss visible: the planner's list is the one the
  // ledger runs on, and the task's own list is kept beside it for comparison.
  const planDiff =
    produced.length > 0
      ? diffPlan(declaredItems, produced)
      : { missed: [] as string[], extra: [] as string[] }
  const planReport: PlanReport = {
    source: produced.length > 0 ? 'planner' : 'task',
    produced,
    missed: planDiff.missed,
    extra: planDiff.extra,
    ...(planNote ? { note: planNote } : {})
  }
  log('info', 'runtime', 'plan', {
    taskId: task.id,
    source: planReport.source,
    items: items.length,
    ...(planReport.missed.length > 0 ? { missed: planReport.missed } : {}),
    ...(planNote ? { note: planNote } : {})
  })

  const trajectory: TrajectoryStep[] = []
  const steps: StepRecord[] = []
  let previousBands: PromptBands | undefined
  let hint = ''
  let finished = false
  let claimedSummary = ''
  // The frame the last step ended on; the gate compares the next capture with it.
  let lastSeen: string | null = null

  for (let index = 0; index < maxSteps && !finished && !opts.shouldStop?.(); index += 1) {
    // A paused run waits here, between steps, and spends nothing while it waits.
    while (opts.shouldPause?.() && !opts.shouldStop?.()) {
      await new Promise((resolve) => setTimeout(resolve, 50))
    }
    if (opts.shouldStop?.()) break

    await settleAfterUserInput()

    // The change gate: a frame that has not changed since the last step is not
    // worth a model call yet. Poll, bounded, until it changes — the skipped
    // ticks are counted so the gate's work is visible on the step record.
    let gateSkipped = 0
    let shot = await executor.screenshot()
    if (index > 0 && lastSeen !== null && gateWaitMs > 0 && !guide) {
      const deadline = Date.now() + gateWaitMs
      while (
        shot.dataUrl === lastSeen &&
        Date.now() < deadline &&
        !opts.shouldStop?.() &&
        !opts.shouldPause?.()
      ) {
        await sleep(Math.min(gatePollMs, Math.max(1, deadline - Date.now())))
        gateSkipped += 1
        shot = await executor.screenshot()
      }
    }
    lastSeen = shot.dataUrl
    opts.onShot?.(shot)
    const elements = await executor.elements()
    const now = Date.now()

    // A real desktop has no element tree: the frame is the only view of its
    // screen, so it travels with the prompt in the volatile band. On the
    // fixture the element list already describes the screen.
    const frame = elements.length === 0 ? shot.dataUrl : undefined

    const previous = previousBands
    const bands = buildBands(
      {
        ledger,
        trajectory,
        elements,
        hint: hint === '' && guide ? GUIDE_HINT : hint,
        now,
        ...(frame ? { frame } : {})
      },
      previous
    )
    previousBands = bands
    const prompt = renderPrompt(bands)

    const stream = new LineStream()
    let streamedChars = 0
    const executed: ActResult[] = []
    const commands: string[] = []
    let firstActionAt = 0
    let stepUsage = emptyUsage()
    let stop = false

    const execute = async (cmd: Command): Promise<void> => {
      if (stop) return
      // Esc, or a stop from the window, is honoured between the commands of a
      // frame — not only between frames — and whatever key the agent was
      // holding is let go at once.
      if (opts.shouldStop?.()) {
        stop = true
        log('warn', 'runtime', 'stop seen — releasing held keys', { taskId: task.id, verb: cmd.verb })
        await releaseHeld((result) => executed.push(result))
        return
      }

      if (guide) {
        commands.push(formatForRecord(cmd))
        if (isAnnotation(cmd)) {
          try {
            opts.onAnnotate?.(cmd)
          } catch {
            // A drawing failure must not end the guidance.
          }
          executed.push({ ok: true, note: `overlay: ${formatForRecord(cmd)}`, frameId: shot.frameId })
        } else if (cmd.verb === 'done') {
          executed.push({ ok: true, note: `done: ${cmd.summary}`, frameId: shot.frameId })
          claimedSummary = cmd.summary
          finished = true
          stop = true
        } else if (cmd.verb === 'abort') {
          executed.push({ ok: true, note: `aborted: ${cmd.reason}`, frameId: shot.frameId })
          claimedSummary = `aborted: ${cmd.reason}`
          finished = true
          stop = true
        } else if (cmd.verb === 'wait') {
          executed.push({ ok: true, note: `waited ${cmd.ms}ms`, frameId: shot.frameId })
        } else {
          executed.push({
            ok: false,
            note: `guide mode: ${cmd.verb} was recorded, not acted on the machine`,
            frameId: shot.frameId
          })
        }
        if (firstActionAt === 0) firstActionAt = Date.now()
        return
      }

      if (opts.confirm) {
        const question = confirmReason(cmd)
        if (question !== null) {
          const allowed = await opts.confirm(question)
          if (!allowed) {
            commands.push(formatForRecord(cmd))
            executed.push({ ok: false, note: `not confirmed: ${question}`, frameId: shot.frameId })
            log('info', 'runtime', 'command not confirmed', { taskId: task.id, question })
            return
          }
        }
      }
      await settleAfterUserInput()
      if (opts.shouldStop?.()) {
        stop = true
        await releaseHeld((result) => executed.push(result))
        return
      }
      const result = await executor.act(cmd)
      if (cmd.verb !== 'wait' && cmd.verb !== 'done' && cmd.verb !== 'abort') lastAgentActAt = Date.now()
      executed.push(result)
      commands.push(formatForRecord(cmd))
      if (!result.ok && !guide) {
        log('warn', 'runtime', 'command failed', {
          taskId: task.id,
          verb: cmd.verb,
          note: result.note.slice(0, 300)
        })
      }
      if (firstActionAt === 0) firstActionAt = Date.now()
      if (cmd.verb === 'done') {
        claimedSummary = cmd.summary
        finished = true
        stop = true
      }
      if (cmd.verb === 'abort') {
        claimedSummary = `aborted: ${cmd.reason}`
        finished = true
        stop = true
      }
    }

    // Streaming: every complete line is executed the moment its newline arrives.
    // A promise chain keeps them in order — firing them off independently would
    // let a later click overtake an earlier one, which on a real desktop is a
    // misclick rather than a race condition.
    let chain: Promise<void> = Promise.resolve()
    const enqueue = (cmd: Command): void => {
      chain = chain.then(() => execute(cmd)).catch(() => undefined)
    }

    const result = await provider.complete(models.worker, {
      system: prompt.system,
      user: prompt.user,
      tier: 'worker',
      ...(prompt.image ? { image: prompt.image } : {}),
      maxTokens: 320,
      onDelta: (delta) => {
        streamedChars += delta.length
        for (const cmd of stream.push(delta)) enqueue(cmd)
      }
    })

    // A provider that answered without streaming is still a reply: feed its
    // whole text through the same line stream, or the commands are lost.
    if (streamedChars === 0 && result.text.trim() !== '') {
      for (const cmd of stream.push(result.text)) enqueue(cmd)
    }
    // Anything completed with the stream's last bytes, plus a trailing command
    // that arrived without a newline.
    for (const cmd of [...stream.drain(), ...stream.flush()]) enqueue(cmd)
    await chain

    stepUsage = result.usage

    // A step that changed nothing on screen is retried once on a fresh frame:
    // one more ask, not a loop. A second failure is left to the verifier and
    // the decider rather than repeating the same click.
    let retried = false
    if (!finished && commands.length > 0 && !guide) {
      const after = await executor.screenshot()
      lastSeen = after.dataUrl
      opts.onShot?.(after)
      if (after.dataUrl === shot.dataUrl) {
        retried = true
        log('warn', 'runtime', 'screen unchanged — retrying the step on a fresh frame', {
          taskId: task.id,
          index
        })
        const retryBands = buildBands(
          {
            ledger,
            trajectory,
            elements,
            hint: 'Your last action changed nothing on screen. Try a different action.',
            now: Date.now(),
            ...(frame ? { frame: after.dataUrl } : {})
          },
          previousBands
        )
        const retryPrompt = renderPrompt(retryBands)
        const retryStream = new LineStream()
        let retryStreamedChars = 0
        let retryChain: Promise<void> = Promise.resolve()
        const enqueueRetry = (cmd: Command): void => {
          retryChain = retryChain.then(() => execute(cmd)).catch(() => undefined)
        }
        const retryResult = await provider.complete(models.worker, {
          system: retryPrompt.system,
          user: retryPrompt.user,
          tier: 'worker',
          ...(retryPrompt.image ? { image: retryPrompt.image } : {}),
          maxTokens: 320,
          onDelta: (delta) => {
            retryStreamedChars += delta.length
            for (const cmd of retryStream.push(delta)) enqueueRetry(cmd)
          }
        })
        if (retryStreamedChars === 0 && retryResult.text.trim() !== '') {
          for (const cmd of retryStream.push(retryResult.text)) enqueueRetry(cmd)
        }
        for (const cmd of [...retryStream.drain(), ...retryStream.flush()]) enqueueRetry(cmd)
        await retryChain
        stepUsage = addUsage(stepUsage, retryResult.usage)
      }
    }

    usage = addUsage(usage, stepUsage)
    cost += costFor(models.worker, stepUsage) ?? 0
    if (opts.budget !== undefined && cost >= opts.budget) budgetExceeded = true

    const latencyMs = firstActionAt === 0 ? 0 : Math.max(0, firstActionAt - shot.at)

    const record: StepRecord = {
      index,
      frameId: shot.frameId,
      frame: shot.dataUrl,
      commands,
      results: executed,
      latencyMs,
      usage: stepUsage,
      prefixStable: prefixSurvived(previous, bands),
      prefixHash: bands.prefixHash,
      ...(retried ? { retried: true } : {}),
      ...(gateSkipped > 0 ? { gateSkipped } : {})
    }
    steps.push(record)
    opts.onStep?.(record)

    trajectory.push({
      index,
      commands,
      results: executed.map((r) => (r.ok ? r.note : `failed: ${r.note}`))
    })

    // The ledger advances from what actually happened, not from what was asked.
    ledger = updateLedgerFromStep(ledger, commands, executed, await executor.describe())
    // The step keeps the ledger as it stood when it ended, so a run can be
    // replayed: a step without its own ledger would be read against the last
    // one, which is not what it saw.
    record.ledger = ledger
    opts.onLedger?.(ledger)

    log('info', 'runtime', 'step', {
      taskId: task.id,
      index,
      frameId: shot.frameId,
      commands: commands.slice(0, 8),
      results: executed.slice(0, 8).map((r) => ({ ok: r.ok, note: r.note.slice(0, 200) })),
      latencyMs,
      tokens: stepUsage,
      gateSkipped,
      retried,
      prefixStable: record.prefixStable
    })

    if (!finished) {
      await executor.tick?.(index)
      if (commands.length === 0) {
        hint = 'Your previous reply contained no valid command. Reply with one command, and nothing else.'
      } else {
        hint = ''
      }
      if (budgetExceeded || index >= maxSteps - 1) break
    }
  }

  // A stop seen between steps also lets go of anything the agent still holds.
  if (opts.shouldStop?.()) await releaseHeld()

  // ---- verification and repair (harness only) ----
  let verifierRejected = false
  let verifierEvidence: string[] = []
  let lastVerdict: Verdict | null = null
  let verifierFrame: string | undefined
  const stopped = opts.shouldStop?.() === true
  if (stopped) log('warn', 'runtime', 'stop requested by the user', { taskId: task.id })
  if (budgetExceeded) {
    log('warn', 'runtime', 'budget exceeded — stopping', {
      taskId: task.id,
      budget: opts.budget ?? null,
      cost
    })
  }

  if (mode === 'harness' && provider.id !== 'mock' && !budgetExceeded && !stopped && !guide) {
    for (let round = 0; round < 2; round += 1) {
      // The fixture's description describes the screen; a real desktop has
      // none, so the final frame itself is what the verifier judges from.
      const description = await executor.describe()
      const watched = description.trim() === '' ? await executor.screenshot() : null
      if (watched) opts.onShot?.(watched)

      const verified = await verify({
        provider,
        model: models.verifier,
        goal: task.goal,
        ledger,
        description,
        ...(watched ? { frame: watched.dataUrl } : {}),
        worker: models.worker
      })
      const verdict = verified.verdict
      usage = addUsage(usage, verified.usage)
      cost += costFor(models.verifier, verified.usage) ?? 0
      lastVerdict = verdict
      if (watched) verifierFrame = watched.dataUrl
      verifierEvidence = verdict.checks.map((c) => `${c.passed ? 'pass' : 'FAIL'} ${c.criterion}: ${c.evidence}`)
      log(verdict.pass ? 'info' : 'warn', 'runtime', 'verification', {
        taskId: task.id,
        round,
        model: models.verifier,
        pass: verdict.pass,
        missing: verdict.missing.slice(0, 6),
        checks: verdict.checks.slice(0, 8).map((c) => ({
          passed: c.passed,
          criterion: c.criterion.slice(0, 140),
          evidence: c.evidence.slice(0, 220)
        }))
      })

      if (verdict.pass) break

      verifierRejected = true
      ledger = applyMutation(ledger, {
        op: 'addVerification',
        entry: {
          criterion: 'independent verification',
          method: `verifier ${models.verifier}`,
          passed: false,
          evidence: verdict.missing.join('; ')
        }
      }).ledger

      // The decider tier's real job: a cheap bounded question that decides
      // whether another repair is worth the tokens, or whether the honest move
      // is to stop and ask. A generation call here would cost more than the
      // decision is worth.
      if (round > 0) {
        const choice = await provider.decide(
          models.decider,
          `A computer-use agent has failed independent verification twice on this goal: "${task.goal}". ` +
            `Still missing: ${verdict.missing.join('; ') || 'unspecified'}. ` +
            `Should it try once more, or stop and ask the user?`,
          ['ask the user', 'try once more']
        )
        if (choice === 'ask the user') {
          ledger = applyMutation(ledger, {
            op: 'addQuestion',
            question: `Verification keeps failing: ${verdict.missing.join('; ')}`,
            why: 'Another automated attempt is unlikely to help without a decision from you'
          }).ledger
          break
        }
      }

      // Repair round: give the agent the shortfall and let it act on it.
      log('info', 'runtime', 'repair round', {
        taskId: task.id,
        round,
        missing: verdict.missing.slice(0, 6)
      })
      const repairElements = await executor.elements()
      const repairShot = await executor.screenshot()
      opts.onShot?.(repairShot)
      const repairFrame = repairElements.length === 0 ? repairShot.dataUrl : undefined
      const repairBands = buildBands({
        ledger,
        trajectory,
        elements: repairElements,
        hint: '',
        now: Date.now(),
        ...(repairFrame ? { frame: repairFrame } : {})
      })
      const repair = await provider.complete(models.worker, {
        system: renderPrompt(repairBands).system,
        user: `Verification failed. Still missing:\n${verdict.missing.map((m) => `- ${m}`).join('\n')}\n\nEmit commands to fix exactly these, then "done".`,
        ...(repairFrame ? { image: repairFrame } : {}),
        maxTokens: 200,
        tier: 'worker'
      })
      usage = addUsage(usage, repair.usage)

      const stream = new LineStream()
      const repairCommands = [...stream.push(`${repair.text}\n`), ...stream.flush()]
      const repairResults: ActResult[] = []
      for (const cmd of repairCommands) {
        repairResults.push(await executor.act(cmd))
        if (cmd.verb === 'done') break
      }
      trajectory.push({
        index: trajectory.length,
        commands: repairCommands.map(formatForRecord),
        results: repairResults.map((r) => (r.ok ? r.note : `failed: ${r.note}`))
      })
      const afterRepair = await executor.screenshot()
      opts.onShot?.(afterRepair)
      steps.push({
        index: steps.length,
        frameId: afterRepair.frameId,
        frame: afterRepair.dataUrl,
        ledger,
        commands: repairCommands.map(formatForRecord),
        results: repairResults,
        latencyMs: 0,
        usage: repair.usage,
        prefixStable: false,
        prefixHash: 'repair',
        retried: true
      })
      log('info', 'runtime', 'repair step', {
        taskId: task.id,
        round,
        commands: repairCommands.map(formatForRecord).slice(0, 8),
        results: repairResults.slice(0, 8).map((r) => ({ ok: r.ok, note: r.note.slice(0, 200) }))
      })
    }
  } else if (mode === 'harness') {
    verifierEvidence = budgetExceeded
      ? [`the run stopped: its budget of $${(opts.budget ?? 0).toFixed(2)} was spent ($${cost.toFixed(2)})`]
      : stopped
        ? ['the run was stopped by the user before verification']
        : guide
          ? ['guide mode: the mission only annotates the screen — nothing was acted on, so there is nothing to verify']
          : ['mock provider: verification not exercised (no judgement available)']
  }

  // The ledger as it stands at the end — after verification and repair, not
  // only after the last step.
  opts.onLedger?.(ledger)

  // ---- the score comes from the task's own predicate, never from the agent ----
  const snapshot = await executor.snapshot()
  const check = opts.judge ? opts.judge(lastVerdict) : scoreTask(task, snapshot)
  const stats = await executor.stats()
  const answeredBy = provider.answeredBy?.()
  const answerEvidence = budgetExceeded
    ? `${check.evidence}; the run stopped: its budget of $${(opts.budget ?? 0).toFixed(2)} was spent ($${cost.toFixed(2)})`
    : check.evidence
  const durationMs = Date.now() - startedAt
  log('info', 'runtime', 'run finished', {
    taskId: task.id,
    mode,
    passed: check.pass,
    durationMs,
    cost,
    steps: steps.length,
    verdictPass: lastVerdict ? lastVerdict.pass : null,
    budgetExceeded,
    stopped
  })

  return {
    taskId: task.id,
    mode,
    passed: check.pass,
    evidence: answerEvidence,
    steps,
    usage,
    durationMs,
    verifierRejected,
    verifierEvidence,
    noChangeClicks: stats.noChangeClicks,
    interrupts: stats.interrupts,
    ...(claimedSummary ? { claimedSummary } : {}),
    plan: planReport,
    cost,
    ...(budgetExceeded ? { budgetExceeded } : {}),
    ...(answeredBy && answeredBy.length > 1 ? { answeredBy } : {}),
    ...(lastVerdict ? { verdict: lastVerdict } : {}),
    ...(verifierFrame ? { verifierFrame } : {})
  } as RunResult
}

function formatForRecord(cmd: Command): string {
  switch (cmd.verb) {
    case 'click':
      return `click ${cmd.x} ${cmd.y}${cmd.button ? ` ${cmd.button}` : ''}`
    case 'type':
      return cmd.target ? `type ${cmd.target} "${cmd.text}"` : `type "${cmd.text}"`
    case 'press':
      return `press ${cmd.target}`
    case 'key':
      return `key ${cmd.keys}`
    case 'wait':
      return `wait ${cmd.ms}`
    case 'done':
      return `done "${cmd.summary}"`
    case 'abort':
      return `abort "${cmd.reason}"`
    case 'point':
      return `point ${cmd.x} ${cmd.y}`
    case 'circle':
      return `circle ${cmd.x} ${cmd.y} ${cmd.r}`
    case 'arrow':
      return `arrow ${cmd.x1} ${cmd.y1} ${cmd.x2} ${cmd.y2}`
    case 'label':
      return `label ${cmd.x} ${cmd.y} "${cmd.text}"`
    case 'text':
      return `text "${cmd.text}"`
    case 'clear':
      return 'clear'
    default:
      return cmd.verb
  }
}

/**
 * Fold the observable result of a step into the ledger.
 *
 * This is the mechanical half of the thesis: an item is marked done because an
 * action targeted it and the action reported success, with the report kept as
 * evidence — not because the model said it was done.
 */
function updateLedgerFromStep(
  ledger: Ledger,
  commands: string[],
  results: ActResult[],
  description: string
): Ledger {
  let next = ledger
  const haystack = commands.join('\n')

  for (const result of results) {
    if (!result.ok) continue

    // An item is satisfied when a successful action named it.
    for (const item of next.items) {
      if (item.status === 'done') continue
      const named = haystack.includes(item.id) || result.note.includes(item.id)
      if (!named) continue
      next = applyMutation(next, {
        op: 'setItemStatus',
        id: item.id,
        status: 'done',
        evidence: `frame ${result.frameId}: ${result.note}`
      }).ledger
    }

    if (/=\s*\S+/.test(result.note)) {
      next = applyMutation(next, {
        op: 'addFact',
        claim: result.note,
        source: `frame ${result.frameId}`,
        observedAt: Date.now()
      }).ledger
    }
  }

  // A cheap, honest completeness signal: if the description is empty we cannot
  // claim anything, so we do not.
  if (description.trim() !== '' && ledgerComplete(next)) {
    next = applyMutation(next, {
      op: 'addPending',
      what: 'independent verification of the final screen'
    }).ledger
  }

  return next
}
