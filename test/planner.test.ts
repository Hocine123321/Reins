import { describe, expect, it } from 'vitest'
import { TASKS } from '../src/tasks/tasks'
import { FixtureExecutor } from '../src/main/executors/fixture'
import { MockProvider } from '../src/providers/mock'
import { renderToDataUrl } from '../src/renderer/fixture/renderNode'
import { runTask } from '../src/agent/runtime'
import { diffPlan, parsePlan } from '../src/shared/plan'
import type { Ledger } from '../src/shared/ledger'
import type { RunResult } from '../src/shared/types'
import type { Provider } from '../src/providers'

const models = { worker: 'mock', verifier: 'mock', decider: 'mock' }
const task = TASKS.find((t) => t.id === 'T01')!

const PLANNER_INTRO = 'You plan a computer-use task'

/**
 * A provider with a real id so the harness's non-mock paths run: the planner
 * call answers with `plan`, and the verifier call answers with a PASS line.
 */
function providerReturning(plan: string | Error): Provider {
  return {
    id: 'openrouter',
    label: 'fake openrouter',
    complete: async (_model, opts) => {
      if (opts.system.includes(PLANNER_INTRO)) {
        if (plan instanceof Error) throw plan
        return { text: plan, usage: { input: 12, output: 4, cached: 0 } }
      }
      return { text: 'PASS goal :: verified from the goal\n', usage: { input: 2, output: 2, cached: 0 } }
    },
    decide: async () => 'ask the user'
  }
}

async function runWith(provider: Provider): Promise<{ ledger: Ledger; result: RunResult }> {
  const executor = new FixtureExecutor((d) => renderToDataUrl(d))
  let latest: Ledger | null = null
  const result = await runTask({
    task,
    executor,
    provider,
    models,
    mode: 'harness',
    maxSteps: 1,
    onLedger: (l) => {
      latest = l
    }
  })
  return { ledger: latest as unknown as Ledger, result }
}

describe('the planner', () => {
  it('parses ITEM lines and ignores prose', () => {
    const items = parsePlan(
      [
        'Here is what must become true:',
        'ITEM B2 :: North 4120 is in B2',
        'ITEM B3 :: South 2890 is in B3',
        '- ITEM B4 :: East 3410 is in B4',
        'that is all.'
      ].join('\n')
    )
    expect(items.map((i) => i.id)).toEqual(['B2', 'B3', 'B4'])
    expect(items[0]?.label).toBe('North 4120 is in B2')
  })

  it('reports what the planner missed and what it added', () => {
    const diff = diffPlan(
      [
        { id: 'B2', label: 'North' },
        { id: 'B3', label: 'South' }
      ],
      [
        { id: 'B2', label: 'North' },
        { id: 'total', label: 'B6 holds the total' }
      ]
    )
    expect(diff.missed).toEqual(['B3'])
    expect(diff.extra).toEqual(['total'])
  })

  it('seeds the ledger from the planner and shows the diff against the task', async () => {
    const provider = providerReturning(
      [
        'ITEM B2 :: North 4120 is in B2',
        'ITEM B3 :: South 2890 is in B3',
        'ITEM total :: B6 holds the total'
      ].join('\n')
    )
    const { ledger, result } = await runWith(provider)

    expect(ledger.items.map((i) => i.id)).toEqual(['B2', 'B3', 'total'])
    expect(result.plan?.source).toBe('planner')
    expect(result.plan?.produced.map((i) => i.id)).toEqual(['B2', 'B3', 'total'])
    expect(result.plan?.missed).toEqual(['B4', 'B5'])
    expect(result.plan?.extra).toEqual(['total'])
    // The planner's own tokens are counted on the run.
    expect(result.usage.input).toBeGreaterThanOrEqual(12)
  }, 30_000)

  it('falls back to the task’s items when the planner returns nothing', async () => {
    const provider = providerReturning('I could not think of anything for this one.')
    const { ledger, result } = await runWith(provider)

    expect(ledger.items.map((i) => i.id)).toEqual(['B2', 'B3', 'B4', 'B5'])
    expect(result.plan?.source).toBe('task')
    expect(result.plan?.produced).toEqual([])
    expect(result.plan?.note).toMatch(/no parsable item/)
  }, 30_000)

  it('falls back with the reason when the planner call fails', async () => {
    const provider = providerReturning(new Error('402 payment required'))
    const { ledger, result } = await runWith(provider)

    expect(ledger.items.map((i) => i.id)).toEqual(['B2', 'B3', 'B4', 'B5'])
    expect(result.plan?.source).toBe('task')
    expect(result.plan?.note).toMatch(/planner call failed/)
    expect(result.plan?.note).toMatch(/402 payment required/)
  }, 30_000)

  it('replays the task’s own items in mock mode, and says so', async () => {
    const executor = new FixtureExecutor((d) => renderToDataUrl(d))
    const provider = new MockProvider(() => executor.currentTask?.script ?? [], 1)

    const result = await runTask({ task, executor, provider, models, mode: 'harness', maxSteps: 1 })

    expect(result.plan?.source).toBe('task')
    expect(result.plan?.note).toMatch(/mock brain/)
  }, 30_000)
})
