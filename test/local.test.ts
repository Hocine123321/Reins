import { afterEach, describe, expect, it, vi } from 'vitest'
import { TASKS } from '../src/tasks/tasks'
import { FixtureExecutor } from '../src/main/executors/fixture'
import { renderToDataUrl } from '../src/renderer/fixture/renderNode'
import { runTask } from '../src/agent/runtime'
import { LocalProvider } from '../src/providers/local'
import type { Ledger } from '../src/shared/ledger'

const task = TASKS.find((t) => t.id === 'T01')!
const BASE = 'http://127.0.0.1:11434/v1'
const models = { worker: 'qwen3.5:9b', verifier: 'qwen3.5-35b-a3b', decider: 'qwen3.5-0.8b' }
const FRAME = 'data:image/png;base64,iVBORw0KGgo='

afterEach(() => {
  vi.unstubAllGlobals()
})

function json(payload: unknown): Response {
  return new Response(JSON.stringify(payload), {
    status: 200,
    headers: { 'content-type': 'application/json' }
  })
}

describe('the local endpoint', () => {
  it('sends the call to /chat/completions with the frame, and reads the usage the server reports', async () => {
    const urls: string[] = []
    let sent: Record<string, unknown> = {}
    vi.stubGlobal('fetch', async (input: unknown, init?: RequestInit): Promise<Response> => {
      urls.push(String(input))
      sent = JSON.parse(String(init?.body ?? '{}')) as Record<string, unknown>
      return json({
        choices: [{ message: { content: 'done "x"\n' } }],
        usage: { prompt_tokens: 120, completion_tokens: 7, prompt_tokens_details: { cached_tokens: 100 } }
      })
    })

    const provider = new LocalProvider(() => BASE)
    const result = await provider.complete('qwen3.5:9b', {
      system: 's',
      user: 'u',
      tier: 'worker',
      image: FRAME
    })

    expect(urls).toEqual(['http://127.0.0.1:11434/v1/chat/completions'])
    expect(sent['model']).toBe('qwen3.5:9b')
    const messages = sent['messages'] as { role: string; content: unknown }[]
    expect(messages[0]?.content).toBe('s')
    const content = messages[1]?.content as { type: string; image_url?: { url: string } }[]
    expect(content[1]?.type).toBe('image_url')
    expect(content[1]?.image_url?.url).toBe(FRAME)
    expect(result.text).toBe('done "x"\n')
    expect(result.usage).toEqual({ input: 120, output: 7, cached: 100 })
    expect(urls.some((u) => u.includes('openrouter'))).toBe(false)
  })

  it('streams the reply as the server writes it, with the usage chunk', async () => {
    const chunks = [
      'data: {"choices":[{"delta":{"content":"wait 0\\n"}}]}\n\n',
      'data: {"choices":[{"delta":{"content":"done \\"x\\"\\n"}}]}\n\n',
      'data: {"choices":[],"usage":{"prompt_tokens":90,"completion_tokens":12}}\n\n',
      'data: [DONE]\n\n'
    ]
    vi.stubGlobal('fetch', async (): Promise<Response> => {
      const encoder = new TextEncoder()
      const body = new ReadableStream<Uint8Array>({
        start(controller) {
          for (const chunk of chunks) controller.enqueue(encoder.encode(chunk))
          controller.close()
        }
      })
      return new Response(body, { status: 200, headers: { 'content-type': 'text/event-stream' } })
    })

    const provider = new LocalProvider(() => BASE)
    const deltas: string[] = []
    const result = await provider.complete('qwen3.5:9b', {
      system: 's',
      user: 'u',
      tier: 'worker',
      onDelta: (delta) => deltas.push(delta)
    })

    expect(deltas).toEqual(['wait 0\n', 'done "x"\n'])
    expect(result.text).toBe('wait 0\ndone "x"\n')
    expect(result.usage).toEqual({ input: 90, output: 12, cached: 0 })
  })

  it('asks the decider through the chat route with a tiny cap, and lists its models', async () => {
    const bodies: Record<string, unknown>[] = []
    const urls: string[] = []
    vi.stubGlobal('fetch', async (input: unknown, init?: RequestInit): Promise<Response> => {
      const url = String(input)
      urls.push(url)
      if (url.endsWith('/models')) {
        return json({ data: [{ id: 'qwen3.5:9b' }, { id: 'qwen3.5-35b-a3b' }] })
      }
      bodies.push(JSON.parse(String(init?.body ?? '{}')) as Record<string, unknown>)
      return json({ choices: [{ message: { content: 'try once more' } }] })
    })

    const provider = new LocalProvider(() => BASE)
    const choice = await provider.decide('qwen3.5-0.8b', 'Try once more, or ask the user?', [
      'ask the user',
      'try once more'
    ])

    expect(choice).toBe('try once more')
    expect(bodies[0]?.['max_tokens']).toBe(8)
    expect(bodies[0]?.['model']).toBe('qwen3.5-0.8b')
    expect(await provider.listModels()).toEqual(['qwen3.5:9b', 'qwen3.5-35b-a3b'])
    expect(urls).toEqual(['http://127.0.0.1:11434/v1/chat/completions', 'http://127.0.0.1:11434/v1/models'])
  })

  it('runs the worker with zero OpenRouter calls', async () => {
    const executor = new FixtureExecutor((d) => renderToDataUrl(d))
    const urls: string[] = []
    let cursor = 0
    const script = task.script

    vi.stubGlobal('fetch', async (input: unknown, init?: RequestInit): Promise<Response> => {
      urls.push(String(input))
      const body = JSON.parse(String(init?.body ?? '{}')) as {
        messages?: { role?: string; content?: unknown }[]
        stream?: boolean
      }
      const system = String(body.messages?.[0]?.content ?? '')

      if (system.includes('You plan a computer-use task')) {
        return json({
          choices: [
            {
              message: {
                content:
                  'ITEM B2 :: North 4120 is in B2\nITEM B3 :: South 2890 is in B3\n' +
                  'ITEM B4 :: East 3410 is in B4\nITEM B5 :: West 1975 is in B5\n'
              }
            }
          ]
        })
      }
      if (system.includes('You are an independent verifier')) {
        return json({
          choices: [{ message: { content: 'PASS goal :: the sheet shows B2=4120, B3=2890, B4=3410, B5=1975\n' } }],
          usage: { prompt_tokens: 50, completion_tokens: 10 }
        })
      }

      const line = script[cursor] ?? ''
      cursor += 1
      if (body.stream === true) {
        const text = line === '' ? '' : `${line}\n`
        const sse =
          `data: ${JSON.stringify({ choices: [{ delta: { content: text } }] })}\n\n` +
          `data: ${JSON.stringify({ choices: [], usage: { prompt_tokens: 10, completion_tokens: 2 } })}\n\n` +
          'data: [DONE]\n\n'
        return new Response(sse, { status: 200, headers: { 'content-type': 'text/event-stream' } })
      }
      return json({ choices: [{ message: { content: `${line}\n` } }] })
    })

    let latest: Ledger | null = null
    const result = await runTask({
      task,
      executor,
      provider: new LocalProvider(() => BASE),
      models,
      mode: 'harness',
      maxSteps: 30,
      onLedger: (l) => {
        latest = l
      }
    })

    expect(result.passed).toBe(true)
    expect(result.verifierRejected).toBe(false)
    expect(result.verdict?.pass).toBe(true)
    // The first press targets the already-selected cell, so the unchanged-screen
    // retry folds the following type into the same step.
    expect(result.steps).toHaveLength(script.length - 1)
    expect(result.steps[0]?.retried).toBe(true)
    expect(result.steps.flatMap((s) => s.commands)).toHaveLength(script.length)
    const ledger = latest as unknown as Ledger
    expect(ledger.items.map((i) => i.id)).toEqual(['B2', 'B3', 'B4', 'B5'])
    expect(ledger.items.every((i) => i.status === 'done')).toBe(true)
    expect(cursor).toBe(script.length)
    expect(urls.length).toBeGreaterThan(0)
    expect(urls.every((u) => u.startsWith(`${BASE}/`))).toBe(true)
    expect(urls.some((u) => u.includes('openrouter'))).toBe(false)
  }, 60_000)
})
