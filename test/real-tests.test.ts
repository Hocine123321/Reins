import { describe, expect, it } from 'vitest'
import {
  REAL_TESTS,
  realTestInfos,
  runRealTests,
  type PadReader,
  type PadState,
  type RealTestEvent
} from '../src/product/real-tests'
import type { Annotation, Command, Executor, ExecutorCapability, Screenshot } from '../src/shared/types'
import type { CompleteOptions, Provider } from '../src/providers'
import { clearLogs, recentLogs } from '../src/shared/log'

const models = { worker: 'mock', verifier: 'mock', decider: 'mock' }

function padState(overrides: Partial<PadState> = {}): PadState {
  return {
    notes: '',
    search: '',
    searchSubmitted: null,
    enterCount: 0,
    clicks: 0,
    transcript: false,
    priority: 'Low',
    timerStarted: false,
    timerFinished: false,
    finishVisible: false,
    name: '',
    submitted: null,
    ...overrides
  }
}

function testDef(id: string): (typeof REAL_TESTS)[number] {
  const found = REAL_TESTS.find((entry) => entry.id === id)
  if (found === undefined) throw new Error(`missing test ${id}`)
  return found
}

const point: Annotation = { verb: 'point', x: 10, y: 10 }
const circle: Annotation = { verb: 'circle', x: 20, y: 20, r: 30 }

describe('the real-world test checks', () => {
  it('decides each test from the pad state, not from a model claim', () => {
    expect(testDef('click-button').verify(padState({ clicks: 1 }), []).pass).toBe(true)
    expect(testDef('click-button').verify(padState({ clicks: 0 }), []).pass).toBe(false)
    expect(testDef('click-button').verify(padState({ clicks: 2 }), []).pass).toBe(false)

    expect(testDef('type-text').verify(padState({ notes: 'reins-e2e-4821' }), []).pass).toBe(true)
    expect(testDef('type-text').verify(padState({ notes: 'reins-e2e-482' }), []).pass).toBe(false)

    expect(
      testDef('search-enter').verify(
        padState({ searchSubmitted: 'quarterly report', enterCount: 1 }),
        []
      ).pass
    ).toBe(true)
    expect(
      testDef('search-enter').verify(
        padState({ searchSubmitted: 'quarterly report', enterCount: 0 }),
        []
      ).pass
    ).toBe(false)

    expect(testDef('toggle-switch').verify(padState({ transcript: true }), []).pass).toBe(true)
    expect(testDef('toggle-switch').verify(padState({ transcript: false }), []).pass).toBe(false)

    expect(testDef('pick-option').verify(padState({ priority: 'High' }), []).pass).toBe(true)
    expect(testDef('pick-option').verify(padState({ priority: 'Low' }), []).pass).toBe(false)

    expect(
      testDef('delayed-button').verify(
        padState({ timerStarted: true, timerFinished: true, finishVisible: false }),
        []
      ).pass
    ).toBe(true)
    expect(
      testDef('delayed-button').verify(padState({ timerStarted: true, timerFinished: false }), [])
        .pass
    ).toBe(false)

    expect(
      testDef('submit-form').verify(padState({ submitted: { name: 'Reins Test' } }), []).pass
    ).toBe(true)
    expect(
      testDef('submit-form').verify(padState({ submitted: { name: 'Someone Else' } }), []).pass
    ).toBe(false)
    expect(testDef('submit-form').verify(padState({ submitted: null }), []).pass).toBe(false)
  })

  it('needs guide annotations and no click in the guide test', () => {
    const guide = testDef('guide-annotate')
    expect(guide.guide).toBe(true)
    expect(guide.verify(padState(), [point, circle]).pass).toBe(true)
    expect(guide.verify(padState(), [point]).pass).toBe(false)
    expect(guide.verify(padState({ clicks: 1 }), [point, circle]).pass).toBe(false)
    expect(guide.verify(padState({ notes: 'typed' }), [point, circle]).pass).toBe(false)
  })

  it('lists its metadata without the verify functions', () => {
    const infos = realTestInfos()
    expect(infos.length).toBe(REAL_TESTS.length)
    expect(infos.every((info) => !('verify' in info))).toBe(true)
    expect(infos.find((info) => info.id === 'guide-annotate')?.guide).toBe(true)
    expect(infos.find((info) => info.id === 'click-button')?.guide).toBe(false)
  })
})

