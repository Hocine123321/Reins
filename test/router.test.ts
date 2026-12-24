import { describe, expect, it } from 'vitest'
import { TASKS } from '../src/tasks/tasks'
import { FixtureExecutor } from '../src/main/executors/fixture'
import { renderToDataUrl } from '../src/renderer/fixture/renderNode'
import { runTask } from '../src/agent/runtime'
import { MockProvider } from '../src/providers/mock'
import { CapabilityRouter, type Route } from '../src/providers/router'
import { brainProblem, brainProvider, primaryModels, routesOf, type BrainChoice } from '../src/product/brain'
import { DEFAULT_LOCAL_URL, DEFAULT_MODELS, NO_MODELS, type Models } from '../src/shared/routing'
import type { Provider } from '../src/providers'
import type { Ledger } from '../src/shared/ledger'

const SONNET: Models = {
  worker: 'anthropic/claude-sonnet-5.5',
  verifier: 'google/gemini-4-carbon',
  decider: 'deepseek/deepseek-flash'
}
const LOCAL: Models = {
  worker: 'qwen3.5:9b',
  verifier: 'qwen3.5-35b-a3b',
  decider: 'qwen3.5-0.8b'
}
const FRAME = 'data:image/png;base64,iVBORw0KGgo='

function route(label: string, provider: Provider, models: Models, vision: boolean): Route {
  return { label, provider, models, vision }
}

function quiet(id: 'router' = 'router', label = 'fake'): Provider {
  return {
    id,
    label,
    complete: async () => ({ text: 'done "x"\n', usage: { input: 1, output: 1, cached: 0 } }),
    decide: async () => 'ask the user'
  }
}

describe('the capability router', () => {
  it('routes each tier to its own model and fails over to the next provider', async () => {
    const seen: { provider: string; model: string; tier: string }[] = []
    const broken: Provider = {
      id: 'router',
      label: 'OpenRouter',
      complete: async (model, opts) => {
        seen.push({ provider: 'broken', model, tier: opts.tier })
        throw new Error('OpenRouter 429: rate limited')
      },
      decide: async (model) => {
        seen.push({ provider: 'broken', model, tier: 'decider' })
        throw new Error('OpenRouter 429: rate limited')
      }
    }
    const local: Provider = {
      id: 'router',
      label: 'Local',
      complete: async (model, opts) => {
        seen.push({ provider: 'local', model, tier: opts.tier })
        return { text: 'done "x"\n', usage: { input: 1, output: 1, cached: 0 } }
      },
      decide: async (model) => {
        seen.push({ provider: 'local', model, tier: 'decider' })
        return 'ask the user'
      }
    }
    const router = new CapabilityRouter([
      route('OpenRouter', broken, SONNET, true),
      route('Local', local, LOCAL, true)
    ])

    const worker = await router.complete(SONNET.worker, { system: 's', user: 'u', tier: 'worker' })
    const verifier = await router.complete(SONNET.verifier, { system: 's', user: 'u', tier: 'verifier' })
    const decision = await router.decide(SONNET.decider, 'Try once more, or ask the user?', [
      'ask the user',
      'try once more'
    ])

    expect(worker.text).toBe('done "x"\n')
    expect(verifier.text).toBe('done "x"\n')
    expect(decision).toBe('ask the user')
    // The route's own model for the tier goes to the provider — never the
    // OpenRouter id to an endpoint that has never heard of it.
    expect(seen).toEqual([
      { provider: 'broken', model: SONNET.worker, tier: 'worker' },
      { provider: 'local', model: LOCAL.worker, tier: 'worker' },
      { provider: 'broken', model: SONNET.verifier, tier: 'verifier' },
      { provider: 'local', model: LOCAL.verifier, tier: 'verifier' },
      { provider: 'broken', model: SONNET.decider, tier: 'decider' },
      { provider: 'local', model: LOCAL.decider, tier: 'decider' }
    ])
    expect(router.answeredBy()).toEqual(['Local'])
  })

  it('skips a text-only route when a screenshot travels, and refuses when none can read it', async () => {
    const seen: string[] = []
    const cloud: Provider = {
      id: 'router',
      label: 'cloud',
      complete: async (model) => {
        seen.push(`cloud:${model}`)
        throw new Error('cloud down')
      },
      decide: async () => 'ask the user'
    }
    const textOnly: Provider = {
      id: 'router',
      label: 'local',
      complete: async (model) => {
        seen.push(`local:${model}`)
        return { text: 'done "x"\n', usage: { input: 1, output: 1, cached: 0 } }
      },
      decide: async () => 'ask the user'
    }
    const router = new CapabilityRouter([
      route('OpenRouter', cloud, SONNET, true),
      route('Local', textOnly, LOCAL, false)
    ])

    // Without a frame the text-only route can answer.
    await router.complete(LOCAL.worker, { system: 's', user: 'u', tier: 'worker' })
    expect(seen).toEqual(['cloud:anthropic/claude-sonnet-5.5', 'local:qwen3.5:9b'])

    // With a frame it is skipped: cloud fails, and the text-only route is never sent the image.
    seen.length = 0
    await expect(
      router.complete(SONNET.worker, { system: 's', user: 'u', tier: 'worker', image: FRAME })
    ).rejects.toThrow(/cloud down/)
    expect(seen).toEqual(['cloud:anthropic/claude-sonnet-5.5'])

    // A router whose every route is text-only refuses the frame in plain words.
    const onlyText = new CapabilityRouter([route('Local', textOnly, LOCAL, false)])
    await expect(
      onlyText.complete(LOCAL.worker, { system: 's', user: 'u', tier: 'worker', image: FRAME })
    ).rejects.toThrow(/text-only/)
  })

  it('refuses a tier with no model on any route, and merges the lists that answer', async () => {
    const silent: Provider = {
      ...quiet(),
      listModels: async () => {
        throw new Error('No OpenRouter key set. Add one in Settings.')
      }
    }
    const listing: Provider = {
      ...quiet('router', 'Local'),
      listModels: async () => ['qwen3.5:9b', 'qwen3.5:9b', 'qwen3.5-0.8b']
    }
    const router = new CapabilityRouter([
      route('OpenRouter', silent, { ...SONNET, verifier: '' }, true),
      route('Local', listing, { ...LOCAL, verifier: '' }, true)
    ])

    await expect(router.complete('', { system: 's', user: 'u', tier: 'verifier' })).rejects.toThrow(/verifier tier/)
    expect(await router.listModels()).toEqual(['qwen3.5:9b', 'qwen3.5-0.8b'])
  })

  it('fails over mid-run when the key is revoked and keeps the ledger', async () => {
    const executor = new FixtureExecutor((d) => renderToDataUrl(d))
    const task = TASKS.find((t) => t.id === 'T01')!
    let plannerCalls = 0
    let keyRevoked = false
    const openrouter: Provider = {
      id: 'router',
      label: 'OpenRouter',
      complete: async (_model, opts) => {
        if (opts.system.includes('You plan a computer-use task')) {
          plannerCalls += 1
          return {
            text:
              'ITEM B2 :: North 4120 is in B2\nITEM B3 :: South 2890 is in B3\n' +
              'ITEM B4 :: East 3410 is in B4\nITEM B5 :: West 1975 is in B5\n',
            usage: { input: 100, output: 40, cached: 0 }
          }
        }
        // The key is revoked right after the planner call returned.
        keyRevoked = true
        throw new Error('OpenRouter 401: invalid key')
      },
      decide: async () => {
        throw new Error('OpenRouter 401: invalid key')
      }
    }
    // The local endpoint replays the task's script: the worker carries on there.
    const local = new MockProvider(() => executor.currentTask?.script ?? [], 1)
    const router = new CapabilityRouter([
      route('OpenRouter', openrouter, SONNET, true),
      route('Local (localhost:11434)', local, LOCAL, true)
    ])

    let latest: Ledger | null = null
    const result = await runTask({
      task,
      executor,
      provider: router,
      models: SONNET,
      mode: 'harness',
      maxSteps: 30,
      onLedger: (l) => {
        latest = l
      }
    })

    expect(keyRevoked).toBe(true)
    expect(plannerCalls).toBe(1)
    // The task was finished on the local model, and the run says so.
    expect(result.passed).toBe(true)
    expect(result.answeredBy).toEqual(['OpenRouter', 'Local (localhost:11434)'])
    // The planner's items survived the failover, with the actions marked done.
    const ledger = latest as unknown as Ledger
    expect(ledger.items.map((i) => i.id)).toEqual(['B2', 'B3', 'B4', 'B5'])
    expect(ledger.items.every((i) => i.status === 'done')).toBe(true)
    // All nine worker commands ran after the key was revoked. The first press
    // targets the already-selected cell, so the unchanged-screen retry folds
    // the next script line into that step.
    expect(result.steps.filter((s) => !s.retried)).toHaveLength(7)
    expect(
      result.steps
        .filter((s) => s.prefixHash !== 'repair')
        .flatMap((s) => s.commands)
    ).toHaveLength(9)
    // The verifier could not run on the scripted local route: the run says so.
    expect(result.verifierRejected).toBe(true)
  }, 60_000)
})

