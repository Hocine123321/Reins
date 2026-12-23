/**
 * Run OSWorld 2.1 tasks through the mission loop and score them with
 * OSWorld's own evaluator.
 *
 *   HARNESS_OPENROUTER_KEY=… pnpm osworld path/to/tasks.json
 *
 * Environment:
 *   HARNESS_OSWORLD_TASK      run only the task with this id
 *   HARNESS_OSWORLD_LIMIT     run at most this many tasks from the file
 *   HARNESS_OSWORLD_EVALUATE  command run with the task id; exit 0 means pass.
 *                             Absent, the mission's own verifier stands in.
 *   HARNESS_OSWORLD_REPORT    write the Markdown report to this path
 *
 * The report is the real-desktop comparison — completion, median task time,
 * p50/p95 step latency and cost per interactive hour — beside the fixture's
 * deterministic `pnpm score`.
 */
import { execFile } from 'node:child_process'
import { readFile, writeFile } from 'node:fs/promises'
import { promisify } from 'node:util'
import { nativeExecutor } from '../src/main/executors/native'
import { brainProvider, primaryModels } from '../src/product/brain'
import { brainFromEnv } from '../src/product/brain-env'
import { createMission } from '../src/product/mission'
import { runMission } from '../src/product/run-mission'
import {
  parseOsworldTasks,
  renderBenchmarkMarkdown,
  summariseBenchmark,
  type BenchmarkRow
} from '../src/product/osworld'

const exec = promisify(execFile)

/** Run OSWorld's evaluator for a task: exit 0 is a pass, anything else is not. */
async function evaluateWith(command: string, taskId: string): Promise<{ pass: boolean; detail: string }> {
  try {
    await exec(command, [taskId], {
      shell: true,
      timeout: 180_000,
      env: { ...process.env, HARNESS_OSWORLD_TASK_ID: taskId }
    })
    return { pass: true, detail: `OSWorld evaluator passed (${command})` }
  } catch (err) {
    const failed = err as { code?: number | string; stdout?: string; stderr?: string; message?: string }
    const text = `${failed.stdout ?? ''}\n${failed.stderr ?? ''}`
      .split('\n')
      .map((line) => line.trim())
      .filter((line) => line !== '')[0]
    const code = failed.code !== undefined ? ` (exit ${String(failed.code)})` : ''
    return {
      pass: false,
      detail: `OSWorld evaluator failed${code}${text !== undefined ? `: ${text}` : ''}`.slice(0, 300)
    }
  }
}

async function main(): Promise<void> {
  const taskPath = process.argv.slice(2).join(' ').trim() || (process.env['HARNESS_OSWORLD_TASKS'] ?? '').trim()
  if (taskPath === '') {
    console.error('usage: pnpm osworld <tasks.json>')
    process.exitCode = 1
    return
  }

  const tasks = parseOsworldTasks(await readFile(taskPath, 'utf8'))
  if (tasks.length === 0) {
    console.error(`no OSWorld tasks found in ${taskPath}`)
    process.exitCode = 1
    return
  }

  const wanted = (process.env['HARNESS_OSWORLD_TASK'] ?? '').trim()
  const pool = wanted === '' ? tasks : tasks.filter((task) => task.id === wanted)
  if (pool.length === 0) {
    console.error(`no task ${wanted} in ${taskPath}`)
    process.exitCode = 1
    return
  }
  const limit = Number(process.env['HARNESS_OSWORLD_LIMIT'] ?? '0')
  const selected = Number.isFinite(limit) && limit > 0 ? pool.slice(0, Math.floor(limit)) : pool

  const { choice, problem } = brainFromEnv()
  if (problem !== null) {
    console.error(problem)
    process.exitCode = 1
    return
  }

  const evaluatorCommand = (process.env['HARNESS_OSWORLD_EVALUATE'] ?? '').trim()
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
  const provider = brainProvider(choice)
  const runAt = Date.now()
  const rows: BenchmarkRow[] = []

  try {
    for (const task of selected) {
      const mission = createMission(task.instruction, models)
      console.log(`task ${task.id}: ${task.instruction.slice(0, 100)}`)
      const done = await runMission({
        mission,
        executor,
        provider,
        models,
        maxSteps: 30,
        onStep: (step) => {
          console.log(`  step ${step.index}: ${step.commands.join(' | ') || '(no command)'}`)
        }
      })

      let pass: boolean
      let evaluator: string
      if (evaluatorCommand !== '') {
        const verdict = await evaluateWith(evaluatorCommand, task.id)
        pass = verdict.pass
        evaluator = verdict.detail
      } else {
        pass = done.verdict?.pass === true
        evaluator = done.verdict
          ? `mission verifier: ${done.verdict.pass ? 'pass' : 'fail'}`
          : 'mission verifier: no verdict'
      }

      rows.push({
        taskId: task.id,
        passed: pass,
        durationMs: done.durationMs,
        cost: done.cost ?? 0,
        steps: done.steps.length,
        latenciesMs: done.steps.map((step) => step.latencyMs),
        gateSkips: done.steps.reduce((sum, step) => sum + (step.gateSkipped ?? 0), 0),
        evaluator
      })
      console.log(`  ${pass ? 'PASS' : 'FAIL'} — ${evaluator}`)
    }
  } finally {
    executor.stop?.()
  }

  const summary = summariseBenchmark(rows)
  const report = renderBenchmarkMarkdown(summary, rows, {
    provider: provider.label,
    executor: executor.label,
    models,
    runAt
  })
  const outPath = (process.env['HARNESS_OSWORLD_REPORT'] ?? '').trim()
  if (outPath !== '') await writeFile(outPath, report, 'utf8')
  console.log(report)
}

main().catch((err: unknown) => {
  console.error(err instanceof Error ? (err.stack ?? err.message) : String(err))
  process.exitCode = 1
})
