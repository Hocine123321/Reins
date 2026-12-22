/**
 * Headless scorer.
 *
 * Runs the whole suite in mock mode against the fixture desktop, with no
 * display, no Electron and no network, then prints the report and writes it to
 * `dist/`. CI compares the digest across two runs to prove the suite is
 * deterministic; a digest that moves means the fixture or the runtime is
 * carrying hidden state.
 */
import { mkdir, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { TASKS } from '../src/tasks/tasks'
import { FixtureExecutor } from '../src/main/executors/fixture'
import { MockProvider } from '../src/providers/mock'
import { renderToDataUrl } from '../src/renderer/fixture/renderNode'
import { runSuite } from '../src/eval/runner'
import { renderReportMarkdown, toJson } from '../src/eval/report'

async function main(): Promise<void> {
  const executor = new FixtureExecutor((desktop) => renderToDataUrl(desktop))
  // One scripted line per turn: the baseline and the harness must consume the
  // same sequence in the same order, or a difference between them would say
  // nothing about the harness.
  const provider = new MockProvider(() => executor.currentTask?.script ?? [], 1)

  console.log(`Harness Lab — scoring ${TASKS.length} tasks in mock mode, headless.`)

  const result = await runSuite({
    tasks: TASKS,
    executor,
    provider,
    models: {
      worker: 'mock',
      verifier: 'mock',
      decider: 'mock'
    },
    modes: ['naive', 'harness'],
    maxSteps: 30
  })

  const report = renderReportMarkdown(result)
  console.log('')
  console.log(report)

  const outDir = join(process.cwd(), 'dist')
  await mkdir(outDir, { recursive: true })
  await writeFile(join(outDir, 'report.md'), `${report}\n`, 'utf8')
  await writeFile(join(outDir, 'report.json'), toJson(result), 'utf8')
  await writeFile(join(outDir, 'digest.txt'), `${result.digest}\n`, 'utf8')

  const naive = result.summary.naive
  const harness = result.summary.harness

  console.log('')
  console.log(`digest      ${result.digest}`)
  console.log(`baseline    ${naive?.passed ?? 0}/${naive?.total ?? 0}`)
  console.log(`harness     ${harness?.passed ?? 0}/${harness?.total ?? 0}`)

  // In mock mode both modes replay the same script, so parity is the *correct*
  // result. A difference here would mean the two loops diverge, which is a bug.
  if (naive && harness && naive.passed !== harness.passed) {
    console.error('')
    console.error(
      `Divergence: baseline passed ${naive.passed} and harness passed ${harness.passed}. In mock mode both replay ` +
        'the same script, so this means one of the two loops is dropping or reordering commands.'
    )
    process.exitCode = 1
    return
  }

  if ((harness?.passed ?? 0) < TASKS.length * 0.5) {
    console.error('')
    console.error('Fewer than half the tasks pass even with a scripted oracle: the fixture or the DSL is broken.')
    process.exitCode = 1
  }
}

main().catch((err: unknown) => {
  console.error(err instanceof Error ? err.stack ?? err.message : String(err))
  process.exitCode = 1
})
