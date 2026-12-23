import type { CompleteOptions, CompleteResult, Provider } from './index'
import { matchOption } from './index'
import type { TokenUsage } from '../shared/types'
import { localUrlProblem, normalizeLocalUrl } from '../shared/routing'

/**
 * A local model behind an OpenAI-compatible endpoint — Ollama, vLLM, LM Studio.
 *
 * Every one of them serves the same two routes: `GET /models` and
 * `POST /chat/completions`. There is no `/responses` and no `/decisions` here,
 * so the decider's bounded question goes through the chat route with a cap of
 * a handful of tokens.
 *
 * The URL is checked on every call and the request is sent with
 * `redirect: 'error'`: the screen travels in these requests, and a redirect
 * would carry it to an address the URL does not name. A remote endpoint must
 * be https. The optional key is read per call and never logged.
 */
export class LocalProvider implements Provider {
  readonly id = 'local' as const
  readonly label = 'Local endpoint'

  constructor(
    private readonly baseUrl: () => string,
    /** Optional — a local endpoint usually needs no key. */
    private readonly apiKey: () => string = () => ''
  ) {}

  private base(): string {
    const raw = this.baseUrl()
    const problem = localUrlProblem(raw)
    if (problem !== null) throw new Error(problem)
    return normalizeLocalUrl(raw)
  }

  private headers(): Record<string, string> {
    const headers: Record<string, string> = { 'Content-Type': 'application/json' }
    const key = this.apiKey().trim()
    if (key !== '') headers['Authorization'] = `Bearer ${key}`
    return headers
  }

  async complete(model: string, opts: CompleteOptions): Promise<CompleteResult> {
    const base = this.base()
    // A frame goes as an image part beside the text, the way OpenRouter's
    // responses route takes it; without one the user message stays a string.
    const userContent = opts.image
      ? [
          { type: 'text', text: opts.user },
          { type: 'image_url', image_url: { url: opts.image } }
        ]
      : opts.user

    const body = {
      model,
      messages: [
        { role: 'system', content: opts.system },
        { role: 'user', content: userContent }
      ],
      max_tokens: opts.maxTokens ?? 400,
      stream: Boolean(opts.onDelta),
      // Ask for the usage chunk on a stream, so a local run still counts its
      // tokens. A server that ignores this simply sends none, and none is
      // recorded — the count is never invented.
      ...(opts.onDelta ? { stream_options: { include_usage: true } } : {})
    }

    const res = await fetch(`${base}/chat/completions`, {
      method: 'POST',
      headers: this.headers(),
      body: JSON.stringify(body),
      redirect: 'error',
      signal: opts.signal ?? null
    })

    if (!res.ok) {
      const detail = await res.text().catch(() => '')
      throw new Error(`Local ${res.status}: ${detail.slice(0, 300)}`)
    }

    const kind = res.headers.get('content-type') ?? ''
    if (opts.onDelta && res.body && kind.includes('text/event-stream')) {
      return this.readStream(res.body, opts.onDelta)
    }

    // A server that ignored `stream` returns the whole reply as JSON; the
    // text is then handed over in one piece rather than dropped.
    const json = (await res.json()) as Record<string, unknown>
    const result = { text: chatText(json), usage: chatUsage(json) }
    if (opts.onDelta && result.text !== '') opts.onDelta(result.text)
    return result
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

      let boundary = buffer.indexOf('\n')
      while (boundary !== -1) {
        const line = buffer.slice(0, boundary).trim()
        buffer = buffer.slice(boundary + 1)
        boundary = buffer.indexOf('\n')
        if (!line.startsWith('data:')) continue
        const payload = line.slice(5).trim()
        if (payload === '' || payload === '[DONE]') continue
        try {
          const event = JSON.parse(payload) as Record<string, unknown>
          const delta = chatDelta(event)
          if (delta !== '') {
            text += delta
            onDelta(delta)
          }
          const reported = chatUsage(event)
          if (reported.input > 0 || reported.output > 0 || reported.cached > 0) usage = reported
        } catch {
          // A partial line: ignored until the rest arrives.
        }
      }
    }

    return { text, usage }
  }

  async decide(model: string, question: string, options: string[]): Promise<string> {
    // There is no /decisions route here: the same bounded question goes
    // through the chat route with a cap of a handful of tokens.
    const answer = await this.complete(model, {
      system: `Answer with exactly one of: ${options.join(', ')}. Nothing else.`,
      user: question,
      maxTokens: 8,
      tier: 'decider'
    })
    return matchOption(answer.text, options)
  }

  async listModels(): Promise<string[]> {
    const res = await fetch(`${this.base()}/models`, { headers: this.headers(), redirect: 'error' })
    if (!res.ok) throw new Error(`Local ${res.status} listing models`)
    const json = (await res.json()) as { data?: { id?: string }[] }
    return (json.data ?? []).map((m) => m.id ?? '').filter((id) => id !== '')
  }
}

/** The text of a chat-completions reply: `choices[0].message.content`. */
function chatText(json: Record<string, unknown>): string {
  const choices = json['choices']
  if (!Array.isArray(choices)) return ''
  const first = choices[0] as Record<string, unknown> | undefined
  const message = first?.['message'] as Record<string, unknown> | undefined
  const content = message?.['content']
  return typeof content === 'string' ? content : ''
}

/** The text of one streamed chunk: `choices[0].delta.content`. */
function chatDelta(event: Record<string, unknown>): string {
  const choices = event['choices']
  if (!Array.isArray(choices)) return ''
  const first = choices[0] as Record<string, unknown> | undefined
  const raw = first?.['delta']
  if (!raw || typeof raw !== 'object') return ''
  const content = (raw as Record<string, unknown>)['content']
  return typeof content === 'string' ? content : ''
}

/**
 * Usage as OpenAI-compatible servers report it: `prompt_tokens`,
 * `completion_tokens`, and the cached share under `prompt_tokens_details`.
 */
function chatUsage(json: Record<string, unknown>): TokenUsage {
  const usage = json['usage']
  if (!usage || typeof usage !== 'object') return { input: 0, output: 0, cached: 0 }
  const u = usage as Record<string, unknown>
  const n = (key: string): number => (typeof u[key] === 'number' ? (u[key] as number) : 0)
  const details = u['prompt_tokens_details']
  const cached =
    details && typeof details === 'object'
      ? Number((details as Record<string, unknown>)['cached_tokens'] ?? 0)
      : 0
  return {
    input: n('prompt_tokens'),
    output: n('completion_tokens'),
    cached: Number.isFinite(cached) ? cached : 0
  }
}
