import type { CompleteOptions, CompleteResult, Provider } from './index'

export interface ProviderEntry {
  label: string
  provider: Provider
}

/**
 * Fail over between providers.
 *
 * Every call tries the configured providers in order. A call that throws —
 * rate limit, auth, network — is retried on the next provider instead of
 * ending the step. The providers that answered are recorded on the run, so a
 * verifier that switched vendor is not passed off as the same check.
 */
export class FailoverProvider implements Provider {
  readonly id = 'openrouter' as const
  readonly label = 'OpenRouter with failover'

  private answered: string[] = []

  constructor(private readonly providers: ProviderEntry[]) {}

  /** The providers that answered since the last reset. */
  answeredBy(): string[] {
    return [...this.answered]
  }

  reset(): void {
    this.answered = []
  }

  async complete(model: string, opts: CompleteOptions): Promise<CompleteResult> {
    return this.tryEach((provider) => provider.complete(model, opts))
  }

  async decide(model: string, question: string, options: string[]): Promise<string> {
    return this.tryEach((provider) => provider.decide(model, question, options))
  }

  private async tryEach<T>(call: (provider: Provider) => Promise<T>): Promise<T> {
    let lastError: unknown = null
    for (const entry of this.providers) {
      try {
        const result = await call(entry.provider)
        if (!this.answered.includes(entry.label)) this.answered.push(entry.label)
        return result
      } catch (err) {
        lastError = err
      }
    }
    if (lastError instanceof Error) throw lastError
    throw new Error('every provider failed')
  }
}
