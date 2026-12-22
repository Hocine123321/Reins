import { describe, expect, it } from 'vitest'
import { TASKS } from '../src/tasks/tasks'
import { FixtureExecutor } from '../src/main/executors/fixture'
import { MockProvider } from '../src/providers/mock'
import { renderToDataUrl } from '../src/renderer/fixture/renderNode'
import { runTask } from '../src/agent/runtime'
import type { Ledger } from '../src/shared/ledger'

const models = { worker: 'mock', verifier: 'mock', decider: 'mock' }

function makePair(): { executor: FixtureExecutor; provider: MockProvider } {
  const executor = new FixtureExecutor((d) => renderToDataUrl(d))
  const provider = new MockProvider(() => executor.currentTask?.script ?? [], 1)
  return { executor, provider }
}

describe('the ledger in a real run', () => {
  it('seeds items from the task', async () => {
    const { executor, provider } = makePair()
    const task = TASKS.find((t) => t.id === 'T01')!
    let latest: Ledger | null = null
    await runTask({
      task,
      executor,
      provider,
      models,
      mode: 'harness',
      maxSteps: 30,
      onLedger: (l) => {
        latest = l
      }
    })
    expect(latest).not.toBeNull()
    // The multi-item mechanism only means anything if the items exist.
    expect((latest as unknown as Ledger).items).toHaveLength(4)
    expect((latest as unknown as Ledger).items.map((i) => i.id)).toEqual(['B2', 'B3', 'B4', 'B5'])
  }, 30_000)

  it('marks an item done from the action that did it, not from a claim', async () => {
    const { executor, provider } = makePair()
    const task = TASKS.find((t) => t.id === 'T01')!
    let latest: Ledger | null = null
    await runTask({
      task,
      executor,
      provider,
      models,
      mode: 'harness',
      maxSteps: 30,
      onLedger: (l) => {
        latest = l
      }
    })
    const ledger = latest as unknown as Ledger
    expect(ledger.items.every((i) => i.status === 'done')).toBe(true)
    // Evidence must cite the frame it came from.
    expect(ledger.items[0]?.evidence.join(' ')).toMatch(/frame \d+/)
  }, 30_000)

  it('gives a task with no declared items a single goal item', async () => {
    const { executor, provider } = makePair()
    const task = TASKS.find((t) => t.id === 'T06')!
    let latest: Ledger | null = null
    await runTask({
      task,
      executor,
      provider,
      models,
      mode: 'harness',
      maxSteps: 30,
      onLedger: (l) => {
        latest = l
      }
    })
    const ledger = latest as unknown as Ledger
    expect(ledger.items).toHaveLength(1)
    expect(ledger.items[0]?.id).toBe('goal')
  }, 30_000)

  it('never lets a failed action mark an item done', async () => {
    const { executor } = makePair()
    const task = TASKS.find((t) => t.id === 'T01')!
    // A worker that clicks into empty space cannot satisfy an item.
    const useless = {
      id: 'mock' as const,
      label: 'useless',
      complete: async () => ({ text: 'click 5 795\n', usage: { input: 0, output: 1, cached: 0 } }),
      decide: async () => 'ask the user'
    }
    let latest: Ledger | null = null
    await runTask({
      task,
      executor,
      provider: useless,
      models,
      mode: 'harness',
      maxSteps: 3,
      onLedger: (l) => {
        latest = l
      }
    })
    const ledger = latest as unknown as Ledger
    expect(ledger.items.every((i) => i.status !== 'done')).toBe(true)
  }, 30_000)
})
