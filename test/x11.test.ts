import { describe, expect, it } from 'vitest'
import { TASKS } from '../src/tasks/tasks'
import { MockProvider } from '../src/providers/mock'
import { FixtureExecutor } from '../src/main/executors/fixture'
import { LinuxX11Executor } from '../src/main/executors/linux-x11'
import { renderToDataUrl } from '../src/renderer/fixture/renderNode'
import { runTask } from '../src/agent/runtime'
import { scoreTask } from '../src/agent/score'
import type {
  ActResult,
  Command,
  Element,
  Executor,
  ExecutorCapability,
  Screenshot
} from '../src/shared/types'

const models = { worker: 'mock', verifier: 'mock', decider: 'mock' }

/**
 * Stands in for the X11 backend where there is no X server: each frame is an
 * empty picture, there is no element tree, and the snapshot is the real
 * desktop's shape — not the fixture's.
 */
class FakeX11Executor implements Executor {
  readonly id = 'x11'
  readonly label = 'fake X11 desktop'

  private frame = 0
  readonly acted: string[] = []

  async capability(): Promise<ExecutorCapability> {
    return {
      kind: 'x11',
      capture: 'import (X11 root window)',
      input: 'xdotool (XTest)',
      checks: [],
      problems: []
    }
  }

  async reset(): Promise<void> {}

  async screenshot(): Promise<Screenshot> {
    this.frame += 1
    return {
      // A real desktop's frames differ between captures; the runtime retries a
      // step whose frame did not change, so the fake must change too.
      dataUrl: `data:image/png;base64,${this.frame}`,
      width: 1280,
      height: 800,
      frameId: this.frame,
      at: Date.now()
    }
  }

  async elements(): Promise<Element[]> {
    return []
  }

  async act(cmd: Command): Promise<ActResult> {
    this.acted.push(cmd.verb)
    return { ok: true, note: `xdotool ${cmd.verb}`, frameId: this.frame }
  }

  async snapshot(): Promise<unknown> {
    return { kind: 'x11', describe: '' }
  }

  async describe(): Promise<string> {
    return ''
  }

  async stats(): Promise<{ noChangeClicks: number; interrupts: number }> {
    return { noChangeClicks: 0, interrupts: 0 }
  }
}

describe('a run on a real desktop', () => {
  it('records the same step telemetry as the fixture', async () => {
    const executor = new FakeX11Executor()
    const script = ['click 640 400', 'done "clicked the button"']
    const provider = new MockProvider(() => script, 1)
    const task = TASKS.find((t) => t.id === 'T01')!
    const frames: number[] = []

    const result = await runTask({
      task,
      executor,
      provider,
      models,
      mode: 'harness',
      maxSteps: 4,
      // The fake frame changes each capture, so neither the change gate nor the
      // unchanged-screen retry holds the second step.
      changeGate: { waitMs: 0 },
      onShot: (shot) => frames.push(shot.frameId)
    })

    // Same shape as a fixture step: the command, its result, the frame it came
    // from — and every frame is streamed out for the Lab preview.
    expect(result.steps).toHaveLength(2)
    expect(result.steps[0]?.commands).toEqual(['click 640 400'])
    expect(result.steps[0]?.results[0]?.ok).toBe(true)
    expect(result.steps[0]?.frameId).toBe(1)
    expect(frames).toEqual([1, 2, 3])
    expect(executor.acted).toEqual(['click', 'done'])
  }, 30_000)

  it('says "not scored" when the predicate cannot read a real snapshot', () => {
    const task = TASKS.find((t) => t.id === 'T01')!
    const check = scoreTask(task, { kind: 'x11', describe: '' })
    expect(check.pass).toBe(false)
    expect(check.evidence).toMatch(/not scored/)
  })

  it('keeps the predicate verdict for a fixture snapshot', async () => {
    const executor = new FixtureExecutor((d) => renderToDataUrl(d))
    const task = TASKS.find((t) => t.id === 'T01')!
    await executor.reset(task.id)
    const check = scoreTask(task, await executor.snapshot())
    expect(check.pass).toBe(false)
    expect(check.evidence).not.toMatch(/not scored/)
    expect(check.evidence).toMatch(/expected 4120/)
  })

  it('refuses with a plain-language reason when an X11 prerequisite is missing', async () => {
    const executor = new LinuxX11Executor()
    const saved = process.env.PATH
    process.env.PATH = '/nonexistent-reins'
    try {
      const capability = await executor.capability()
      expect(capability.kind).toBe('unavailable')
      expect(capability.problems.length).toBeGreaterThan(0)
      expect(capability.checks.some((c) => !c.ok)).toBe(true)
      expect(capability.checks.every((c) => c.detail.length > 0)).toBe(true)
    } finally {
      if (saved === undefined) delete process.env.PATH
      else process.env.PATH = saved
    }
  }, 30_000)
})
