import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { FixtureExecutor } from '../src/main/executors/fixture'
import { MockProvider } from '../src/providers/mock'
import { CapabilityRouter } from '../src/providers/router'
import { renderToDataUrl } from '../src/renderer/fixture/renderNode'
import { createMission, missionStatus } from '../src/product/mission'
import { runMission } from '../src/product/run-mission'
import { listMissions, loadMission, saveMission } from '../src/product/store'
import type { Provider } from '../src/providers'

const models = { worker: 'mock', verifier: 'mock', decider: 'mock' }

function providerWith(verifierLine: string): Provider {
  return {
    id: 'openrouter',
    label: 'fake',
    complete: async (_model, opts) => {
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

function executor(): FixtureExecutor {
  return new FixtureExecutor((d) => renderToDataUrl(d))
}

describe('a mission', () => {
  it('starts from the user’s words and no verdict', () => {
    const mission = createMission('save the report as report.md', models)

    expect(mission.goal).toBe('save the report as report.md')
    expect(mission.status).toBe('running')
    expect(mission.ledger.goal).toBe('save the report as report.md')
    expect(mission.steps).toEqual([])
    expect(mission.models).toEqual(models)
    expect(mission.verdict).toBeUndefined()
  })

  it('ends done when the verifier passes', async () => {
    const mission = createMission('save the report as report.md', models)
    const done = await runMission({
      mission,
      executor: executor(),
      provider: providerWith('PASS goal :: the file panel shows report.md'),
      models,
      maxSteps: 1
    })

    expect(done.status).toBe('done')
    expect(done.verdict?.pass).toBe(true)
    expect(done.verdict?.checks).toHaveLength(1)
    // The ledger is the planner's: the item it wrote from the goal is there.
    expect(done.ledger.items.map((i) => i.id)).toEqual(['finish'])
    expect(done.steps.length).toBeGreaterThan(0)
  }, 30_000)

  it('ends failed when the verifier fails', async () => {
    const mission = createMission('save the report as report.md', models)
    const done = await runMission({
      mission,
      executor: executor(),
      provider: providerWith('FAIL goal :: no report.md on screen'),
      models,
      maxSteps: 1
    })

    expect(done.status).toBe('failed')
    expect(done.verdict?.pass).toBe(false)
    expect(done.verdict?.missing.join(' ')).toMatch(/no report.md on screen/)
  }, 30_000)

  it('is unverified — not passed — when no verifier ran', async () => {
    const exec = executor()
    const provider = new MockProvider(() => exec.currentTask?.script ?? [], 1)
    const mission = createMission('do the thing', models)
    const done = await runMission({ mission, executor: exec, provider, models, maxSteps: 2 })

    expect(done.status).toBe('unverified')
    expect(done.verdict).toBeUndefined()
  }, 60_000)

  it('reads a verdict into a status, and a missing one is not a pass', () => {
    expect(missionStatus(undefined)).toBe('unverified')
    expect(missionStatus({ pass: true, checks: [], missing: [] })).toBe('done')
    expect(missionStatus({ pass: false, checks: [], missing: ['goal'] })).toBe('failed')
  })

  it('writes a mission to disk and reads it back', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'harness-lab-missions-'))
    try {
      const mission = createMission('a goal', models)
      const path = await saveMission(mission, dir)

      expect(path.endsWith('.json')).toBe(true)
      expect(await listMissions(dir)).toEqual([mission.id])
      const loaded = await loadMission(mission.id, dir)
      expect(loaded?.goal).toBe('a goal')
      expect(loaded?.status).toBe('running')
      expect(loaded?.ledger.goal).toBe('a goal')
      expect(loaded?.models).toEqual(models)
    } finally {
      await rm(dir, { recursive: true, force: true })
    }
  })

  it('saves the mission without its pixels, keeping the summary and the actions', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'harness-lab-missions-'))
    try {
      const priced = {
        worker: 'anthropic/claude-sonnet-5.5',
        verifier: 'google/gemini-4-carbon',
        decider: 'deepseek/deepseek-flash'
      }
      const mission = createMission('save the report as report.md', priced)
      const done = await runMission({
        mission,
        executor: executor(),
        provider: providerWith('PASS goal :: the file panel shows report.md'),
        models: priced,
        maxSteps: 1
      })

      // In memory the frames are kept for replay within the session.
      expect(done.steps[0]?.frame).toMatch(/^data:image\//)
      expect(done.screenSummary).toBeTruthy()
      expect(done.cost).toBeGreaterThan(0)

      const path = await saveMission(done, dir)
      const text = await readFile(path, 'utf8')
      expect(text).not.toContain('data:image')
      const loaded = await loadMission(done.id, dir)
      expect(loaded?.goal).toBe(done.goal)
      expect(loaded?.status).toBe(done.status)
      expect(loaded?.ledger.goal).toBe(done.ledger.goal)
      expect(loaded?.steps[0]?.commands).toEqual(done.steps[0]?.commands)
      expect(loaded?.steps[0]?.frame).toBeUndefined()
      expect(loaded?.verifierFrame).toBeUndefined()
      expect(loaded?.screenSummary).toBe(done.screenSummary)
    } finally {
      await rm(dir, { recursive: true, force: true })
    }
  }, 30_000)

  it('keeps the routing on the mission and names the providers that answered after a failover', async () => {
    const first: Provider = {
      id: 'router',
      label: 'OpenRouter',
      complete: async (_model, opts) => {
        if (opts.system.includes('You plan a computer-use task')) {
          return { text: 'ITEM finish :: the goal is met on screen\n', usage: { input: 1, output: 1, cached: 0 } }
        }
        throw new Error('OpenRouter 401: invalid key')
      },
      decide: async () => {
        throw new Error('OpenRouter 401: invalid key')
      }
    }
    const second: Provider = {
      id: 'router',
      label: 'Local (localhost:11434)',
      complete: async (_model, opts) => {
        if (opts.system.includes('You are an independent verifier')) {
          return { text: 'PASS goal :: the screen shows it\n', usage: { input: 1, output: 1, cached: 0 } }
        }
        return { text: 'done "finished"\n', usage: { input: 1, output: 1, cached: 0 } }
      },
      decide: async () => 'ask the user'
    }
    const routing = {
      worker: 'anthropic/claude-sonnet-5.5',
      verifier: 'google/gemini-4-carbon',
      decider: 'deepseek/deepseek-flash'
    }
    const router = new CapabilityRouter([
      { label: 'OpenRouter', provider: first, models: routing, vision: true },
      {
        label: 'Local (localhost:11434)',
        provider: second,
        models: { worker: 'qwen3.5:9b', verifier: 'qwen3.5-35b-a3b', decider: 'qwen3.5-0.8b' },
        vision: true
      }
    ])
    const mission = createMission('save the report as report.md', routing)
    const done = await runMission({
      mission,
      executor: executor(),
      provider: router,
      models: routing,
      maxSteps: 1
    })

    expect(done.status).toBe('done')
    expect(done.models).toEqual(routing)
    expect(done.answeredBy).toEqual(['OpenRouter', 'Local (localhost:11434)'])
    // The planner's ledger item, written before the key was revoked, is still there.
    expect(done.ledger.items.map((i) => i.id)).toEqual(['finish'])
    expect(done.verdict?.pass).toBe(true)
  }, 30_000)
})
