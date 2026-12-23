import { LineStream, formatCommand } from '../shared/dsl'
import { renderNaivePrompt } from '../shared/bands'
import type { ActResult, Command, Executor, RunResult, Screenshot, StepRecord, TokenUsage } from '../shared/types'
import type { Provider } from '../providers'
import type { Task } from '../tasks/tasks'
import type { Models } from '../shared/routing'
import { costFor } from '../shared/cost'
import { scoreTask } from './score'

export interface BaselineOptions {
  task: Task
  executor: Executor
  provider: Provider
  models: Models
  maxSteps?: number
  onStep?: (record: StepRecord) => void
  /** Called for every screenshot taken, so the Lab can show the live frame. */
  onShot?: (shot: Screenshot) => void
}

/**
 * The naive baseline: screenshot, ask, act, repeat.
 *
 * One control per round trip, no ledger, no verifier, no prefix discipline, no
 * batching. It is deliberately not sandbagged — it is what a competent person
 * gets from the raw provider API, and it is the number the harness must beat.
 */
export async function runBaseline(opts: BaselineOptions): Promise<RunResult> {
  const { task, executor, provider, models } = opts
  const maxSteps = opts.maxSteps ?? 40
  const startedAt = Date.now()

  await executor.reset(task.id)
  provider.reset?.()

  const history: string[] = []
  const steps: StepRecord[] = []
  let usage: TokenUsage = { input: 0, output: 0, cached: 0 }
  let finished = false
  let claimed = ''

  for (let index = 0; index < maxSteps && !finished; index += 1) {
    const shot = await executor.screenshot()
    opts.onShot?.(shot)
    const elements = await executor.elements()
    // No element tree means a real desktop: the frame is the screen, and the
    // naive loop gets it too, or the comparison would not be fair.
    const frame = elements.length === 0 ? shot.dataUrl : undefined
    const prompt = renderNaivePrompt({
      goal: task.goal,
      history,
      elements,
      ...(frame ? { frame } : {})
    })

    const stream = new LineStream()
    const commands: string[] = []
    const results: ActResult[] = []
    let firstActionAt = 0

    const result = await provider.complete(models.worker, {
      system: prompt.system,
      user: prompt.user,
      tier: 'worker',
      ...(prompt.image ? { image: prompt.image } : {}),
      maxTokens: 120
    })

    const parsed = [...stream.push(`${result.text}\n`), ...stream.flush()]
    // Only the first command is honoured: one action per round trip is the
    // whole point of the baseline.
    const first: Command | undefined = parsed[0]
    if (first) {
      const actResult = await executor.act(first)
      firstActionAt = Date.now()
      commands.push(describe(first))
      results.push(actResult)
      history.push(`${describe(first)} → ${actResult.ok ? actResult.note : `failed: ${actResult.note}`}`)
      if (first.verb === 'done') {
        claimed = first.summary
        finished = true
      }
      if (first.verb === 'abort') {
        claimed = `aborted: ${first.reason}`
        finished = true
      }
    } else {
      history.push('(the reply contained no valid command)')
    }

    usage = {
      input: usage.input + result.usage.input,
      output: usage.output + result.usage.output,
      cached: usage.cached + result.usage.cached
    }

    const record: StepRecord = {
      index,
      frameId: shot.frameId,
      frame: shot.dataUrl,
      commands,
      results,
      latencyMs: firstActionAt === 0 ? 0 : Math.max(0, firstActionAt - shot.at),
      usage: result.usage,
      // The naive prompt is rebuilt from scratch every step, so the prefix
      // essentially never survives. Recording it is what makes the point.
      prefixStable: false,
      prefixHash: 'naive'
    }
    steps.push(record)
    opts.onStep?.(record)

    if (!finished) await executor.tick?.(index)
  }

  const snapshot = await executor.snapshot()
  const check = scoreTask(task, snapshot)
  const stats = await executor.stats()
  const cost = costFor(models.worker, usage) ?? 0

  return {
    taskId: task.id,
    mode: 'naive',
    passed: check.pass,
    evidence: check.evidence,
    steps,
    usage,
    cost,
    durationMs: Date.now() - startedAt,
    verifierRejected: false,
    verifierEvidence: [],
    noChangeClicks: stats.noChangeClicks,
    interrupts: stats.interrupts,
    ...(claimed ? { claimedSummary: claimed } : {})
  } as RunResult
}

function describe(cmd: Command): string {
  return formatCommand(cmd)
}
