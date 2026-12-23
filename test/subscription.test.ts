import { chmod, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { subscriptionCapability, subscriptionPlan } from '../src/main/subscription'
import { FixtureExecutor } from '../src/main/executors/fixture'
import { renderToDataUrl } from '../src/renderer/fixture/renderNode'
import { runTask } from '../src/agent/runtime'
import { parsePlan } from '../src/shared/plan'
import { TASKS } from '../src/tasks/tasks'
import type { Ledger } from '../src/shared/ledger'
import type { Planner, RunResult } from '../src/shared/types'
import type { Provider } from '../src/providers'

const models = { worker: 'mock', verifier: 'mock', decider: 'mock' }
const task = TASKS.find((t) => t.id === 'T01')!

/** A provider that counts how often it is asked to plan. */
function providerCounting(calls: { plans: number }): Provider {
  return {
    id: 'openrouter',
    label: 'fake openrouter',
    complete: async (_model, opts) => {
      if (opts.system.includes('You plan a computer-use task')) calls.plans += 1
      return { text: 'PASS goal :: verified from the goal\n', usage: { input: 2, output: 2, cached: 0 } }
    },
    decide: async () => 'ask the user'
  }
}

async function runWith(planner: Planner, calls: { plans: number }): Promise<{
  ledger: Ledger
  result: RunResult
}> {
  const executor = new FixtureExecutor((d) => renderToDataUrl(d))
  let latest: Ledger | null = null
  const result = await runTask({
    task,
    executor,
    provider: providerCounting(calls),
    models,
    mode: 'harness',
    maxSteps: 1,
    planner,
    onLedger: (l) => {
      latest = l
    }
  })
  return { ledger: latest as unknown as Ledger, result }
}

async function installFakeCli(
  name: string,
  script: (dir: string) => string
): Promise<{ dir: string; saved: string | undefined }> {
  const dir = await mkdtemp(join(tmpdir(), 'harness-lab-cli-'))
  const bin = join(dir, name)
  await writeFile(bin, script(dir), 'utf8')
  await chmod(bin, 0o755)
  const saved = process.env.PATH
  process.env.PATH = `${dir}:${saved ?? ''}`
  return { dir, saved }
}

async function restoreCli(dir: string, saved: string | undefined): Promise<void> {
  if (saved === undefined) delete process.env.PATH
  else process.env.PATH = saved
  await rm(dir, { recursive: true, force: true })
}

describe('the subscription planner', () => {
  it('lists the three subscriptions and finds the CLI on the PATH', async () => {
    const { dir, saved } = await installFakeCli('claude', () => '#!/bin/sh\nexit 0\n')
    try {
      const list = await subscriptionCapability()
      expect(list.map((s) => s.id)).toEqual(['claude', 'codex', 'opencode'])
      expect(list.find((s) => s.id === 'claude')?.installed).toBe(true)
    } finally {
      await restoreCli(dir, saved)
    }
  }, 30_000)

  it('runs the CLI with the planning prompt and returns its reply', async () => {
    let promptPath = ''
    const { dir, saved } = await installFakeCli('claude', (d) => {
      promptPath = join(d, 'prompt.txt')
      return `#!/bin/sh\nprintf '%s\\n' 'ITEM B2 :: North 4120 is in B2'\nprintf '%s' "$2" > '${promptPath}'\n`
    })
    try {
      const text = await subscriptionPlan('claude', 'Put the Q1 numbers in column B')
      expect(parsePlan(text).map((i) => i.id)).toEqual(['B2'])
      // The CLI received the planning prompt and the goal verbatim.
      const prompt = await readFile(promptPath, 'utf8')
      expect(prompt).toContain('Put the Q1 numbers in column B')
      expect(prompt).toContain('ITEM <id> :: <what must become true>')
    } finally {
      await restoreCli(dir, saved)
    }
  }, 30_000)

  it('seeds the ledger from the subscription, not from the worker model', async () => {
    const calls = { plans: 0 }
    const planner: Planner = {
      label: 'Claude Code',
      plan: async () => 'ITEM B2 :: North 4120 is in B2\nITEM B3 :: South 2890 is in B3'
    }
    const { ledger, result } = await runWith(planner, calls)

    expect(ledger.items.map((i) => i.id)).toEqual(['B2', 'B3'])
    expect(result.plan?.source).toBe('planner')
    expect(calls.plans).toBe(0)
  }, 30_000)

  it('falls back to the task’s own items when the subscription call fails', async () => {
    const calls = { plans: 0 }
    const planner: Planner = {
      label: 'Codex CLI',
      plan: async () => {
        throw new Error('codex exited 1: not logged in')
      }
    }
    const { ledger, result } = await runWith(planner, calls)

    expect(ledger.items.map((i) => i.id)).toEqual(['B2', 'B3', 'B4', 'B5'])
    expect(result.plan?.source).toBe('task')
    expect(result.plan?.note).toMatch(/planner call failed/)
    expect(result.plan?.note).toMatch(/not logged in/)
  }, 30_000)
})
