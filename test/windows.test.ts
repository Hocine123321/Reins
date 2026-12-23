import { chmod, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { WindowsExecutor } from '../src/main/executors/windows'
import { inputFromHandshake, parseInput, parseProbe, probeFromHandshake } from '../src/main/windows/powershell'
import { inputCall, parseChord } from '../src/main/input'
import { scoreTask } from '../src/agent/score'
import { TASKS } from '../src/tasks/tasks'

const PROBE = 'PROBE 1 0,0 1920,1080 5.1.22621.4249'

/**
 * A fake PowerShell daemon for the Linux test runner: it speaks the long-lived
 * helper protocol — one ready JSON line on start, then one JSON reply per
 * request line — and writes a minimal PNG header (1920×1080) where a capture
 * request names its output.
 */
const FAKE_DAEMON = `
const fs = require('node:fs')
const readline = require('node:readline')
const probeText = process.env.HARNESS_PS_PROBE || 'PROBE 1 0,0 1920,1080 5.1.22621.4249'
const m = /^PROBE\\s+(-?\\d+)\\s+(-?\\d+),(-?\\d+)\\s+(\\d+),(\\d+)\\s+(\\S+)/.exec(probeText) || [null, '1', '0', '0', '1920', '1080', '5.1']
const rawInput = process.env.HARNESS_PS_INPUT || 'ok'
const input = rawInput === 'ok'
  ? { ok: true, detail: 'SendInput answered' }
  : { ok: false, detail: rawInput.replace(/^refused:\\s*/, '') }
process.stdout.write(JSON.stringify({
  ready: true,
  version: m[6],
  session: Number(m[1]),
  origin: { x: Number(m[2]), y: Number(m[3]) },
  size: { w: Number(m[4]), h: Number(m[5]) },
  input
}) + '\\n')
const rl = readline.createInterface({ input: process.stdin })
const reply = (obj) => process.stdout.write(JSON.stringify(obj) + '\\n')
rl.on('line', (line) => {
  let req
  try { req = JSON.parse(line) } catch { return }
  if (process.env.HARNESS_PS_LOG) fs.appendFileSync(process.env.HARNESS_PS_LOG, JSON.stringify(req) + '\\n')
  const id = req.id
  if (req.op === 'capture') {
    fs.writeFileSync(req.path, Buffer.from('89504e470d0a1a0a0000000d494844520000078000000438', 'hex'))
    reply({ id, ok: true, result: { width: 1920, height: 1080 } })
  } else if (['move','click','drag','scroll','type','key','release'].includes(req.op)) {
    if (process.env.HARNESS_PS_REFUSED) reply({ id, ok: false, error: process.env.HARNESS_PS_REFUSED })
    else reply({ id, ok: true, result: { note: 'ok' } })
  } else if (req.op === 'idle') {
    reply({ id, ok: true, result: { idleMs: Number(process.env.HARNESS_PS_IDLE || '1000') } })
  } else if (req.op === 'elements') {
    reply({ id, ok: true, result: { elements: [{ role: 'button', name: 'Save', x: 100, y: 200, w: 80, h: 30 }] } })
  } else if (req.op === 'probe') {
    reply({ id, ok: true, result: { session: Number(m[1]), origin: { x: Number(m[2]), y: Number(m[3]) }, size: { w: Number(m[4]), h: Number(m[5]) }, version: m[6] } })
  } else if (req.op === 'quit') {
    reply({ id, ok: true, result: {} })
    process.exit(0)
  } else {
    reply({ id, ok: false, error: 'unknown op: ' + req.op })
  }
})
`

async function withFakePowerShell(
  env: Record<string, string>,
  fn: (ctx: { log: string }) => Promise<void>
): Promise<void> {
  const dir = await mkdtemp(join(tmpdir(), 'harness-lab-win-'))
  const daemon = join(dir, 'daemon.js')
  await writeFile(daemon, FAKE_DAEMON, 'utf8')
  const fake = join(dir, 'powershell.exe')
  await writeFile(fake, `#!/bin/sh\nexec "${process.execPath}" "$HARNESS_PS_DAEMON"\n`, 'utf8')
  await chmod(fake, 0o755)
  const log = join(dir, 'requests.log')

  const saved: Record<string, string | undefined> = {
    PATH: process.env.PATH,
    HARNESS_PS_DAEMON: process.env.HARNESS_PS_DAEMON,
    HARNESS_PS_LOG: process.env.HARNESS_PS_LOG,
    HARNESS_PS_PROBE: process.env.HARNESS_PS_PROBE,
    HARNESS_PS_INPUT: process.env.HARNESS_PS_INPUT,
    HARNESS_PS_REFUSED: process.env.HARNESS_PS_REFUSED,
    HARNESS_PS_IDLE: process.env.HARNESS_PS_IDLE
  }
  process.env.PATH = `${dir}:${saved.PATH ?? ''}`
  process.env.HARNESS_PS_DAEMON = daemon
  process.env.HARNESS_PS_LOG = log
  delete process.env.HARNESS_PS_REFUSED
  for (const [key, value] of Object.entries(env)) process.env[key] = value

  try {
    await fn({ log })
  } finally {
    for (const [key, value] of Object.entries(saved)) {
      if (value === undefined) delete process.env[key]
      else process.env[key] = value
    }
    await rm(dir, { recursive: true, force: true })
  }
}

async function logged(log: string): Promise<Record<string, unknown>[]> {
  const text = await readFile(log, 'utf8')
  return text
    .split('\n')
    .filter((line) => line.trim() !== '')
    .map((line) => JSON.parse(line) as Record<string, unknown>)
}

describe('the Windows probe', () => {
  it('reads the session, the virtual screen and the PowerShell version', () => {
    expect(parseProbe(PROBE)).toEqual({
      session: 1,
      origin: { x: 0, y: 0 },
      size: { width: 1920, height: 1080 },
      version: '5.1.22621.4249'
    })
    expect(parseProbe('PROBE 0 -1920,-200 3840,1080 5.1')).toEqual({
      session: 0,
      origin: { x: -1920, y: -200 },
      size: { width: 3840, height: 1080 },
      version: '5.1'
    })
    expect(parseProbe('nothing here')).toBeNull()
  })

  it('reads an answered SendInput and a refused one apart', () => {
    expect(parseInput(`${PROBE}\nINPUT ok\n`)).toEqual({ ok: true, detail: 'SendInput answered' })
    expect(parseInput(`${PROBE}\nINPUT refused: SendInput was refused (error 5).\n`)).toEqual({
      ok: false,
      detail: 'SendInput was refused (error 5).'
    })
    expect(parseInput(PROBE)).toBeNull()
  })

  it('reads the long-lived helper’s handshake', () => {
    const hello = {
      ready: true,
      version: '5.1.22621.4249',
      session: 1,
      origin: { x: 0, y: 0 },
      size: { w: 1920, h: 1080 },
      input: { ok: true, detail: 'SendInput answered' }
    }
    expect(probeFromHandshake(hello)).toEqual({
      session: 1,
      origin: { x: 0, y: 0 },
      size: { width: 1920, height: 1080 },
      version: '5.1.22621.4249'
    })
    expect(inputFromHandshake(hello)).toEqual({ ok: true, detail: 'SendInput answered' })
    expect(probeFromHandshake({ ready: true })).toBeNull()
  })

  it('splits a chord into modifiers and a key', () => {
    expect(parseChord('ctrl+shift+t')).toEqual({ kind: 'key', mods: 'ctrl,shift', key: 't' })
    expect(parseChord('enter')).toEqual({ kind: 'key', mods: '', key: 'enter' })
    expect(parseChord('ctrl++')).toEqual({ kind: 'key', mods: 'ctrl', key: 'plus' })
    expect(parseChord('super+alt+left')).toEqual({ kind: 'key', mods: 'win,alt', key: 'left' })
    expect(parseChord('  ')).toBeNull()

    expect(inputCall({ verb: 'click', x: 640, y: 400, button: 'right', times: 2 })).toEqual({
      kind: 'click',
      x: 640,
      y: 400,
      button: 'right',
      times: 2
    })
    expect(inputCall({ verb: 'double', x: 10, y: 20 })).toEqual({
      kind: 'click',
      x: 10,
      y: 20,
      button: 'left',
      times: 2
    })
    expect(inputCall({ verb: 'press', target: 'x' })).toBeNull()
  })
})

describe('the Windows executor', () => {
  it('reports the capability from a probe and a real frame', async () => {
    await withFakePowerShell({ HARNESS_PS_PROBE: PROBE }, async () => {
      const executor = new WindowsExecutor('win32')
      try {
        const capability = await executor.capability()

        expect(capability.kind).toBe('windows')
        expect(capability.problems).toEqual([])
        expect(capability.checks.every((check) => check.ok)).toBe(true)
        expect(capability.checks.find((check) => check.label === 'PowerShell')?.detail).toContain(
          '5.1.22621.4249'
        )
        expect(capability.checks.find((check) => check.label === 'Session')?.detail).toContain(
          'interactive session 1'
        )
        const capture = capability.checks.find((check) => check.label === 'Capture')
        expect(capture?.detail).toContain('CopyFromScreen')
        expect(capture?.detail).toContain('1920×1080')
        expect(capability.checks.find((check) => check.label === 'Input')?.detail).toContain('SendInput')
      } finally {
        executor.stop()
      }
    })
  }, 30_000)

  it('refuses a process in session 0 and says why', async () => {
    await withFakePowerShell({ HARNESS_PS_PROBE: 'PROBE 0 0,0 1280,720 5.1' }, async () => {
      const executor = new WindowsExecutor('win32')
      try {
        const capability = await executor.capability()

        expect(capability.kind).toBe('unavailable')
        expect(capability.problems.join(' ')).toMatch(/session 0/)
        expect(capability.checks.find((check) => check.label === 'Session')?.ok).toBe(false)
      } finally {
        executor.stop()
      }
    })
  }, 30_000)

  it('reports a refused SendInput as an input problem', async () => {
    await withFakePowerShell(
      {
        HARNESS_PS_PROBE: PROBE,
        HARNESS_PS_INPUT:
          'refused: SendInput was refused (error 0). The desktop may be in a session this process cannot reach.'
      },
      async () => {
        const executor = new WindowsExecutor('win32')
        try {
          const capability = await executor.capability()

          expect(capability.kind).toBe('unavailable')
          expect(capability.problems.join(' ')).toMatch(/input failed/)
          expect(capability.problems.join(' ')).toMatch(/refused \(error 0\)/)
        } finally {
          executor.stop()
        }
      }
    )
  }, 30_000)

  it('refuses on another platform, and when PowerShell is not found', async () => {
    const elsewhere = await new WindowsExecutor('linux').capability()
    expect(elsewhere.kind).toBe('unavailable')
    expect(elsewhere.problems.join(' ')).toMatch(/not Windows \(linux\)/)
    expect(elsewhere.checks.find((check) => check.label === 'Platform')?.ok).toBe(false)

    const saved = process.env.PATH
    process.env.PATH = '/nonexistent-harness-lab'
    try {
      const executor = new WindowsExecutor('win32')
      try {
        const missing = await executor.capability()
        expect(missing.kind).toBe('unavailable')
        expect(missing.problems.join(' ')).toMatch(/Windows PowerShell did not answer/)
        expect(missing.checks.find((check) => check.label === 'PowerShell')?.detail).toMatch(
          /powershell\.exe was not found/i
        )
      } finally {
        executor.stop()
      }
    } finally {
      if (saved === undefined) delete process.env.PATH
      else process.env.PATH = saved
    }
  }, 30_000)

  it('sends each input command through the long-lived helper', async () => {
    await withFakePowerShell({}, async ({ log }) => {
      const executor = new WindowsExecutor('win32')
      try {
        const click = await executor.act({ verb: 'click', x: 640, y: 400 })
        expect(click.ok).toBe(true)
        expect(click.note).toBe('SendInput click 640 400 left')

        const right = await executor.act({ verb: 'click', x: 10, y: 20, button: 'right', times: 2 })
        expect(right.note).toBe('SendInput click 10 20 right x2')

        const typed = await executor.act({ verb: 'type', text: "héllo 'world'" })
        expect(typed.ok).toBe(true)

        const key = await executor.act({ verb: 'key', keys: 'ctrl+shift+t' })
        expect(key.note).toBe('SendInput key ctrl+shift+t')

        const drag = await executor.act({ verb: 'drag', x1: 1, y1: 2, x2: 3, y2: 4 })
        expect(drag.note).toBe('SendInput drag 1 2 3 4')

        const scroll = await executor.act({ verb: 'scroll', x: 5, y: 6, dx: 0, dy: -2 })
        expect(scroll.ok).toBe(true)

        const released = await executor.act({ verb: 'release' })
        expect(released.note).toBe('SendInput release')

        const requests = await logged(log)
        const clicks = requests.filter((r) => r['op'] === 'click')
        expect(clicks[0]).toMatchObject({ x: 640, y: 400, button: 'left', times: 1 })
        expect(clicks[1]).toMatchObject({ x: 10, y: 20, button: 'right', times: 2 })
        const types = requests.filter((r) => r['op'] === 'type')
        expect(types[0]?.['textB64']).toBe(Buffer.from("héllo 'world'", 'utf8').toString('base64'))
        expect(requests.find((r) => r['op'] === 'key')).toMatchObject({ mods: 'ctrl,shift', key: 't' })
        expect(requests.find((r) => r['op'] === 'drag')).toMatchObject({ x1: 1, y1: 2, x2: 3, y2: 4 })
        expect(requests.find((r) => r['op'] === 'scroll')).toMatchObject({ x: 5, y: 6, dx: 0, dy: -2 })
        expect(requests.some((r) => r['op'] === 'release')).toBe(true)
        // Every request carried an id, and the daemon was started once.
        expect(requests.every((r) => typeof r['id'] === 'number')).toBe(true)
      } finally {
        executor.stop()
      }
    })
  }, 30_000)

  it('reports a refused SendInput in the helper’s words', async () => {
    await withFakePowerShell({ HARNESS_PS_REFUSED: 'SendInput was refused (error 5).' }, async () => {
      const executor = new WindowsExecutor('win32')
      try {
        const result = await executor.act({ verb: 'click', x: 1, y: 2 })
        expect(result.ok).toBe(false)
        expect(result.note).toBe('SendInput was refused (error 5).')
      } finally {
        executor.stop()
      }
    })
  }, 30_000)

  it('reads a frame from the helper, and counts the frames', async () => {
    await withFakePowerShell({}, async () => {
      const executor = new WindowsExecutor('win32')
      try {
        const first = await executor.screenshot()
        const second = await executor.screenshot()

        expect(first.dataUrl.startsWith('data:image/png;base64,')).toBe(true)
        expect(first.width).toBe(1920)
        expect(first.height).toBe(1080)
        expect(first.frameId).toBe(1)
        expect(second.frameId).toBe(2)
      } finally {
        executor.stop()
      }
    })
  }, 30_000)

  it('grounds elements through UI Automation and clicks the centre of an element id', async () => {
    await withFakePowerShell({ HARNESS_PS_PROBE: PROBE, HARNESS_PS_IDLE: '1234' }, async ({ log }) => {
      const executor = new WindowsExecutor('win32')
      try {
        await executor.capability()
        const elements = await executor.elements()
        expect(elements).toEqual([
          {
            id: 'e1',
            app: 'desktop',
            role: 'button',
            name: 'Save',
            rect: { x: 100, y: 200, w: 80, h: 30 }
          }
        ])

        const found = await executor.act({ verb: 'find', description: 'save' })
        expect(found.ok).toBe(true)
        expect(found.note).toBe('found #e1 "Save"')

        const pressed = await executor.act({ verb: 'press', target: 'e1' })
        expect(pressed.ok).toBe(true)
        expect(pressed.note).toBe('pressed #e1 "Save" at 140 215')

        const focused = await executor.act({ verb: 'focus', target: 'Save' })
        expect(focused.ok).toBe(true)
        expect(focused.note).toMatch(/^focused #e1 "Save"/)

        const requests = await logged(log)
        const clicks = requests.filter((r) => r['op'] === 'click')
        expect(clicks[0]).toMatchObject({ x: 140, y: 215 })
        expect(await executor.idleMs()).toBe(1234)
      } finally {
        executor.stop()
      }
    })
  }, 30_000)

  it('answers the non-input verbs without a process, and says there is no element tree', async () => {
    const executor = new WindowsExecutor('linux')

    expect((await executor.act({ verb: 'wait', ms: 1 })).note).toBe('waited 1ms')
    expect((await executor.act({ verb: 'done', summary: 'saved' })).note).toBe('done: saved')
    expect((await executor.act({ verb: 'abort', reason: 'stopped' })).note).toBe('aborted: stopped')

    const find = await executor.act({ verb: 'find', description: 'the Save button' })
    expect(find.ok).toBe(false)
    expect(find.note).toMatch(/no element tree/)
    expect((await executor.act({ verb: 'press', target: 'btn-save' })).ok).toBe(false)
    expect((await executor.act({ verb: 'focus', target: 'field' })).ok).toBe(false)

    expect(await executor.elements()).toEqual([])
    expect(await executor.idleMs()).toBeNull()
    expect(await executor.describe()).toBe('')
    expect(await executor.snapshot()).toEqual({ kind: 'windows' })
    expect(await executor.stats()).toEqual({ noChangeClicks: 0, interrupts: 0 })
  })

  it('scores a Windows snapshot as “not scored”', () => {
    const task = TASKS.find((t) => t.id === 'T01')!
    const check = scoreTask(task, { kind: 'windows' })
    expect(check.pass).toBe(false)
    expect(check.evidence).toMatch(/not scored/)
  })
})
