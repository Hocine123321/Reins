import { describe, expect, it } from 'vitest'
import { runTask } from '../src/agent/runtime'
import type { CompleteOptions, Provider } from '../src/providers'
import type { Command, Executor, ExecutorCapability, Screenshot, StepRecord } from '../src/shared/types'
import type { Task } from '../src/tasks/tasks'
import { REVIEW_PAUSE_MS } from '../src/product/safety'
import { withoutPixels } from '../src/product/store'
import type { Mission } from '../src/product/mission'
import {
  parseOsworldTasks,
  renderBenchmarkMarkdown,
  summariseBenchmark,
  type BenchmarkRow
} from '../src/product/osworld'
import { desktopElements, mapRole, parseRawElements } from '../src/main/executors/elements'

const models = { worker: 'mock', verifier: 'mock', decider: 'mock' }

const task: Task = {
  id: 'skydive',
  title: 'skydive',
  category: 'long-horizon',
  goal: 'do the thing',
  constraints: [],
  script: [],
  check: () => ({ pass: true, evidence: 'ok' })
}

interface FakeState {
  verbs: Command[]
  screenshots: number
  idleCalls: number
}

function fakeExecutor(
  overrides: Partial<Executor> & {
    screenshot?: () => Promise<Screenshot>
    act?: (cmd: Command) => Promise<{ ok: boolean; note: string; frameId: number }>
    idleMs?: () => Promise<number | null>
  } = {}
): Executor & { state: FakeState } {
  const state: FakeState = { verbs: [], screenshots: 0, idleCalls: 0 }
  let n = 0
  const base: Executor = {
    id: 'fake',
    label: 'fake desktop',
    capability: async (): Promise<ExecutorCapability> => ({
      kind: 'macos',
      capture: 'fake',
      input: 'fake',
      checks: [],
      problems: []
    }),
    reset: async () => undefined,
    screenshot: async (): Promise<Screenshot> => {
      state.screenshots += 1
      return { dataUrl: 'frame-a', width: 10, height: 10, frameId: state.screenshots, at: Date.now() }
    },
    elements: async () => [],
    act: async (cmd: Command) => {
      state.verbs.push(cmd)
      n += 1
      return { ok: true, note: cmd.verb === 'release' ? 'released held keys' : `did ${cmd.verb} ${n}`, frameId: 0 }
    },
    snapshot: async () => ({}),
    describe: async () => '',
    stats: async () => ({ noChangeClicks: 0, interrupts: 0 })
  }
  const merged = { ...base, ...overrides } as Executor & { state: FakeState }
  merged.state = state
  if (overrides.act) {
    const custom = overrides.act
    merged.act = async (cmd: Command) => {
      state.verbs.push(cmd)
      return custom(cmd)
    }
  }
  if (overrides.idleMs) {
    const idle = overrides.idleMs
    merged.idleMs = async () => {
      state.idleCalls += 1
      return idle()
    }
  }
  return merged
}

function scripted(
  texts: string[],
  options: { id?: Provider['id']; onCall?: (opts: CompleteOptions) => void } = {}
): Provider {
  let index = 0
  return {
    id: options.id ?? 'mock',
    label: 'scripted',
    complete: async (_model, opts) => {
      options.onCall?.(opts)
      const text = texts[Math.min(index, texts.length - 1)] ?? ''
      index += 1
      return { text, usage: { input: 1, output: 1, cached: 0 } }
    },
    decide: async () => 'ask the user'
  }
}

describe('the change gate', () => {
  it('waits on an unchanged screen, counts skipped ticks and proceeds when it changes', async () => {
    let calls = 0
    const executor = fakeExecutor({
      screenshot: async () => {
        calls += 1
        return {
          dataUrl: calls >= 4 ? 'frame-b' : 'frame-a',
          width: 10,
          height: 10,
          frameId: calls,
          at: Date.now()
        }
      }
    })

    const result = await runTask({
      task,
      executor,
      provider: scripted(['', 'done "ok"\n']),
      models,
      mode: 'harness',
      maxSteps: 2,
      changeGate: { waitMs: 200, pollMs: 5 }
    })

    expect(result.steps[0]?.gateSkipped).toBeUndefined()
    expect(result.steps[1]?.gateSkipped).toBe(2)
    expect(calls).toBe(4)
  }, 10_000)
})

