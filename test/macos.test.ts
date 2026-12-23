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
 * A fake osascript for the Linux test runner: it reads the JXA script file it
 * was handed, answers the probe from the environment, logs every script, and
 * fails on request.
 */
const FAKE_OSASCRIPT = `#!/bin/sh
for last in "$@"; do :; done
if [ -n "$HARNESS_MAC_LOG" ]; then cat "$last" >> "$HARNESS_MAC_LOG"; fi
marker=$(head -n 1 "$last")
case "$marker" in
  '// harness-probe')
    printf '%s\\n' "$HARNESS_MAC_PROBE"
    ;;
  '// harness-mouse'|'// harness-type'|'// harness-key'|'// harness-release')
    if [ -n "$HARNESS_MAC_FAIL" ]; then
      printf '%s\\n' "$HARNESS_MAC_FAIL" >&2
      exit 1
    fi
    ;;
  *)
    echo "unknown script" >&2
    exit 1
    ;;
esac
exit 0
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
  for (const [name, body] of [
    ['osascript', FAKE_OSASCRIPT],
    ['screencapture', FAKE_SCREENCAPTURE]
  ] as const) {
    const path = join(dir, name)
    await writeFile(path, body, 'utf8')
    await chmod(path, 0o755)
  }
  const log = join(dir, 'scripts.log')

  const saved: Record<string, string | undefined> = {
    PATH: process.env.PATH,
    HARNESS_MAC_LOG: process.env.HARNESS_MAC_LOG,
    HARNESS_MAC_PROBE: process.env.HARNESS_MAC_PROBE,
    HARNESS_MAC_FAIL: process.env.HARNESS_MAC_FAIL
  }
  process.env.PATH = `${dir}:${saved.PATH ?? ''}`
  process.env.HARNESS_MAC_LOG = log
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
      const capability = await new MacExecutor('darwin').capability()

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
    })
  }, 30_000)

  it('refuses without Screen Recording or Accessibility, and says which is missing', async () => {
    await withFakeMac(
      { HARNESS_MAC_PROBE: JSON.stringify({ ...JSON.parse(PROBE), screen: false }) },
      async () => {
        const capability = await new MacExecutor('darwin').capability()
        expect(capability.kind).toBe('unavailable')
        expect(capability.problems.join(' ')).toMatch(/Screen Recording/)
        expect(capability.checks.find((check) => check.label === 'Screen Recording')?.ok).toBe(false)
      }
    )

    await withFakeMac(
      { HARNESS_MAC_PROBE: JSON.stringify({ ...JSON.parse(PROBE), ax: false }) },
      async () => {
        const capability = await new MacExecutor('darwin').capability()
        expect(capability.kind).toBe('unavailable')
        expect(capability.problems.join(' ')).toMatch(/Accessibility/)
        expect(capability.checks.find((check) => check.label === 'Accessibility')?.ok).toBe(false)
        expect(capability.checks.find((check) => check.label === 'Input')?.ok).toBe(false)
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
      const missing = await new MacExecutor('darwin').capability()
      expect(missing.kind).toBe('unavailable')
      expect(missing.problems.join(' ')).toMatch(/osascript did not answer/)
      expect(missing.checks.find((check) => check.label === 'osascript')?.detail).toMatch(
        /osascript was not found/
      )
    } finally {
      if (saved === undefined) delete process.env.PATH
      else process.env.PATH = saved
    }
  }, 30_000)

  it('maps frame pixels to points and posts the mouse, the keyboard and text', async () => {
    await withFakeMac({ HARNESS_MAC_PROBE: PROBE }, async ({ log }) => {
      const executor = new MacExecutor('darwin')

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

      const script = await readFile(log, 'utf8')
      expect(script).toContain('screencapture -x -m -t png ')
      expect(script).toContain('CGPointMake(100, 200)')
      expect(script).toContain('$.kCGEventLeftMouseDown')
      expect(script).toContain('$.kCGEventLeftMouseUp')
      expect(script).toContain('CGEventSetIntegerValueField(e, 1, 1)')
      expect(script).toContain('for (var i = 1; i <= 2; i++)')
      expect(script).toContain('$.kCGEventLeftMouseDragged')
      expect(script).toContain('CGEventCreateScrollWheelEvent2(null, 1, 2, 3, 0, 0)')
      expect(script).toContain('se.keystroke("say \\"hi\\"")')
      expect(script).toContain('se.keystroke("h\\u00e9llo")')
      expect(script).toContain('CGEventCreateKeyboardEvent(null, 1, true)')
      expect(script).toContain('var flags = 1048576')
      expect(script).toContain('CGEventCreateKeyboardEvent(null, 17, true)')
      expect(script).toContain('var flags = 393216')
      expect(script).toContain('// harness-release')
      expect(script).toContain('CGEventCreateKeyboardEvent(null, mods[i], false)')
    })
  }, 30_000)

  it('reports a refused keystroke in osascript’s own words', async () => {
    await withFakeMac(
      {
        HARNESS_MAC_PROBE: PROBE,
        HARNESS_MAC_FAIL: 'execution error: Not authorized to send Apple events to System Events. (-1743)'
      },
      async () => {
        const result = await new MacExecutor('darwin').act({ verb: 'type', text: 'hello' })
        expect(result.ok).toBe(false)
        expect(result.note).toMatch(/Not authorized to send Apple events/)
      }
    )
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
