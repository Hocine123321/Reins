/**
 * Run one mission from the console.
 *
 *   HARNESS_OPENROUTER_KEY=… pnpm mission "put the Q1 numbers in column B"
 *
 * The same loop the lab measures — planner, bands, ledger, streaming,
 * verifier — fed a goal the user typed instead of one of the twenty fixture
 * tasks. The mission is written to disk when it ends.
 */
import { LinuxX11Executor } from '../src/main/executors/linux-x11'
import { OpenRouterProvider } from '../src/providers/openrouter'
import { DEFAULT_MODELS } from '../src/shared/routing'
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

  const key = process.env['HARNESS_OPENROUTER_KEY'] ?? ''
  if (key.trim() === '') {
    console.error('Set HARNESS_OPENROUTER_KEY to run a mission.')
    process.exitCode = 1
    return
  }

  const executor = new LinuxX11Executor()
  const capability = await executor.capability()
  if (capability.kind !== 'x11') {
    console.error(`The X11 desktop is not ready: ${capability.problems.join(' ') || 'unknown reason'}`)
    process.exitCode = 1
    return
  }

  const provider = new OpenRouterProvider(() => key)
  const mission = createMission(goal)

  console.log(`mission ${mission.id}`)
  console.log(`goal: ${goal}`)

  const done = await runMission({
    mission,
    executor,
    provider,
    models: DEFAULT_MODELS,
    maxSteps: 30,
    onStep: (step) => {
      console.log(`step ${step.index}: ${step.commands.join(' | ') || '(no command)'}`)
    }
  })

  const path = await saveMission(done)
  console.log(`status: ${done.status}`)
  if (done.verdict) {
    for (const check of done.verdict.checks) {
      console.log(`  ${check.passed ? 'pass' : 'FAIL'} ${check.criterion}: ${check.evidence}`)
    }
  }
  console.log(`saved: ${path}`)
}

main().catch((err: unknown) => {
  console.error(err instanceof Error ? err.stack ?? err.message : String(err))
  process.exitCode = 1
})
