import { chmod, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { WindowsExecutor } from '../src/main/executors/windows'
import { parseInput, parseProbe } from '../src/main/windows/powershell'
import { inputCall, parseChord } from '../src/main/input'
import { scoreTask } from '../src/agent/score'
import { TASKS } from '../src/tasks/tasks'

const PROBE = 'PROBE 1 0,0 1920,1080 5.1.22621.4249'

/**
 * A fake Windows PowerShell for the Linux test runner: it reads the script it
 * was handed, answers in the executor's own line protocol, and writes a
 * minimal PNG header (1920×1080) where a capture script names its output.
 */
const FAKE_POWERSHELL = `#!/bin/sh
for last in "$@"; do :; done
if [ -n "$HARNESS_PS_LOG" ]; then cat "$last" >> "$HARNESS_PS_LOG"; fi
marker=$(sed -n 's/^# harness-//p' "$last" | head -n 1)
case "$marker" in
  probe)
    printf '%s\\n' "$HARNESS_PS_PROBE"
    printf 'INPUT %s\\n' "\${HARNESS_PS_INPUT:-ok}"
    ;;
  capture*)
    out="\${marker#capture }"
    printf '\\211PNG\\r\\n\\032\\n\\000\\000\\000\\015IHDR\\000\\000\\007\\200\\000\\000\\004\\070' > "$out"
    printf 'CAPTURE 1920 1080\\n'
    ;;
  act*)
    if [ -n "$HARNESS_PS_REFUSED" ]; then
      printf 'INPUT refused: %s\\n' "$HARNESS_PS_REFUSED"
    else
      printf 'INPUT ok\\n'
    fi
    ;;
  *)
    echo "unknown script" >&2
    exit 1
    ;;
esac
exit 0
`

async function withFakePowerShell(
  env: Record<string, string>,
  fn: (ctx: { log: string }) => Promise<void>
): Promise<void> {
  const dir = await mkdtemp(join(tmpdir(), 'harness-lab-win-'))
  const fake = join(dir, 'powershell.exe')
  await writeFile(fake, FAKE_POWERSHELL, 'utf8')
  await chmod(fake, 0o755)
  const log = join(dir, 'scripts.log')

  const saved: Record<string, string | undefined> = {
    PATH: process.env.PATH,
    HARNESS_PS_LOG: process.env.HARNESS_PS_LOG,
    HARNESS_PS_PROBE: process.env.HARNESS_PS_PROBE,
    HARNESS_PS_INPUT: process.env.HARNESS_PS_INPUT,
    HARNESS_PS_REFUSED: process.env.HARNESS_PS_REFUSED
  }
  process.env.PATH = `${dir}:${saved.PATH ?? ''}`
  process.env.HARNESS_PS_LOG = log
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
      const capability = await new WindowsExecutor('win32').capability()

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
    })
  }, 30_000)

  it('refuses a process in session 0 and says why', async () => {
    await withFakePowerShell({ HARNESS_PS_PROBE: 'PROBE 0 0,0 1280,720 5.1' }, async () => {
      const capability = await new WindowsExecutor('win32').capability()

      expect(capability.kind).toBe('unavailable')
      expect(capability.problems.join(' ')).toMatch(/session 0/)
      expect(capability.checks.find((check) => check.label === 'Session')?.ok).toBe(false)
    })
  }, 30_000)

  it('reports a refused SendInput as an input problem', async () => {
    await withFakePowerShell(
      {
        HARNESS_PS_PROBE: PROBE,
        HARNESS_PS_INPUT: 'refused: SendInput was refused (error 0). The desktop may be in a session this process cannot reach.'
      },
      async () => {
        const capability = await new WindowsExecutor('win32').capability()

        expect(capability.kind).toBe('unavailable')
        expect(capability.problems.join(' ')).toMatch(/input failed/)
        expect(capability.problems.join(' ')).toMatch(/refused \(error 0\)/)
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
      const missing = await new WindowsExecutor('win32').capability()
      expect(missing.kind).toBe('unavailable')
      expect(missing.problems.join(' ')).toMatch(/Windows PowerShell did not answer/)
      expect(missing.checks.find((check) => check.label === 'PowerShell')?.detail).toMatch(
        /powershell\.exe was not found/i
      )
    } finally {
      if (saved === undefined) delete process.env.PATH
      else process.env.PATH = saved
    }
  }, 30_000)

  it('sends each input command through SendInput', async () => {
    await withFakePowerShell({}, async ({ log }) => {
      const executor = new WindowsExecutor('win32')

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

      const script = await readFile(log, 'utf8')
      expect(script).toContain('# harness-act click')
      expect(script).toContain("[HarnessLab.WindowsInput]::Click(640, 400, 'left', 1)")
      expect(script).toContain("[HarnessLab.WindowsInput]::Click(10, 20, 'right', 2)")
      expect(script).toContain(
        `[HarnessLab.WindowsInput]::TypeText('${Buffer.from("héllo 'world'", 'utf8').toString('base64')}')`
      )
      expect(script).toContain("[HarnessLab.WindowsInput]::Key('ctrl,shift', 't')")
      expect(script).toContain('[HarnessLab.WindowsInput]::Drag(1, 2, 3, 4)')
      expect(script).toContain('[HarnessLab.WindowsInput]::Scroll(5, 6, 0, -2)')
      expect(script).toContain('[HarnessLab.WindowsInput]::Init()')
      expect(script).not.toContain("héllo 'world'")
    })
  }, 30_000)

  it('reports a refused SendInput in the helper’s words', async () => {
    await withFakePowerShell({ HARNESS_PS_REFUSED: 'SendInput was refused (error 5).' }, async () => {
      const result = await new WindowsExecutor('win32').act({ verb: 'click', x: 1, y: 2 })
      expect(result.ok).toBe(false)
      expect(result.note).toBe('SendInput was refused (error 5).')
    })
  }, 30_000)

  it('reads a frame from the capture script, and counts the frames', async () => {
    await withFakePowerShell({}, async () => {
      const executor = new WindowsExecutor('win32')
      const first = await executor.screenshot()
      const second = await executor.screenshot()

      expect(first.dataUrl.startsWith('data:image/png;base64,')).toBe(true)
      expect(first.width).toBe(1920)
      expect(first.height).toBe(1080)
      expect(first.frameId).toBe(1)
      expect(second.frameId).toBe(2)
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
