/**
 * Run one mission from the console.
 *
 *   HARNESS_OPENROUTER_KEY=… pnpm mission "put the Q1 numbers in column B"
 *
 * or, on a local model with no key at all:
 *
 *   HARNESS_LOCAL_URL=http://localhost:11434/v1 \
 *   HARNESS_LOCAL_MODELS="qwen3.5:9b,qwen3.5-35b-a3b,qwen3.5-0.8b" \
 *   pnpm mission "put the Q1 numbers in column B"
 *
 * With both set, OpenRouter answers first and the local endpoint takes over
 * when a call fails. The same loop the lab measures — planner, bands, ledger,
 * streaming, verifier — fed a goal the user typed instead of one of the
 * twenty fixture tasks. The mission, its routing and any failover are written
 * to disk when it ends.
 */
import { nativeExecutor } from '../src/main/executors/native'
import { brainProvider, primaryModels } from '../src/product/brain'
import { brainFromEnv } from '../src/product/brain-env'
import { createMission } from '../src/product/mission'
import { runMission } from '../src/product/run-mission'
import { saveMission } from '../src/product/store'

async function main(): Promise<void> {
  const goal = process.argv.slice(2).join(' ').trim()
  if (goal === '') {
    console.error('usage: pnpm mission "<goal>"')
    process.exitCode = 1
    return
  }

  const { choice, problem } = brainFromEnv()
  if (problem !== null) {
    console.error(problem)
    process.exitCode = 1
    return
  }

  // The desktop of this machine: Windows on Windows, X11 elsewhere for now.
  const executor = nativeExecutor()
  const capability = await executor.capability()
  if (capability.kind === 'unavailable') {
    console.error(
      `The desktop is not ready (${executor.label}): ${capability.problems.join(' ') || 'unknown reason'}`
    )
    process.exitCode = 1
    return
  }

  const models = primaryModels(choice)
  const mission = createMission(goal, models)

  console.log(`mission ${mission.id}`)
  console.log(`goal: ${goal}`)
  console.log(`routing: worker ${models.worker} · verifier ${models.verifier} · decider ${models.decider}`)

  const done = await runMission({
    mission,
    executor,
    provider: brainProvider(choice),
    models,
    maxSteps: 30,
    onStep: (step) => {
      console.log(`step ${step.index}: ${step.commands.join(' | ') || '(no command)'}`)
    }
  })

  const path = await saveMission(done)
  console.log(`status: ${done.status}`)
  if (done.answeredBy) console.log(`failed over: ${done.answeredBy.join(' → ')}`)
  if (done.verdict) {
    for (const check of done.verdict.checks) {
      console.log(`  ${check.passed ? 'pass' : 'FAIL'} ${check.criterion}: ${check.evidence}`)
    }
  }
  console.log(`saved: ${path}`)
  executor.stop?.()
}

main().catch((err: unknown) => {
  console.error(err instanceof Error ? err.stack ?? err.message : String(err))
  process.exitCode = 1
})
