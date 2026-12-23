import { describe, expect, it } from 'vitest'
import { TASKS } from '../src/tasks/tasks'
import { FixtureExecutor } from '../src/main/executors/fixture'
import { MockProvider } from '../src/providers/mock'
import { renderToDataUrl } from '../src/renderer/fixture/renderNode'
import { runTask } from '../src/agent/runtime'
import { runBaseline } from '../src/agent/baseline'
import { renderLedger } from '../src/shared/ledger'
import type { Provider } from '../src/providers'

const models = { worker: 'mock', verifier: 'mock', decider: 'mock' }
const task = TASKS.find((t) => t.id === 'T01')!

describe('replaying a run', () => {
  it('keeps the frame and the ledger for every harness step', async () => {
    const executor = new FixtureExecutor((d) => renderToDataUrl(d))
    const provider = new MockProvider(() => executor.currentTask?.script ?? [], 1)
    const result = await runTask({ task, executor, provider, models, mode: 'harness', maxSteps: 3 })

    expect(result.steps.length).toBeGreaterThan(0)
    const step = result.steps[0]
    expect(step?.frame?.startsWith('data:image/png;base64,')).toBe(true)
    expect(step?.ledger?.items.length).toBeGreaterThan(0)
    expect(renderLedger(step!.ledger!)).toContain('GOAL')
  }, 30_000)

  it('keeps the frame but no ledger for a baseline step', async () => {
    const executor = new FixtureExecutor((d) => renderToDataUrl(d))
    const provider = new MockProvider(() => executor.currentTask?.script ?? [], 1)
    const result = await runBaseline({ task, executor, provider, models, maxSteps: 1 })

    expect(result.steps[0]?.frame?.startsWith('data:image/png;base64,')).toBe(true)
    expect(result.steps[0]?.ledger).toBeUndefined()
  }, 30_000)

  it('marks a repair step as retried', async () => {
    const executor = new FixtureExecutor((d) => renderToDataUrl(d))
    const provider: Provider = {
      id: 'openrouter',
      label: 'fake',
      complete: async (_model, opts) => {
        if (opts.system.includes('You are an independent verifier')) {
          return { text: 'FAIL goal :: the goal is not met\n', usage: { input: 1, output: 1, cached: 0 } }
        }
        if (opts.system.includes('You plan a computer-use task')) {
          return { text: 'ITEM B2 :: North 4120 is in B2\n', usage: { input: 1, output: 1, cached: 0 } }
        }
        return { text: 'done "finished"\n', usage: { input: 1, output: 1, cached: 0 } }
      },
      decide: async () => 'ask the user'
    }

    const result = await runTask({ task, executor, provider, models, mode: 'harness', maxSteps: 1 })

    expect(result.steps).toHaveLength(2)
    expect(result.steps[0]?.retried).toBeUndefined()
    expect(result.steps[1]?.retried).toBe(true)
    expect(result.steps[1]?.prefixHash).toBe('repair')
    expect(result.steps[1]?.frame?.startsWith('data:image/png;base64,')).toBe(true)
  }, 60_000)
})
