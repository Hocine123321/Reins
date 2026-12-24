import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import {
  BUILTIN_REAL_TESTS,
  realTestInfos,
  runRealTests,
  type RealTestDef,
  type RealTestEvent
} from '../src/product/real-tests'
import {
  addCustomTest,
  allRealTests,
  loadCustomTests,
  removeCustomTest
} from '../src/main/real-tests-store'
import type { Command, Executor, ExecutorCapability, Screenshot } from '../src/shared/types'
import type { CompleteOptions, Provider } from '../src/providers'
import { clearLogs, recentLogs } from '../src/shared/log'
import type { BrainChoice } from '../src/product/brain'

const models = { worker: 'mock', verifier: 'mock', decider: 'mock' }

function choice(): BrainChoice {
  return {
    engine: 'openrouter',
    apiKey: 'test',
    localUrl: '',
    fallback: false,
    models,
    localModels: models,
    localVision: true
  }
}

function fakeExecutor(): Executor {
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
    label: 'fake desktop',
    capability,
    reset: async () => undefined,
    screenshot: shot,
    elements: async () => [],
    act: async (cmd: Command) => ({ ok: true, note: `did ${cmd.verb}`, frameId: 1 }),
    snapshot: async () => ({}),
    describe: async () => '',
    stats: async () => ({ noChangeClicks: 0, interrupts: 0 })
  }
}

/** A provider that behaves like a real one: planner, worker and verifier calls. */
function providerWith(verifierLine: string): Provider {
  return {
    id: 'openrouter',
    label: 'fake',
    complete: async (_model: string, opts: CompleteOptions) => {
      if (opts.system.includes('You are an independent verifier')) {
        return { text: `${verifierLine}\n`, usage: { input: 1, output: 1, cached: 0 } }
      }
      if (opts.system.includes('You plan a computer-use task')) {
        return { text: 'ITEM finish :: the goal is met on screen\n', usage: { input: 1, output: 1, cached: 0 } }
      }
      return { text: 'done "finished"\n', usage: { input: 1, output: 1, cached: 0 } }
    },
    decide: async () => 'ask the user'
  }
}

function mockProvider(): Provider {
  return {
    id: 'mock',
    label: 'scripted',
    complete: async () => ({ text: 'done "finished"\n', usage: { input: 1, output: 1, cached: 0 } }),
    decide: async () => 'ask the user'
  }
}

const customTest: RealTestDef = {
  id: 't1',
  title: 'A real task',
  description: 'Custom real-world test.',
  goal: 'Do the thing on the desktop',
  maxSteps: 2
}

describe('the built-in real-world tests', () => {
  it('are real desktop tasks judged by the AI verifier, not scripted checks', () => {
    expect(BUILTIN_REAL_TESTS.length).toBeGreaterThanOrEqual(4)
    const ids = new Set<string>()
    for (const test of BUILTIN_REAL_TESTS) {
      expect(test.id.trim()).not.toBe('')
      expect(ids.has(test.id)).toBe(false)
      ids.add(test.id)
      expect(test.title.trim()).not.toBe('')
      expect(test.goal.trim()).not.toBe('')
      expect(test.maxSteps).toBeGreaterThanOrEqual(3)
      expect(test.builtin).toBe(true)
    }
    const infos = realTestInfos(BUILTIN_REAL_TESTS)
    expect(infos.every((info) => info.builtin && !('verify' in info))).toBe(true)
  })
})

