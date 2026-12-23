import { describe, expect, it } from 'vitest'
import { TASKS } from '../src/tasks/tasks'
import { FixtureExecutor } from '../src/main/executors/fixture'
import { MockProvider } from '../src/providers/mock'
import { renderToDataUrl } from '../src/renderer/fixture/renderNode'
import { runSuite } from '../src/eval/runner'
import { renderReportMarkdown } from '../src/eval/report'
import { sameVendor, vendorOf, localUrlProblem, normalizeLocalUrl } from '../src/shared/routing'

describe('routing', () => {
  it('reads the vendor from a model id', () => {
    expect(vendorOf('anthropic/claude-sonnet-5.5')).toBe('anthropic')
    expect(vendorOf('Google/Gemini-4-Carbon')).toBe('google')
    expect(vendorOf('gpt-6.1-terra')).toBe('')
  })

  it('says when the verifier is the same vendor as the worker', () => {
    expect(sameVendor('anthropic/claude-sonnet-5.5', 'anthropic/claude-haiku')).toBe(true)
    expect(sameVendor('anthropic/claude-sonnet-5.5', 'google/gemini-4-carbon')).toBe(false)
    // An id with no vendor cannot be called the same vendor.
    expect(sameVendor('gpt-6.1-terra', 'gpt-6.1-terra')).toBe(false)
  })

  it('keeps the chosen routing on the run and names it in the report', async () => {
    const executor = new FixtureExecutor((d) => renderToDataUrl(d))
    const provider = new MockProvider(() => executor.currentTask?.script ?? [], 1)
    const task = TASKS.find((t) => t.id === 'T01')!
    const models = {
      worker: 'qwen/qwen3.5-9b',
      verifier: 'qwen/qwen3.5-35b-a3b',
      decider: 'qwen/qwen3.5-0.8b'
    }

    const suite = await runSuite({ tasks: [task], executor, provider, models, maxSteps: 1 })

    expect(suite.models).toEqual(models)
    const report = renderReportMarkdown(suite)
    expect(report).toContain('worker `qwen/qwen3.5-9b`')
    expect(report).toContain('verifier `qwen/qwen3.5-35b-a3b`')
    expect(report).toContain('decider `qwen/qwen3.5-0.8b`')
  }, 60_000)

  it('accepts loopback http and https, and refuses plain http to another machine', () => {
    expect(localUrlProblem('http://localhost:11434/v1')).toBeNull()
    expect(localUrlProblem('http://127.0.0.1:8000/v1')).toBeNull()
    expect(localUrlProblem('http://[::1]:1234/v1')).toBeNull()
    expect(localUrlProblem('https://models.example.com/v1')).toBeNull()

    expect(localUrlProblem('')).toMatch(/No local endpoint/)
    expect(localUrlProblem('not a url')).toMatch(/not a valid URL/)
    expect(localUrlProblem('ftp://localhost/v1')).toMatch(/http or https/)
    expect(localUrlProblem('http://example.com/v1')).toMatch(/https/)
    // The URL is shown on screen: credentials in it would be shown too.
    expect(localUrlProblem('http://user:secret@localhost:11434/v1')).toMatch(/username or password/)
    expect(normalizeLocalUrl(' http://localhost:11434/v1/ ')).toBe('http://localhost:11434/v1')
  })
})
