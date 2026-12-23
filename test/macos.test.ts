import { chmod, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { MacExecutor } from '../src/main/executors/macos'
import { macKey, modFlags, parseMacProbe } from '../src/main/macos/jxa'
import { scoreTask } from '../src/agent/score'
import { TASKS } from '../src/tasks/tasks'

const PROBE = JSON.stringify({
  ax: true,
  screen: true,
  bounds: { x: 0, y: 0, w: 1440, h: 900 },
  pixels: { w: 2880, h: 1800 }
})

/**
 * A fake osascript daemon for the Linux test runner: it answers the long-lived
 * helper protocol (a ready line with the probe, then one JSON reply per
 * request line), logs every request, and fails input on request.
 */
const FAKE_DAEMON = `
const fs = require('node:fs')
const readline = require('node:readline')
const probe = JSON.parse(process.env.HARNESS_MAC_PROBE || '{}')
process.stdout.write(JSON.stringify(Object.assign({ ready: true }, probe)) + '\\n')
const rl = readline.createInterface({ input: process.stdin })
const reply = (obj) => process.stdout.write(JSON.stringify(obj) + '\\n')
rl.on('line', (line) => {
  let req
  try { req = JSON.parse(line) } catch { return }
  if (process.env.HARNESS_MAC_LOG) fs.appendFileSync(process.env.HARNESS_MAC_LOG, JSON.stringify(req) + '\\n')
  const id = req.id
  if (req.op === 'probe') reply({ id, ok: true, result: probe })
  else if (['mouse','type','key','release'].includes(req.op)) {
    if (process.env.HARNESS_MAC_FAIL) reply({ id, ok: false, error: process.env.HARNESS_MAC_FAIL })
    else reply({ id, ok: true, result: { note: 'ok' } })
  } else if (req.op === 'idle') reply({ id, ok: true, result: { idleMs: 777 } })
  else if (req.op === 'elements') reply({ id, ok: true, result: { elements: [{ role: 'AXButton', name: 'Save', x: 50, y: 100, w: 40, h: 20 }] } })
  else if (req.op === 'quit') { reply({ id, ok: true, result: {} }); process.exit(0) }
  else reply({ id, ok: false, error: 'unknown op: ' + req.op })
})
`

/**
 * A fake screencapture: it logs its arguments and writes a 2880×1800 PNG
 * header — twice the 1440×900 points the fake probe reports — where the last
 * argument names the file.
 */
const FAKE_SCREENCAPTURE = `#!/bin/sh
if [ -n "$HARNESS_MAC_LOG" ]; then printf 'screencapture %s\\n' "$*" >> "$HARNESS_MAC_LOG"; fi
for last in "$@"; do :; done
printf '\\211PNG\\r\\n\\032\\n\\000\\000\\000\\015IHDR\\000\\000\\013\\100\\000\\000\\007\\010' > "$last"
exit 0
`

async function withFakeMac(
  env: Record<string, string>,
  fn: (ctx: { log: string }) => Promise<void>
): Promise<void> {
  const dir = await mkdtemp(join(tmpdir(), 'harness-lab-mac-'))
  const daemon = join(dir, 'daemon.js')
  await writeFile(daemon, FAKE_DAEMON, 'utf8')
  const osascript = join(dir, 'osascript')
  await writeFile(osascript, `#!/bin/sh\nexec "${process.execPath}" "$HARNESS_MAC_DAEMON"\n`, 'utf8')
  await chmod(osascript, 0o755)
  const screencapture = join(dir, 'screencapture')
  await writeFile(screencapture, FAKE_SCREENCAPTURE, 'utf8')
  await chmod(screencapture, 0o755)
  const log = join(dir, 'requests.log')

  const saved: Record<string, string | undefined> = {
    PATH: process.env.PATH,
    HARNESS_MAC_DAEMON: process.env.HARNESS_MAC_DAEMON,
    HARNESS_MAC_LOG: process.env.HARNESS_MAC_LOG,
    HARNESS_MAC_PROBE: process.env.HARNESS_MAC_PROBE,
    HARNESS_MAC_FAIL: process.env.HARNESS_MAC_FAIL
  }
  process.env.PATH = `${dir}:${saved.PATH ?? ''}`
  process.env.HARNESS_MAC_DAEMON = daemon
  process.env.HARNESS_MAC_LOG = log
  delete process.env.HARNESS_MAC_FAIL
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

/** The JSON requests the fake helper logged, in order. */
async function requests(log: string): Promise<Record<string, unknown>[]> {
  const text = await readFile(log, 'utf8')
  return text
    .split('\n')
    .filter((line) => line.startsWith('{'))
    .map((line) => JSON.parse(line) as Record<string, unknown>)
}

describe('the macOS probe', () => {
  it('reads the permissions, the display in points and its pixels', () => {
    expect(parseMacProbe(PROBE)).toEqual({
      ax: true,
      screen: true,
      bounds: { x: 0, y: 0, w: 1440, h: 900 },
      pixels: { w: 2880, h: 1800 }
    })
    expect(parseMacProbe('not json')).toBeNull()
    expect(parseMacProbe('{"ax":true}')).toBeNull()
  })

  it('maps key names to macOS virtual key codes and modifiers to flag bits', () => {
    expect(macKey('t')).toBe(17)
    expect(macKey('T')).toBe(17)
    expect(macKey('enter')).toBe(36)
    expect(macKey('left')).toBe(123)
    expect(macKey('delete')).toBe(117)
    expect(macKey('backspace')).toBe(51)
    expect(macKey('F5')).toBe(96)
    expect(macKey('nope')).toBeNull()

    expect(modFlags('')).toBe(0)
    expect(modFlags('ctrl,shift')).toBe(0x00040000 | 0x00020000)
    expect(modFlags('win')).toBe(0x00100000)
    expect(modFlags('alt')).toBe(0x00080000)
    expect(() => modFlags('nope')).toThrow(/unknown modifier/)
  })
})

describe('the macOS executor', () => {
  it('reports the capability from a probe and a real frame', async () => {
    await withFakeMac({ HARNESS_MAC_PROBE: PROBE }, async () => {
      const executor = new MacExecutor('darwin')
      try {
        const capability = await executor.capability()

        expect(capability.kind).toBe('macos')
        expect(capability.problems).toEqual([])
        expect(capability.checks.every((check) => check.ok)).toBe(true)
        expect(capability.checks.find((check) => check.label === 'Screen Recording')?.detail).toContain(
          'granted'
        )
        expect(capability.checks.find((check) => check.label === 'Accessibility')?.detail).toContain(
          'granted'
        )
        const capture = capability.checks.find((check) => check.label === 'Capture')
        expect(capture?.detail).toContain('screencapture')
        expect(capture?.detail).toContain('2880×1800')
        expect(capture?.detail).toContain('2.0×')
        expect(capability.checks.find((check) => check.label === 'Input')?.detail).toContain('CGEvent')
      } finally {
        executor.stop()
      }
    })
  }, 30_000)

  it('refuses without Screen Recording or Accessibility, and says which is missing', async () => {
    await withFakeMac(
      { HARNESS_MAC_PROBE: JSON.stringify({ ...JSON.parse(PROBE), screen: false }) },
      async () => {
        const executor = new MacExecutor('darwin')
        try {
          const capability = await executor.capability()
          expect(capability.kind).toBe('unavailable')
          expect(capability.problems.join(' ')).toMatch(/Screen Recording/)
          expect(capability.checks.find((check) => check.label === 'Screen Recording')?.ok).toBe(false)
        } finally {
          executor.stop()
        }
      }
    )

    await withFakeMac(
      { HARNESS_MAC_PROBE: JSON.stringify({ ...JSON.parse(PROBE), ax: false }) },
      async () => {
        const executor = new MacExecutor('darwin')
        try {
          const capability = await executor.capability()
          expect(capability.kind).toBe('unavailable')
          expect(capability.problems.join(' ')).toMatch(/Accessibility/)
          expect(capability.checks.find((check) => check.label === 'Accessibility')?.ok).toBe(false)
          expect(capability.checks.find((check) => check.label === 'Input')?.ok).toBe(false)
        } finally {
          executor.stop()
        }
      }
    )
  }, 30_000)

  it('refuses on another platform, and when osascript is not found', async () => {
    const elsewhere = await new MacExecutor('linux').capability()
    expect(elsewhere.kind).toBe('unavailable')
    expect(elsewhere.problems.join(' ')).toMatch(/not macOS \(linux\)/)
    expect(elsewhere.checks.find((check) => check.label === 'Platform')?.ok).toBe(false)

    const saved = process.env.PATH
    process.env.PATH = '/nonexistent-harness-lab'
    try {
      const executor = new MacExecutor('darwin')
      try {
        const missing = await executor.capability()
        expect(missing.kind).toBe('unavailable')
        expect(missing.problems.join(' ')).toMatch(/osascript did not answer/)
        expect(missing.checks.find((check) => check.label === 'osascript')?.detail).toMatch(
          /osascript was not found/
        )
      } finally {
        executor.stop()
      }
    } finally {
      if (saved === undefined) delete process.env.PATH
      else process.env.PATH = saved
    }
  }, 30_000)

  it('maps frame pixels to points and posts the mouse, the keyboard and text', async () => {
    await withFakeMac({ HARNESS_MAC_PROBE: PROBE }, async ({ log }) => {
      const executor = new MacExecutor('darwin')
      try {
        const shot = await executor.screenshot()
        expect(shot.dataUrl.startsWith('data:image/png;base64,')).toBe(true)
        expect(shot.width).toBe(2880)
        expect(shot.height).toBe(1800)
        expect(shot.frameId).toBe(1)

        // 2880×1800 pixels over 1440×900 points: image (200, 400) is point (100, 200).
        const click = await executor.act({ verb: 'click', x: 200, y: 400 })
        expect(click.ok).toBe(true)
        expect(click.note).toBe('CGEvent click 100 200 left')

        const double = await executor.act({ verb: 'double', x: 20, y: 40 })
        expect(double.note).toBe('CGEvent click 10 20 left x2')

        const drag = await executor.act({ verb: 'drag', x1: 10, y1: 20, x2: 30, y2: 40 })
        expect(drag.note).toBe('CGEvent drag 5 10 15 20')

        const scroll = await executor.act({ verb: 'scroll', x: 40, y: 60, dx: 0, dy: -3 })
        expect(scroll.note).toBe('CGEvent scroll 20 30 0 -3')

        const typed = await executor.act({ verb: 'type', text: 'say "hi"' })
        expect(typed.ok).toBe(true)

        const unicode = await executor.act({ verb: 'type', text: 'héllo' })
        expect(unicode.ok).toBe(true)

        const chord = await executor.act({ verb: 'key', keys: 'cmd+s' })
        expect(chord.ok).toBe(true)
        expect(chord.note).toBe('CGEvent key cmd+s')

        const both = await executor.act({ verb: 'key', keys: 'ctrl+shift+t' })
        expect(both.note).toBe('CGEvent key ctrl+shift+t')

        const unknown = await executor.act({ verb: 'key', keys: 'f13' })
        expect(unknown.ok).toBe(false)
        expect(unknown.note).toMatch(/no macOS key/)

        const released = await executor.act({ verb: 'release' })
        expect(released.ok).toBe(true)

        const sent = await requests(log)
        const mouse = sent.filter((r) => r['op'] === 'mouse')
        expect(mouse[0]).toMatchObject({ kind: 'click', x: 100, y: 200, button: 'left', times: 1 })
        expect(mouse[1]).toMatchObject({ kind: 'click', x: 10, y: 20, times: 2 })
        expect(mouse[2]).toMatchObject({ kind: 'drag', x1: 5, y1: 10, x2: 15, y2: 20 })
        expect(mouse[3]).toMatchObject({ kind: 'scroll', x: 20, y: 30, dx: 0, dy: -3 })

        const typedRequests = sent.filter((r) => r['op'] === 'type')
        expect(typedRequests[0]?.['text']).toBe('say "hi"')
        expect(typedRequests[1]?.['text']).toBe('héllo')

        const keys = sent.filter((r) => r['op'] === 'key')
        expect(keys[0]).toMatchObject({ code: 1, flags: 1048576 })
        expect(keys[1]).toMatchObject({ code: 17, flags: 393216 })
        expect(keys).toHaveLength(2)

        expect(sent.some((r) => r['op'] === 'release')).toBe(true)
        const raw = await readFile(log, 'utf8')
        expect(raw).toContain('screencapture -x -m -t png ')
      } finally {
        executor.stop()
      }
    })
  }, 30_000)

  it('reports a refused keystroke in osascript’s own words', async () => {
    await withFakeMac(
      {
        HARNESS_MAC_PROBE: PROBE,
        HARNESS_MAC_FAIL: 'execution error: Not authorized to send Apple events to System Events. (-1743)'
      },
      async () => {
        const executor = new MacExecutor('darwin')
        try {
          const result = await executor.act({ verb: 'type', text: 'hello' })
          expect(result.ok).toBe(false)
          expect(result.note).toMatch(/Not authorized to send Apple events/)
        } finally {
          executor.stop()
        }
      }
    )
  }, 30_000)

  it('grounds elements through the AX tree and clicks an element id in points', async () => {
    await withFakeMac({ HARNESS_MAC_PROBE: PROBE }, async ({ log }) => {
      const executor = new MacExecutor('darwin')
      try {
        await executor.screenshot()
        const elements = await executor.elements()
        expect(elements).toEqual([
          {
            id: 'e1',
            app: 'desktop',
            role: 'button',
            name: 'Save',
            rect: { x: 100, y: 200, w: 80, h: 40 }
          }
        ])

        const found = await executor.act({ verb: 'find', description: 'save' })
        expect(found.ok).toBe(true)
        expect(found.note).toBe('found #e1 "Save"')

        const pressed = await executor.act({ verb: 'press', target: 'e1' })
        expect(pressed.ok).toBe(true)
        expect(pressed.note).toBe('pressed #e1 "Save" at 140 220')

        const sent = await requests(log)
        const click = sent.find((r) => r['op'] === 'mouse' && r['kind'] === 'click')
        expect(click).toMatchObject({ x: 70, y: 110 })

        expect(await executor.idleMs()).toBe(777)
      } finally {
        executor.stop()
      }
    })
  }, 30_000)

  it('answers the non-input verbs without a process, and says there is no element tree', async () => {
    const executor = new MacExecutor('linux')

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
    expect(await executor.snapshot()).toEqual({ kind: 'macos' })
    expect(await executor.stats()).toEqual({ noChangeClicks: 0, interrupts: 0 })
  })

  it('scores a macOS snapshot as “not scored”', () => {
    const task = TASKS.find((t) => t.id === 'T01')!
    const check = scoreTask(task, { kind: 'macos' })
    expect(check.pass).toBe(false)
    expect(check.evidence).toMatch(/not scored/)
  })
})
