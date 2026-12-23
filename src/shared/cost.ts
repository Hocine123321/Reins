import type { TokenUsage } from './types'

/** USD per million tokens: input, output and a cached input read. */
export interface ModelPrice {
  input: number
  output: number
  cached: number
}

/**
 * What the models this app defaults to cost, per million tokens — the
 * providers' price pages, January 2027.
 *
 * A model that is not in this table has no price the app can know: its tokens
 * are counted and its cost is shown as “—”, rather than inventing a rate. The
 * cache-read rate is the 10% read rate where a provider publishes one; where
 * it does not, input ÷ 10 is used and that is stated here.
 */
export const MODEL_PRICES: Record<string, ModelPrice> = {
  'anthropic/claude-sonnet-5.5': { input: 2, output: 10, cached: 0.1 },
  'anthropic/claude-opus-5.5': { input: 4, output: 20, cached: 0.2 },
  'anthropic/claude-opus-5.6': { input: 4, output: 20, cached: 0.2 },
  'google/gemini-4-carbon': { input: 4, output: 20, cached: 0.4 },
  'deepseek/deepseek-flash': { input: 0.3, output: 1.2, cached: 0.03 }
}

export function priceOf(model: string): ModelPrice | null {
  return MODEL_PRICES[model] ?? null
}

/**
 * The cost of one usage at a price, in USD.
 *
 * `cached` is a part of `input` — the tokens bought at the cache-read rate —
 * so it is taken out before the fresh input is priced. That share is the
 * number the prefix discipline is judged on: a run that keeps its prefix
 * cached pays the cheap rate for most of its input.
 */
export function costOf(usage: TokenUsage, price: ModelPrice): number {
  const cached = Math.max(0, Math.min(usage.cached, usage.input))
  const fresh = Math.max(0, usage.input - cached)
  return (
    (fresh / 1_000_000) * price.input +
    (cached / 1_000_000) * price.cached +
    (usage.output / 1_000_000) * price.output
  )
}

/** The cost of one usage at the price of the model that made the call; null when it has no price. */
export function costFor(model: string, usage: TokenUsage): number | null {
  const price = priceOf(model)
  return price ? costOf(usage, price) : null
}

/** The share of input tokens served from the cache. */
export function cachedShare(usage: TokenUsage): number {
  if (usage.input <= 0) return 0
  return Math.max(0, Math.min(1, usage.cached / usage.input))
}

export function formatUsd(value: number): string {
  if (value === 0) return '$0.00'
  if (value < 0.01) return `$${value.toFixed(4)}`
  return `$${value.toFixed(2)}`
}