describe('stopping between commands', () => {
  it('stops input within the frame and releases held keys', async () => {
    let stop = false
    const executor = fakeExecutor({
      act: async (cmd: Command) => {
        if (cmd.verb === 'key') stop = true
        return {
          ok: true,
          note: cmd.verb === 'release' ? 'released held keys' : `did ${cmd.verb}`,
          frameId: 0
        }
      }
    })

    const result = await runTask({
      task,
      executor,
      provider: scripted(['key ctrl+c\nclick 1 2\n']),
      models,
      mode: 'harness',
      maxSteps: 2,
      shouldStop: () => stop
    })

    const verbs = executor.state.verbs.map((cmd) => cmd.verb)
    expect(verbs).toEqual(['key', 'release'])
    expect(verbs).not.toContain('click')
    const notes = result.steps[0]?.results.map((r) => r.note) ?? []
    expect(notes).toContain('released held keys')
  }, 10_000)
})

describe('guide mode', () => {
  it('annotates without acting, records device verbs as not acted and skips verification', async () => {
    const annotations: string[] = []
    const users: string[] = []
    const executor = fakeExecutor()
    const result = await runTask({
      task,
      executor,
      provider: scripted(['point 10 20\ncircle 30 40 12\nclick 5 5\ndone "shown"\n'], {
        onCall: (opts) => users.push(opts.user)
      }),
      models,
      mode: 'harness',
      guide: true,
      onAnnotate: (cmd) => annotations.push(cmd.verb),
      maxSteps: 2
    })

    expect(annotations).toEqual(['point', 'circle'])
    expect(executor.state.verbs).toEqual([])
    const step = result.steps[0] as StepRecord
    expect(step.commands).toEqual(['point 10 20', 'circle 30 40 12', 'click 5 5', 'done "shown"'])
    expect(step.results[2]?.ok).toBe(false)
    expect(step.results[2]?.note).toMatch(/guide mode/)
    expect(users[0]).toContain('GUIDE MODE')
    expect(result.verifierEvidence.join(' ')).toMatch(/guide mode/)
  }, 10_000)
})

describe('human input outranks the agent', () => {
  it('waits for a quiet period after the user’s input before acting', async () => {
    const idles = [0, 5, 1000, 1000, 1000]
    let idleIndex = 0
    const executor = fakeExecutor({
      idleMs: async () => idles[Math.min(idleIndex++, idles.length - 1)] ?? 1000
    })

    await runTask({
      task,
      executor,
      provider: scripted(['click 5 5\n', 'done "ok"\n']),
      models,
      mode: 'harness',
      maxSteps: 2,
      quietMs: 20
    })

    expect(executor.state.verbs[0]?.verb).toBe('click')
    expect(executor.state.idleCalls).toBeGreaterThanOrEqual(3)
  }, 10_000)
})

describe('privacy', () => {
  it('drops frames and the verifier frame from a mission without touching the rest', () => {
    const mission = {
      id: 'm-1',
      goal: 'save the report',
      createdAt: 1,
      status: 'done',
      ledger: { goal: 'save the report', items: [], constraints: [], facts: [], questions: [], pending: [], verifications: [] },
      steps: [
        {
          index: 0,
          frameId: 1,
          frame: 'data:image/png;base64,AAAA',
          commands: ['click 1 2'],
          results: [],
          latencyMs: 5,
          usage: { input: 1, output: 1, cached: 0 },
          prefixStable: true,
          prefixHash: 'abc'
        }
      ],
      models,
      verifierFrame: 'data:image/png;base64,BBBB',
      screenSummary: 'app: sheet',
      usage: { input: 1, output: 1, cached: 0 },
      durationMs: 10
    } as unknown as Mission

    const saved = withoutPixels(mission)
    expect(JSON.stringify(saved)).not.toContain('data:image')
    expect(saved.screenSummary).toBe('app: sheet')
    expect(saved.steps[0]?.commands).toEqual(['click 1 2'])
    expect(saved.steps[0]?.frame).toBeUndefined()
    expect(saved.verifierFrame).toBeUndefined()
    // The original keeps its frames for in-session replay.
    expect(mission.steps[0]?.frame).toContain('data:image')
  })

  it('leaves a review pause long enough to react to, and short enough to be a pause', () => {
    expect(REVIEW_PAUSE_MS).toBeGreaterThanOrEqual(3000)
    expect(REVIEW_PAUSE_MS).toBeLessThanOrEqual(10_000)
  })
})

