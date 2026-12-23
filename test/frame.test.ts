import { describe, expect, it } from 'vitest'
import { TASKS } from '../src/tasks/tasks'
import { FixtureExecutor } from '../src/main/executors/fixture'
import { renderToDataUrl } from '../src/renderer/fixture/renderNode'
import { runTask } from '../src/agent/runtime'
import { runBaseline } from '../src/agent/baseline'
import type { CompleteOptions, Provider } from '../src/providers'
import type {
  ActResult,
  Command,
  Element,
  Executor,
  ExecutorCapability,
  Screenshot
} from '../src/shared/types'

const models = { worker: 'mock', verifier: 'mock', decider: 'mock' }
const task = TASKS.find((t) => t.id === 'T01')!
const FRAME = 'data:image/png;base64,iVBORw0KGgo='

/** A desktop with no element tree and a frame — the shape of the real X11 desktop. */
class BlindExecutor implements Executor {
  readonly id = 'blind'
  readonly label = 'blind desktop'
  private frame = 0

  async capability(): Promise<ExecutorCapability> {
    return {
      kind: 'x11',
      capture: 'a frame',
      input: 'xdotool',
      checks: [],
      problems: []
    }
  }

  async reset(): Promise<void> {}

  async screenshot(): Promise<Screenshot> {
    this.frame += 1
    return { dataUrl: FRAME, width: 100, height: 100, frameId: this.frame, at: Date.now() }
  }

  async elements(): Promise<Element[]> {
    return []
  }

  async act(cmd: Command): Promise<ActResult> {
    return { ok: true, note: `acted ${cmd.verb}`, frameId: this.frame }
  }

  async snapshot(): Promise<unknown> {
    return { kind: 'x11' }
  }

  async describe(): Promise<string> {
    return ''
  }

  async stats(): Promise<{ noChangeClicks: number; interrupts: number }> {
    return { noChangeClicks: 0, interrupts: 0 }
  }
}

function capturing(): { provider: Provider; seen: CompleteOptions[] } {
  const seen: CompleteOptions[] = []
  const provider: Provider = {
    id: 'mock',
    label: 'capture',
    complete: async (_model, opts) => {
      seen.push(opts)
      return { text: 'done "x"\n', usage: { input: 0, output: 1, cached: 0 } }
    },
    decide: async () => 'ask the user'
  }
  return { provider, seen }
}

describe('the frame', () => {
  it('is sent to the worker on a desktop with no element tree', async () => {
    const { provider, seen } = capturing()
    await runTask({ task, executor: new BlindExecutor(), provider, models, mode: 'harness', maxSteps: 1 })

    expect(seen).toHaveLength(1)
    expect(seen[0]?.image).toBe(FRAME)
  }, 30_000)

  it('is sent to the naive loop too', async () => {
    const { provider, seen } = capturing()
    await runBaseline({ task, executor: new BlindExecutor(), provider, models, maxSteps: 1 })

    expect(seen).toHaveLength(1)
    expect(seen[0]?.image).toBe(FRAME)
  }, 30_000)

  it('is not sent when the element list already describes the screen', async () => {
    const { provider, seen } = capturing()
    const executor = new FixtureExecutor((d) => renderToDataUrl(d))
    await runTask({ task, executor, provider, models, mode: 'harness', maxSteps: 1 })

    expect(seen).toHaveLength(1)
    expect(seen[0]?.image).toBeUndefined()
  }, 30_000)
})
