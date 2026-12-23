import { describe, expect, it } from 'vitest'
import { TASKS } from '../src/tasks/tasks'
import { FixtureExecutor } from '../src/main/executors/fixture'
import { renderToDataUrl } from '../src/renderer/fixture/renderNode'
import { runTask } from '../src/agent/runtime'
import { cachedShare, costFor, costOf, formatUsd } from '../src/shared/cost'
import type { Provider } from '../src/providers'

const task = TASKS.find((t) => t.id === 'T01')!
const SONNET = { worker: 'anthropic/claude-sonnet-5.5', verifier: 'google/gemini-4-carbon', decider: 'deepseek/deepseek-flash' }

describe('the cost', () => {
  it('prices the cached input at the cheap rate', () => {
    const price = { input: 2, output: 10, cached: 0.1 }
    const fresh = costOf({ input: 1_000_000, output: 0, cached: 0 }, price)
    const cached = costOf({ input: 1_000_000, output: 0, cached: 1_000_000 }, price)

    expect(fresh).toBeCloseTo(2, 6)
    expect(cached).toBeCloseTo(0.1, 6)
    expect(cachedShare({ input: 100, output: 0, cached: 80 })).toBeCloseTo(0.8, 6)
    expect(costFor('anthropic/claude-sonnet-5.5', { input: 1_000_000, output: 0, cached: 0 })).toBeCloseTo(2, 6)
    // A model with no price is not guessed at.
    expect(costFor('someone/unknown-model', { input: 1_000_000, output: 0, cached: 0 })).toBeNull()
    expect(formatUsd(1.5)).toBe('$1.50')
  })

  it('stops the run when its budget is spent, and says why', async () => {
    const provider: Provider = {
      id: 'openrouter',
      label: 'fake',
      complete: async (_model, opts) => {
        opts.onDelta?.('wait 0\n')
        return { text: 'wait 0\n', usage: { input: 1_000_000, output: 0, cached: 0 } }
      },
      decide: async () => 'ask the user'
    }
    const executor = new FixtureExecutor((d) => renderToDataUrl(d))

    const result = await runTask({
      task,
      executor,
      provider,
      models: SONNET,
      mode: 'harness',
      maxSteps: 10,
      budget: 3
    })

    expect(result.budgetExceeded).toBe(true)
    expect(result.cost).toBeGreaterThanOrEqual(3)
    expect(result.evidence).toMatch(/budget/)
    expect(result.steps).toHaveLength(1)
  }, 30_000)

  it('retries a step once when the screen did not change', async () => {
    let calls = 0
    const provider: Provider = {
      id: 'mock',
      label: 'fake',
      complete: async (_model, opts) => {
        calls += 1
        opts.onDelta?.('wait 0\n')
        return { text: 'wait 0\n', usage: { input: 1, output: 1, cached: 0 } }
      },
      decide: async () => 'ask the user'
    }
    const executor = new FixtureExecutor((d) => renderToDataUrl(d))

    const result = await runTask({ task, executor, provider, models: SONNET, mode: 'harness', maxSteps: 1 })

    expect(calls).toBe(2)
    expect(result.steps[0]?.retried).toBe(true)
    expect(result.steps[0]?.commands).toEqual(['wait 0', 'wait 0'])
  }, 30_000)
})
