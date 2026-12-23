import type { TokenUsage } from '../shared/types'
import type { Tier } from '../shared/routing'

export interface CompleteOptions {
  system: string
  user: string
  /**
   * The tier this call serves. The capability router sends the call to a
   * provider that has a model for this tier; a single provider uses the model
   * id it was given.
   */
  tier: Tier
  /**
   * Data URL of the newest frame — the screenshot the model is acting on.
   * Absent when the prompt already describes the screen as an element list.
   */
  image?: string
  /** Called for each streamed chunk of text, so the executor can act on newlines. */
  onDelta?: (delta: string) => void
  /** Hard cap on output. Small on purpose: the DSL wants a handful of lines. */
  maxTokens?: number
  signal?: AbortSignal
}

export interface CompleteResult {
  text: string
  usage: TokenUsage
}

export interface Provider {
  readonly id: 'mock' | 'openrouter' | 'local' | 'router'
  readonly label: string
  /**
   * Called once before each run. Stateful providers (the scripted one) must
   * start from the beginning; a provider whose cursor survives into the next
   * run silently returns nothing.
   */
  reset?(): void
  complete(model: string, opts: CompleteOptions): Promise<CompleteResult>
  /** A bounded, typed question — the "decider" tier. */
  decide(model: string, question: string, options: string[]): Promise<string>
  listModels?(): Promise<string[]>
  /** Which providers answered since the last reset — present when there is more than one. */
  answeredBy?(): string[]
}

/** The first option a reply names — what a bounded decision has to resolve to. */
export function matchOption(text: string, options: string[]): string {
  const lower = text.toLowerCase()
  const hit = options.find((o) => lower.includes(o.toLowerCase()))
  return hit ?? options[0] ?? 'no'
}

export const OPENROUTER_DEFAULT_MODELS = [
  'anthropic/claude-sonnet-5.5',
  'google/gemini-4-carbon',
  'deepseek/deepseek-flash',
  'openai/gpt-6.1-terra'
] as const
