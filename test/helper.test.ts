import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { DesktopHelper } from '../src/main/helper'

/**
 * A tiny helper that speaks the desktop helper's protocol. It is written to a
 * temp file by DesktopHelper itself — the same path a PowerShell or JXA script
 * takes — and run by this test's own node binary.
 */
const FAKE_HELPER = `
const readline = require('node:readline')
const rl = readline.createInterface({ input: process.stdin })
const reply = (obj) => process.stdout.write(JSON.stringify(obj) + '\\n')
process.stdout.write(JSON.stringify({ ready: true, version: 'fake', pid: process.pid }) + '\\n')
rl.on('line', (line) => {
  let req
  try { req = JSON.parse(line) } catch { return }
  if (req.op === 'echo') reply({ id: req.id, ok: true, result: { value: req.value } })
  else if (req.op === 'slow') setTimeout(() => reply({ id: req.id, ok: true, result: { value: req.value } }), 20)
  else if (req.op === 'fail') reply({ id: req.id, ok: false, error: 'nope' })
  else if (req.op === 'pid') reply({ id: req.id, ok: true, result: { pid: process.pid } })
  else if (req.op === 'hang') { /* never answers */ }
  else if (req.op === 'quit') { reply({ id: req.id, ok: true, result: {} }); process.exit(0) }
  else reply({ id: req.id, ok: false, error: 'unknown op: ' + req.op })
})
`

async function withHelper<T>(fn: (helper: DesktopHelper, scriptPath: string) => Promise<T>): Promise<T> {
  const dir = await mkdtemp(join(tmpdir(), 'harness-lab-helper-'))
  const scriptPath = join(dir, 'fake-helper.js')
  const helper = new DesktopHelper({
    command: process.execPath,
    args: [scriptPath],
    files: [{ path: scriptPath, content: FAKE_HELPER }],
    timeoutMs: 2000,
    startTimeoutMs: 5000
  })
  try {
    return await fn(helper, scriptPath)
  } finally {
    helper.stop()
    await rm(dir, { recursive: true, force: true })
  }
}

async function waitFor(predicate: () => boolean, ms: number): Promise<void> {
  const deadline = Date.now() + ms
  while (!predicate() && Date.now() < deadline) {
    await new Promise((resolve) => setTimeout(resolve, 10))
  }
}

describe('the desktop helper', () => {
  it('announces itself, answers JSON requests in order and reports refusals', async () => {
    await withHelper(async (helper) => {
      const hello = await helper.start()
      expect(hello['ready']).toBe(true)
      expect(hello['version']).toBe('fake')

      expect(await helper.request('echo', { value: 'hi' })).toEqual({ value: 'hi' })
      await expect(helper.request('fail')).rejects.toThrow('nope')

      // Requests are serialised: the first slow call's reply arrives first.
      const [first, second] = await Promise.all([
        helper.request('slow', { value: 1 }),
        helper.request('slow', { value: 2 })
      ])
      expect(first).toEqual({ value: 1 })
      expect(second).toEqual({ value: 2 })
    })
  }, 10_000)

  it('restarts after the process exits, rewriting its script files', async () => {
    await withHelper(async (helper) => {
      const first = await helper.request<{ pid: number }>('pid')
      await helper.request('quit')
      await waitFor(() => !helper.running, 2000)
      const second = await helper.request<{ pid: number }>('pid')
      expect(second.pid).not.toBe(first.pid)
    })
  }, 10_000)

  it('times out a stuck call, kills the helper and starts a fresh one for the next call', async () => {
    await withHelper(async (helper) => {
      await expect(helper.request('hang', {}, 60)).rejects.toThrow(/did not answer in time/)
      await waitFor(() => !helper.running, 2000)
      expect(await helper.request('echo', { value: 'again' })).toEqual({ value: 'again' })
    })
  }, 10_000)
})