describe('the brain choice', () => {
  const base: BrainChoice = {
    engine: 'openrouter',
    apiKey: 'sk-or-test',
    localUrl: DEFAULT_LOCAL_URL,
    fallback: false,
    models: { ...DEFAULT_MODELS },
    localModels: { ...NO_MODELS },
    localVision: true
  }

  it('refuses a brain with no key, a bad local URL, or a tier with no model', () => {
    expect(brainProblem({ ...base, apiKey: '  ' })).toMatch(/OpenRouter key/)
    expect(brainProblem({ ...base, engine: 'local' })).toMatch(/worker model/)
    expect(brainProblem({ ...base, engine: 'local', localModels: { ...LOCAL } })).toBeNull()
    expect(brainProblem({ ...base, fallback: true, localModels: { ...LOCAL } })).toBeNull()
    expect(brainProblem({ ...base, fallback: true })).toMatch(/fallback has no local model/)
    expect(
      brainProblem({ ...base, fallback: true, localModels: { ...LOCAL }, localUrl: 'http://example.com/v1' })
    ).toMatch(/https/)
  })

  it('builds no OpenRouter route for the local engine, and puts the fallback after OpenRouter', () => {
    const local = routesOf({ ...base, engine: 'local', localModels: { ...LOCAL }, apiKey: '' })
    expect(local.map((r) => r.label)).toEqual(['Local (localhost:11434)'])
    expect(local.map((r) => r.provider.id)).toEqual(['local'])

    const openrouter = routesOf(base)
    expect(openrouter.map((r) => r.provider.id)).toEqual(['openrouter'])

    const fallback = routesOf({ ...base, fallback: true, localModels: { ...LOCAL } })
    expect(fallback.map((r) => r.provider.id)).toEqual(['openrouter', 'local'])

    expect(primaryModels({ ...base, fallback: true, localModels: { ...LOCAL } })).toEqual(base.models)
    expect(primaryModels({ ...base, engine: 'local', localModels: { ...LOCAL } })).toEqual(LOCAL)
    expect(brainProvider({ ...base, engine: 'local', localModels: { ...LOCAL }, apiKey: '' }).id).toBe('router')
  })
})
