import type { BrainChoice } from './brain'
import { brainProblem } from './brain'
import { DEFAULT_LOCAL_URL, DEFAULT_MODELS, NO_MODELS, type Models } from '../shared/routing'

export interface EnvBrain {
  choice: BrainChoice
  /** Why this environment cannot start a run, or null. */
  problem: string | null
}

/** Three comma-separated model ids: worker, verifier, decider. */
export function parseLocalModels(raw: string): Models {
  const [worker = '', verifier = '', decider = ''] = raw.split(',').map((s) => s.trim())
  return { worker, verifier, decider }
}

/**
 * The brain a headless script runs on, read from the environment:
 *
 *   HARNESS_OPENROUTER_KEY=…
 *   HARNESS_LOCAL_URL=http://localhost:11434/v1
 *   HARNESS_LOCAL_MODELS="worker,verifier,decider"
 *
 * With only a key it runs on OpenRouter; with only a local URL it makes no
 * OpenRouter request at all; with both and local models, OpenRouter answers
 * first and the local endpoint takes over when a call fails.
 */
export function brainFromEnv(env: NodeJS.ProcessEnv = process.env): EnvBrain {
  const key = (env['HARNESS_OPENROUTER_KEY'] ?? '').trim()
  const localUrl = (env['HARNESS_LOCAL_URL'] ?? '').trim()
  const localModels =
    localUrl === '' ? { ...NO_MODELS } : parseLocalModels(env['HARNESS_LOCAL_MODELS'] ?? '')
  const anyLocal =
    localModels.worker.trim() !== '' ||
    localModels.verifier.trim() !== '' ||
    localModels.decider.trim() !== ''

  const choice: BrainChoice = {
    engine: key === '' ? 'local' : 'openrouter',
    apiKey: key,
    localUrl: localUrl === '' ? DEFAULT_LOCAL_URL : localUrl,
    fallback: key !== '' && localUrl !== '' && anyLocal,
    models: { ...DEFAULT_MODELS },
    localModels,
    localVision: (env['HARNESS_LOCAL_VISION'] ?? '1') !== '0'
  }

  if (key === '' && localUrl === '') {
    return {
      choice,
      problem:
        'Set HARNESS_OPENROUTER_KEY, or HARNESS_LOCAL_URL with HARNESS_LOCAL_MODELS="worker,verifier,decider".'
    }
  }
  return { choice, problem: brainProblem(choice) }
}
