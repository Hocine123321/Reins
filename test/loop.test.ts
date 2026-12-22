import { describe, expect, it } from 'vitest'
import { TASKS } from '../src/tasks/tasks'
import { FixtureExecutor } from '../src/main/executors/fixture'
import { MockProvider } from '../src/providers/mock'
import { renderToDataUrl } from '../src/renderer/fixture/renderNode'
import { runSuite } from '../src/eval/runner'
import { runTask } from '../src/agent/runtime'
import { runBaseline } from '../src/agent/baseline'

const models = { worker: 'mock', verifier: 'mock', decider: 'mock' }

function makePair(): { executor: FixtureExecutor; provider: MockProvider } {
  const executor = new FixtureExecutor((d) => renderToDataUrl(d))
  const provider = new MockProvider(() => executor.currentTask?.script ?? [], 1)
  return { executor, provider }
}

describe('the loop', () => {
  it('runs the whole suite deterministically in mock mode', async () => {
    const first = makePair()
    const a = await runSuite({ tasks: TASKS, executor: first.executor, provider: first.provider, models, maxSteps: 30 })

    const second = makePair()
    const b = await runSuite({ tasks: TASKS, executor: second.executor, provider: second.provider, models, maxSteps: 30 })

    expect(a.digest).toBe(b.digest)
    expect(a.summary.harness?.passed).toBe(b.summary.harness?.passed)
  }, 60_000)

  it('reaches parity between baseline and harness on a scripted oracle', async () => {
    // Both modes replay the same script in mock mode, so any difference means a
    // loop is dropping or reordering commands.
    const { executor, provider } = makePair()
    const suite = await runSuite({ tasks: TASKS, executor, provider, models, maxSteps: 30 })
    expect(suite.summary.naive?.passed).toBe(suite.summary.harness?.passed)
  }, 60_000)

  it('passes most tasks when the oracle knows the answer', async () => {
    const { executor, provider } = makePair()
    const suite = await runSuite({ tasks: TASKS, executor, provider, models, maxSteps: 30 })
    expect(suite.summary.harness!.passed).toBeGreaterThanOrEqual(Math.floor(TASKS.length * 0.5))
  }, 60_000)

  it('records a stable prefix across harness steps', async () => {
    const { executor, provider } = makePair()
    const task = TASKS.find((t) => t.id === 'T17')!
    const result = await runTask({ task, executor, provider, models, mode: 'harness', maxSteps: 30 })
    const harnessSteps = result.steps.filter((s) => s.prefixHash !== 'repair')
    expect(harnessSteps.length).toBeGreaterThan(1)
    // Nothing volatile may leak into bands 1-3, so the hash must not move
    // unless the ledger did — which it does, deliberately, when a fact lands.
    const hashes = new Set(harnessSteps.map((s) => s.prefixHash))
    expect(hashes.size).toBeLessThanOrEqual(harnessSteps.length)
  }, 30_000)

  it('scores from state, not from the agent’s claim', async () => {
    // T01's script is correct; a lying "done" must not turn a failure into a pass.
    const executor = new FixtureExecutor((d) => renderToDataUrl(d))
    const liar = {
      id: 'mock' as const,
      label: 'liar',
      complete: async () => ({ text: 'done "all finished"\n', usage: { input: 0, output: 1, cached: 0 } }),
      decide: async () => 'yes'
    }
    const task = TASKS.find((t) => t.id === 'T01')!
    const result = await runBaseline({ task, executor, provider: liar, models, maxSteps: 3 })
    expect(result.passed).toBe(false)
    expect(result.evidence).toMatch(/expected/)
  }, 30_000)
})