class FakePad implements PadReader {
  stateValue: PadState = padState()
  focused = 0
  resets = 0

  async focus(): Promise<void> {
    this.focused += 1
  }

  async reset(): Promise<void> {
    this.resets += 1
    this.stateValue = padState()
  }

  async state(): Promise<PadState> {
    return this.stateValue
  }
}

function fakeExecutor(pad: FakePad): Executor {
  const capability = async (): Promise<ExecutorCapability> => ({
    kind: 'x11',
    capture: 'fake',
    input: 'fake',
    checks: [],
    problems: []
  })
  const shot = async (): Promise<Screenshot> => ({
    dataUrl: 'data:image/png;base64,AAAA',
    width: 100,
    height: 100,
    frameId: 1,
    at: Date.now()
  })
  return {
    id: 'fake',
    label: 'fake pad desktop',
    capability,
    reset: async () => undefined,
    screenshot: shot,
    elements: async () => [],
    act: async (cmd: Command) => {
      if (cmd.verb === 'click') pad.stateValue = { ...pad.stateValue, clicks: pad.stateValue.clicks + 1 }
      if (cmd.verb === 'type') pad.stateValue = { ...pad.stateValue, notes: pad.stateValue.notes + cmd.text }
      return { ok: true, note: `did ${cmd.verb}`, frameId: 1 }
    },
    snapshot: async () => ({}),
    describe: async () => '',
    stats: async () => ({ noChangeClicks: 0, interrupts: 0 })
  }
}

function scripted(text: string): Provider {
  return {
    id: 'mock',
    label: 'scripted',
    complete: async (_model: string, _opts: CompleteOptions) => ({
      text,
      usage: { input: 1, output: 1, cached: 0 }
    }),
    decide: async () => 'ask the user'
  }
}

describe('running the real-world tests', () => {
  it('runs a test, checks the pad state and reports pass with events and logs', async () => {
    clearLogs()
    const pad = new FakePad()
    const events: RealTestEvent[] = []
    const run = await runRealTests({
      choice: {
        engine: 'openrouter',
        apiKey: 'test',
        localUrl: '',
        fallback: false,
        models,
        localModels: models,
        localVision: true
      },
      models,
      provider: scripted('click 10 10\ndone "clicked"\n'),
      executor: fakeExecutor(pad),
      pad,
      ids: ['click-button'],
      onEvent: (event) => events.push(event)
    })

    expect(run.total).toBe(1)
    expect(run.passed).toBe(1)
    expect(run.results[0]?.pass).toBe(true)
    expect(run.results[0]?.evidence).toBe('clicks = 1 (expected 1)')
    expect(run.results[0]?.steps).toBeGreaterThan(0)
    expect(pad.focused).toBe(1)
    expect(pad.resets).toBe(1)
    expect(events.map((event) => event.type)).toContain('started')
    expect(events.map((event) => event.type)).toContain('test-done')
    expect(events.map((event) => event.type)).toContain('finished')
    expect(recentLogs(200).some((entry) => entry.message.includes('test click-button — PASS'))).toBe(
      true
    )
  }, 20_000)

  it('fails a test when the pad state says the goal was not met', async () => {
    clearLogs()
    const pad = new FakePad()
    const run = await runRealTests({
      choice: {
        engine: 'openrouter',
        apiKey: 'test',
        localUrl: '',
        fallback: false,
        models,
        localModels: models,
        localVision: true
      },
      models,
      provider: scripted('done "all done"\n'),
      executor: fakeExecutor(pad),
      pad,
      ids: ['click-button']
    })

    expect(run.total).toBe(1)
    expect(run.passed).toBe(0)
    expect(run.results[0]?.pass).toBe(false)
    expect(run.results[0]?.evidence).toBe('clicks = 0 (expected 1)')
    expect(recentLogs(200).some((entry) => entry.message.includes('test click-button — FAIL'))).toBe(
      true
    )
  }, 20_000)

  it('refuses an unknown selection', async () => {
    const pad = new FakePad()
    await expect(
      runRealTests({
        choice: {
          engine: 'openrouter',
          apiKey: 'test',
          localUrl: '',
          fallback: false,
          models,
          localModels: models,
          localVision: true
        },
        models,
        provider: scripted('done "x"\n'),
        executor: fakeExecutor(pad),
        pad,
        ids: ['does-not-exist']
      })
    ).rejects.toThrow(/No real-world test matches/)
  })
})
