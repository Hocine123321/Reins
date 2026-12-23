import { describe, expect, it } from 'vitest'
import { TASKS } from '../src/tasks/tasks'
import { FixtureExecutor } from '../src/main/executors/fixture'
import { MockProvider } from '../src/providers/mock'
import { renderToDataUrl } from '../src/renderer/fixture/renderNode'
import { runSuite } from '../src/eval/runner'
import { renderReportMarkdown } from '../src/eval/report'
import { sameVendor, vendorOf } from '../src/shared/routing'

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
})