describe('running real-world tests with real AI', () => {
  it('passes a test when the AI verifier says the screen shows it, and logs the verdict', async () => {
    clearLogs()
    const events: RealTestEvent[] = []
    const run = await runRealTests({
      choice: choice(),
      models,
      provider: providerWith('PASS goal :: the screen shows it'),
      executor: fakeExecutor(),
      tests: [customTest],
      ids: ['t1'],
      onEvent: (event) => events.push(event)
    })

    expect(run.total).toBe(1)
    expect(run.passed).toBe(1)
    const result = run.results[0]
    expect(result?.pass).toBe(true)
    expect(result?.status).toBe('done')
    expect(result?.evidence).toContain('PASS goal')
    expect(result?.verdict?.checks).toHaveLength(1)
    expect(result?.verdict?.pass).toBe(true)
    expect(result?.steps).toBeGreaterThan(0)
    expect(result?.cost).toBeGreaterThanOrEqual(0)
    expect(events.map((event) => event.type)).toContain('started')
    expect(events.map((event) => event.type)).toContain('test-done')
    expect(events.map((event) => event.type)).toContain('finished')
    expect(recentLogs(200).some((entry) => entry.message.includes('test t1 — PASS'))).toBe(true)
  }, 30_000)

  it('fails a test when the AI verifier says the goal was not met', async () => {
    clearLogs()
    const run = await runRealTests({
      choice: choice(),
      models,
      provider: providerWith('FAIL goal :: the screen does not show it'),
      executor: fakeExecutor(),
      tests: [customTest],
      ids: ['t1']
    })

    expect(run.total).toBe(1)
    expect(run.passed).toBe(0)
    const result = run.results[0]
    expect(result?.pass).toBe(false)
    expect(result?.status).toBe('failed')
    expect(result?.evidence).toContain('FAIL goal')
    expect(recentLogs(200).some((entry) => entry.message.includes('test t1 — FAIL'))).toBe(true)
  }, 30_000)

  it('records a test as unverified, not passed, when no verifier runs', async () => {
    const run = await runRealTests({
      choice: choice(),
      models,
      provider: mockProvider(),
      executor: fakeExecutor(),
      tests: [customTest],
      ids: ['t1']
    })

    expect(run.passed).toBe(0)
    const result = run.results[0]
    expect(result?.pass).toBe(false)
    expect(result?.status).toBe('unverified')
    expect(result?.evidence).toMatch(/No verifier ran/)
  }, 30_000)

  it('runs every available test when no ids are given and refuses an unknown id', async () => {
    const second: RealTestDef = { ...customTest, id: 't2', title: 'Second task' }
    const run = await runRealTests({
      choice: choice(),
      models,
      provider: providerWith('PASS goal :: ok'),
      executor: fakeExecutor(),
      tests: [customTest, second]
    })
    expect(run.total).toBe(2)
    expect(run.passed).toBe(2)

    await expect(
      runRealTests({
        choice: choice(),
        models,
        provider: providerWith('PASS goal :: ok'),
        executor: fakeExecutor(),
        tests: [customTest],
        ids: ['does-not-exist']
      })
    ).rejects.toThrow(/No real-world test matches/)
  }, 30_000)
})

describe('custom real-world tests on disk', () => {
  it('adds, lists, persists and removes a custom test', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'reins-tests-'))
    const file = join(dir, 'real-tests.json')
    const saved = process.env['REINS_REAL_TESTS_FILE']
    process.env['REINS_REAL_TESTS_FILE'] = file
    try {
      expect(await loadCustomTests()).toEqual([])

      const added = await addCustomTest({
        title: '',
        goal: 'Open the calculator and compute 21 × 2',
        maxSteps: 12
      })
      expect(added.id.startsWith('custom-')).toBe(true)
      expect(added.title).toBe('Open the calculator and compute 21 × 2')
      expect(added.maxSteps).toBe(12)
      expect(added.builtin).toBeUndefined()

      const custom = await loadCustomTests()
      expect(custom.map((test) => test.id)).toEqual([added.id])
      const all = await allRealTests()
      expect(all.length).toBe(BUILTIN_REAL_TESTS.length + 1)
      expect(all.some((test) => test.id === added.id)).toBe(true)

      const raw = JSON.parse(await readFile(file, 'utf8')) as unknown[]
      expect(raw).toHaveLength(1)

      expect(await removeCustomTest(added.id)).toBe(true)
      expect(await removeCustomTest(added.id)).toBe(false)
      expect(await loadCustomTests()).toEqual([])

      await expect(addCustomTest({ goal: '   ' })).rejects.toThrow(/needs a goal/)
    } finally {
      if (saved === undefined) delete process.env['REINS_REAL_TESTS_FILE']
      else process.env['REINS_REAL_TESTS_FILE'] = saved
      await rm(dir, { recursive: true, force: true })
    }
  })
})