describe('element grounding', () => {
  it('maps platform roles into the DSL role set', () => {
    expect(mapRole('Button')).toBe('button')
    expect(mapRole('AXButton')).toBe('button')
    expect(mapRole('Edit')).toBe('field')
    expect(mapRole('AXTextField')).toBe('field')
    expect(mapRole('CheckBox')).toBe('toggle')
    expect(mapRole('TabItem')).toBe('tab')
    expect(mapRole('DataItem')).toBe('cell')
    expect(mapRole('ListItem')).toBe('row')
    expect(mapRole('AXStaticText')).toBe('label')
  })

  it('reads raw controls, places them and gives them stable ids', () => {
    const raw = parseRawElements([
      { role: 'button', name: 'Save', x: 100, y: 200, w: 80, h: 30 },
      { role: 'button', name: '', x: 1, y: 2, w: 3, h: 4 },
      { role: 'field', name: 'bad', x: 'no', y: 2, w: 3, h: 4 },
      null
    ])
    expect(raw).toHaveLength(2)
    const elements = desktopElements(raw, (r) => ({ x: r.x - 50, y: r.y - 100, w: r.w, h: r.h }))
    expect(elements).toEqual([
      {
        id: 'e1',
        app: 'desktop',
        role: 'button',
        name: 'Save',
        rect: { x: 50, y: 100, w: 80, h: 30 }
      }
    ])
  })
})

describe('the OSWorld adapter', () => {
  it('reads one task or an array, and ignores entries without an instruction', () => {
    const one = parseOsworldTasks(
      JSON.stringify({ id: 'osw-1', instruction: 'turn off notifications', evaluator: { func: 'check' } })
    )
    expect(one).toEqual([
      { id: 'osw-1', instruction: 'turn off notifications', evaluator: { func: 'check' } }
    ])

    const many = parseOsworldTasks(
      JSON.stringify([
        { id: 'a', instruction: 'first' },
        { id: 'b', instruction: '   ' },
        { instruction: 'no id here' }
      ])
    )
    expect(many.map((t) => t.id)).toEqual(['a', 'task-3'])
    expect(many[1]?.instruction).toBe('no id here')
  })

  it('reports completion, task time, step latency and cost per interactive hour', () => {
    const rows: BenchmarkRow[] = [
      {
        taskId: 'a',
        passed: true,
        durationMs: 1000,
        cost: 0.1,
        steps: 2,
        latenciesMs: [100, 300],
        gateSkips: 4,
        evaluator: 'OSWorld evaluator passed'
      },
      {
        taskId: 'b',
        passed: false,
        durationMs: 3000,
        cost: 0.2,
        steps: 1,
        latenciesMs: [1000],
        gateSkips: 0,
        evaluator: 'OSWorld evaluator failed'
      }
    ]
    const summary = summariseBenchmark(rows)
    expect(summary.rate).toBe(0.5)
    expect(summary.medianDurationMs).toBe(2000)
    expect(summary.p50LatencyMs).toBe(300)
    expect(summary.p95LatencyMs).toBe(1000)
    expect(summary.interactiveMs).toBe(4000)
    expect(summary.costPerHour).toBeCloseTo(0.3 / (4000 / 3_600_000), 6)

    const report = renderBenchmarkMarkdown(summary, rows, {
      provider: 'OpenRouter',
      executor: 'Linux X11 desktop',
      models,
      runAt: 0
    })
    expect(report).toContain('50% (1/2)')
    expect(report).toContain('2.0 s')
    expect(report).toContain('300 ms')
    expect(report).toContain('1000 ms')
    expect(report).toContain('$270.00')
    expect(report).toContain('| a | yes |')
  })
})
