import { describe, expect, it } from 'vitest'
import { TASKS } from '../src/tasks/tasks'
import { FixtureExecutor } from '../src/main/executors/fixture'
import { renderToDataUrl } from '../src/renderer/fixture/renderNode'
import { runTask } from '../src/agent/runtime'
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

/** A desktop with no description and a frame — the shape of the real X11 desktop. */
class BlindExecutor implements Executor {
  readonly id = 'blind'
  readonly label = 'blind desktop'
  private frame = 0

  async capability(): Promise<ExecutorCapability> {
    return { kind: 'x11', capture: 'a frame', input: 'xdotool', checks: [], problems: [] }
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

function capturing(): { provider: Provider; verifierCalls: CompleteOptions[] } {
  const verifierCalls: CompleteOptions[] = []
  const provider: Provider = {
    id: 'openrouter',
    label: 'capture',
    complete: async (_model, opts) => {
      if (opts.system.includes('You are an independent verifier')) {
        verifierCalls.push(opts)
        return { text: 'PASS goal :: the screen shows it\n', usage: { input: 1, output: 1, cached: 0 } }
      }
      if (opts.system.includes('You plan a computer-use task')) {
        return { text: 'ITEM goal :: the goal is met\n', usage: { input: 1, output: 1, cached: 0 } }
      }
      return { text: 'done "x"\n', usage: { input: 1, output: 1, cached: 0 } }
    },
    decide: async () => 'ask the user'
  }
  return { provider, verifierCalls }
}

describe('the verifier’s frame', () => {
  it('is sent with the verifier call when there is no description', async () => {
    const { provider, verifierCalls } = capturing()
    const result = await runTask({
      task,
      executor: new BlindExecutor(),
      provider,
      models,
      mode: 'harness',
      maxSteps: 1
    })

    expect(verifierCalls).toHaveLength(1)
    expect(verifierCalls[0]?.image).toBe(FRAME)
    expect(verifierCalls[0]?.user).toContain('attached screenshot')
    expect(result.verifierFrame).toBe(FRAME)
  }, 30_000)

  it('is not sent when the description already describes the screen', async () => {
    const { provider, verifierCalls } = capturing()
    const executor = new FixtureExecutor((d) => renderToDataUrl(d))
    const result = await runTask({ task, executor, provider, models, mode: 'harness', maxSteps: 1 })

    expect(verifierCalls).toHaveLength(1)
    expect(verifierCalls[0]?.image).toBeUndefined()
    expect(result.verifierFrame).toBeUndefined()
  }, 30_000)
})
