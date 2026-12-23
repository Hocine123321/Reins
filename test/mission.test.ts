import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { FixtureExecutor } from '../src/main/executors/fixture'
import { MockProvider } from '../src/providers/mock'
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
    const mission = createMission('save the report as report.md')

    expect(mission.goal).toBe('save the report as report.md')
    expect(mission.status).toBe('running')
    expect(mission.ledger.goal).toBe('save the report as report.md')
    expect(mission.steps).toEqual([])
    expect(mission.verdict).toBeUndefined()
  })

  it('ends done when the verifier passes', async () => {
    const mission = createMission('save the report as report.md')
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
    const mission = createMission('save the report as report.md')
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
    const mission = createMission('do the thing')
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
      const mission = createMission('a goal')
      const path = await saveMission(mission, dir)

      expect(path.endsWith('.json')).toBe(true)
      expect(await listMissions(dir)).toEqual([mission.id])
      const loaded = await loadMission(mission.id, dir)
      expect(loaded?.goal).toBe('a goal')
      expect(loaded?.status).toBe('running')
      expect(loaded?.ledger.goal).toBe('a goal')
    } finally {
      await rm(dir, { recursive: true, force: true })
    }
  })
})
