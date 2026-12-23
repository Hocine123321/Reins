import { describe, expect, it } from 'vitest'
import { FailoverProvider } from '../src/providers/failover'
import type { Provider } from '../src/providers'

function failing(): Provider {
  return {
    id: 'openrouter',
    label: 'failing',
    complete: async () => {
      throw new Error('429 rate limited')
    },
    decide: async () => {
      throw new Error('429 rate limited')
    }
  }
}

function answering(text: string): Provider {
  return {
    id: 'openrouter',
    label: 'answering',
    complete: async () => ({ text, usage: { input: 1, output: 1, cached: 0 } }),
    decide: async () => 'ask the user'
  }
}

describe('failover', () => {
  it('answers on the next provider when the first fails, and says which answered', async () => {
    const provider = new FailoverProvider([
      { label: 'OpenRouter', provider: failing() },
      { label: 'Ollama', provider: answering('done "x"\n') }
    ])

    const result = await provider.complete('anthropic/claude-sonnet-5.5', {
      system: 's',
      user: 'u',
      tier: 'worker'
    })

    expect(result.text).toBe('done "x"\n')
    expect(provider.answeredBy()).toEqual(['Ollama'])
    expect(provider.answeredBy().length).toBeLessThanOrEqual(1)
  })

  it('throws the last failure when every provider fails', async () => {
    const provider = new FailoverProvider([{ label: 'OpenRouter', provider: failing() }])
    await expect(
      provider.complete('anthropic/claude-sonnet-5.5', { system: 's', user: 'u', tier: 'worker' })
    ).rejects.toThrow(/rate limited/)
  })
})
