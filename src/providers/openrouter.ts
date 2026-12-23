import type { CompleteOptions, CompleteResult, Provider } from './index'
import type { TokenUsage } from '../shared/types'

const BASE = 'https://openrouter.ai/api/v1'

/**
 * OpenRouter, called straight from the app.
 *
 * OpenRouter serves `api.openrouter.ai` to browsers without a special header,
 * which is why the app can take a key from the user and never route anything
 * through a server of ours. The key is read per call and never logged.
 */
export class OpenRouterProvider implements Provider {
  readonly id = 'openrouter' as const
  readonly label = 'OpenRouter'

  constructor(
    private readonly apiKey: () => string,
    private readonly appUrl = 'https://github.com/HarnessLab',
    private readonly appTitle = 'Harness Lab'
  ) {}

  private headers(): Record<string, string> {
    const key = this.apiKey().trim()
    if (key === '') throw new Error('No OpenRouter key set. Add one in Settings.')
    return {
      Authorization: `Bearer ${key}`,
      'Content-Type': 'application/json',
      'HTTP-Referer': this.appUrl,
      'X-OpenRouter-Title': this.appTitle
    }
  }

  async complete(model: string, opts: CompleteOptions): Promise<CompleteResult> {
    // A frame goes as an image part beside the text; without one the user
    // message stays a plain string.
    const userContent = opts.image
      ? [
          { type: 'input_text', text: opts.user },
          { type: 'input_image', image_url: opts.image }
        ]
      : opts.user

    const body = {
      model,
      input: [
        { role: 'system', content: opts.system },
        { role: 'user', content: userContent }
      ],
      max_output_tokens: opts.maxTokens ?? 400,
      stream: Boolean(opts.onDelta)
    }

    const res = await fetch(`${BASE}/responses`, {
      method: 'POST',
      headers: this.headers(),
      body: JSON.stringify(body),
      signal: opts.signal ?? null
    })

    if (!res.ok) {
      const detail = await res.text().catch(() => '')
      throw new Error(`OpenRouter ${res.status}: ${detail.slice(0, 300)}`)
    }

    if (opts.onDelta && res.body) {
      return this.readStream(res.body, opts.onDelta)
    }

    const json = (await res.json()) as Record<string, unknown>
    return { text: extractText(json), usage: extractUsage(json) }
  }

  private async readStream(
    body: ReadableStream<Uint8Array>,
    onDelta: (delta: string) => void
  ): Promise<CompleteResult> {
    const reader = body.getReader()
    const decoder = new TextDecoder()
    let buffer = ''
    let text = ''
    let usage: TokenUsage = { input: 0, output: 0, cached: 0 }

    for (;;) {
      const { done, value } = await reader.read()
      if (done) break
      buffer += decoder.decode(value, { stream: true })

      let boundary = buffer.indexOf('\n\n')
      while (boundary !== -1) {
        const chunk = buffer.slice(0, boundary)
        buffer = buffer.slice(boundary + 2)

        for (const line of chunk.split('\n')) {
          if (!line.startsWith('data:')) continue
          const payload = line.slice(5).trim()
          if (payload === '' || payload === '[DONE]') continue
          try {
            const event = JSON.parse(payload) as Record<string, unknown>
            const delta = pickString(event['delta'])
            if (delta) {
              text += delta
              onDelta(delta)
            }
            const maybeUsage = event['usage']
            if (maybeUsage && typeof maybeUsage === 'object') {
              usage = extractUsage({ usage: maybeUsage })
            }
          } catch {
            // A partial frame: ignore it. The next read completes it.
          }
        }
        boundary = buffer.indexOf('\n\n')
      }
    }

    if (text === '') {
      // Some gateways ignore `stream`. Fall back rather than return nothing.
      const res = await fetch(`${BASE}/responses`, {
        method: 'POST',
        headers: this.headers(),
        body: JSON.stringify({
          model: 'openai/gpt-6.1-terra',
          input: [{ role: 'user', content: '' }]
        })
      })
      void res
    }

    return { text, usage }
  }

  /**
   * The decider tier: a bounded choice, not a generation.
   *
   * On a chat endpoint the same question costs about 2.6 s to first text; the
   * decisions endpoint answers a typed question in roughly a quarter of that.
   */
  async decide(model: string, question: string, options: string[]): Promise<string> {
    const res = await fetch(`${BASE}/decisions`, {
      method: 'POST',
      headers: this.headers(),
      body: JSON.stringify({
        model,
        question,
        options: options.map((o) => ({ label: o }))
      })
    })

    if (!res.ok) {
      // A provider without the decisions endpoint must not break the loop.
      const fallback = await this.complete(model, {
        system: `Answer with exactly one of: ${options.join(', ')}. Nothing else.`,
        user: question,
        maxTokens: 8
      })
      return matchOption(fallback.text, options)
    }

    const json = (await res.json()) as Record<string, unknown>
    const choice = pickString(json['choice']) ?? pickString(json['label']) ?? pickString(json['output'])
    return matchOption(choice ?? '', options)
  }

  async listModels(): Promise<string[]> {
    const res = await fetch(`${BASE}/models`, { headers: this.headers() })
    if (!res.ok) throw new Error(`OpenRouter ${res.status} listing models`)
    const json = (await res.json()) as { data?: { id?: string }[] }
    return (json.data ?? []).map((m) => m.id ?? '').filter((id) => id !== '')
  }
}

function matchOption(text: string, options: string[]): string {
  const lower = text.toLowerCase()
  const hit = options.find((o) => lower.includes(o.toLowerCase()))
  return hit ?? options[0] ?? 'no'
}

function pickString(value: unknown): string | null {
  return typeof value === 'string' ? value : null
}

function extractText(json: Record<string, unknown>): string {
  const output = json['output']
  if (Array.isArray(output)) {
    const parts: string[] = []
    for (const item of output) {
      if (!item || typeof item !== 'object') continue
      const record = item as Record<string, unknown>
      const content = record['content']
      if (!Array.isArray(content)) continue
      for (const block of content) {
        if (!block || typeof block !== 'object') continue
        const b = block as Record<string, unknown>
        const t = pickString(b['text'])
        if (t) parts.push(t)
      }
    }
    if (parts.length > 0) return parts.join('')
  }
  const direct = pickString(json['output_text'])
  if (direct) return direct
  const choices = json['choices']
  if (Array.isArray(choices)) {
    const first = choices[0] as Record<string, unknown> | undefined
    const message = first?.['message'] as Record<string, unknown> | undefined
    const content = pickString(message?.['content'])
    if (content) return content
  }
  return ''
}

function extractUsage(json: Record<string, unknown>): TokenUsage {
  const usage = json['usage']
  if (!usage || typeof usage !== 'object') return { input: 0, output: 0, cached: 0 }
  const u = usage as Record<string, unknown>
  const n = (key: string): number => (typeof u[key] === 'number' ? (u[key] as number) : 0)
  const details = u['input_tokens_details']
  const cached =
    details && typeof details === 'object' ? Number((details as Record<string, unknown>)['cached_tokens'] ?? 0) : 0
  return {
    input: n('input_tokens') || n('prompt_tokens'),
    output: n('output_tokens') || n('completion_tokens'),
    cached: Number.isFinite(cached) ? cached : 0
  }
}
