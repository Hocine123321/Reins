import { LocalProvider } from '../providers/local'
import { OpenRouterProvider } from '../providers/openrouter'
import { CapabilityRouter, type Route } from '../providers/router'
import { localUrlProblem, type Models } from '../shared/routing'
import type { Provider } from '../providers'

/** Which provider a run sends its calls to first: the key's provider, or the local endpoint. */
export type BrainEngine = 'openrouter' | 'local'

/** The three tiers, in the order the Routing card shows them. */
const TIERS = ['worker', 'verifier', 'decider'] as const

/**
 * The brain the user chose.
 *
 * The two routings are kept apart because the model ids are not the same on
 * the two providers: OpenRouter knows `anthropic/claude-sonnet-5.5`, Ollama
 * knows `qwen3.5:9b`. A fallback carries its own model per tier rather than
 * sending the key's model id to an endpoint that has never heard of it.
 */
export interface BrainChoice {
  engine: BrainEngine
  /** The OpenRouter key. Held in memory only and never logged. */
  apiKey: string
  /** The OpenAI-compatible local endpoint — Ollama, vLLM or LM Studio. */
  localUrl: string
  /** True when an OpenRouter call that fails falls over to the local endpoint. */
  fallback: boolean
  /** The model each tier runs on OpenRouter. */
  models: Models
  /** The model each tier runs on the local endpoint — the engine's routing, or the fallback's. */
  localModels: Models
  /** True when the local endpoint's models can read a screenshot. */
  localVision: boolean
}

/** The routing the run starts on: the models the engine's first provider runs. */
export function primaryModels(choice: BrainChoice): Models {
  return choice.engine === 'local' ? choice.localModels : choice.models
}

/** True when the local endpoint is part of the brain: the engine is local, or OpenRouter falls over to it. */
function usesLocal(choice: BrainChoice): boolean {
  return choice.engine === 'local' || choice.fallback
}

/** Named in the report: the host the screen went to, never the full URL with a path. */
function localLabel(url: string): string {
  try {
    return `Local (${new URL(url).host})`
  } catch {
    return 'Local endpoint'
  }
}

/**
 * The routes the router tries, in order.
 *
 * The local engine builds no OpenRouter provider at all, so nothing can reach
 * OpenRouter from it. A fallback adds the local endpoint after OpenRouter,
 * with its own model per tier.
 */
export function routesOf(choice: BrainChoice): Route[] {
  const routes: Route[] = []
  if (choice.engine === 'openrouter') {
    routes.push({
      label: 'OpenRouter',
      provider: new OpenRouterProvider(() => choice.apiKey),
      models: choice.models,
      vision: true
    })
    if (!choice.fallback) return routes
  }
  routes.push({
    label: localLabel(choice.localUrl),
    provider: new LocalProvider(() => choice.localUrl),
    models: choice.localModels,
    vision: choice.localVision
  })
  return routes
}

/** The provider a run's calls go through: the capability router over the chosen routes. */
export function brainProvider(choice: BrainChoice): Provider {
  return new CapabilityRouter(routesOf(choice))
}

/**
 * Why this brain cannot start a run, in plain language — or null when it can.
 *
 * Every tier needs a model on the engine's first provider: the worker runs
 * every step, the verifier judges the end, the decider settles a second failed
 * verification. A fallback route may serve only some tiers; one with no model
 * at all would be a fallback to nothing, so it is refused.
 */
export function brainProblem(choice: BrainChoice): string | null {
  if (choice.engine === 'openrouter' && choice.apiKey.trim() === '') {
    return 'Add an OpenRouter key, or switch the brain to the local endpoint.'
  }
  if (usesLocal(choice)) {
    const problem = localUrlProblem(choice.localUrl)
    if (problem !== null) return problem
  }
  const own = primaryModels(choice)
  const where = choice.engine === 'local' ? 'the local endpoint' : 'OpenRouter'
  for (const tier of TIERS) {
    if (own[tier].trim() === '') {
      return `Set the ${tier} model in Routing — ${where} has no model for it.`
    }
  }
  if (choice.engine === 'openrouter' && choice.fallback) {
    const any = TIERS.some((tier) => choice.localModels[tier].trim() !== '')
    if (!any) {
      return 'The fallback has no local model — set one in Routing, or turn the fallback off.'
    }
  }
  return null
}
