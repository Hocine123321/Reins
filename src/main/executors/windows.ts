import { execFile } from 'node:child_process'
import { readFile, unlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type {
  ActResult,
  CapabilityCheck,
  Command,
  Element,
  Executor,
  ExecutorCapability,
  Screenshot
} from '../../shared/types'
import { pngSize } from './png'
import {
  actScript,
  captureScript,
  helperDll,
  parseInput,
  parseProbe,
  parseRefusal,
  probeScript,
  type ProbeInfo
} from '../windows/powershell'
import { inputCall, type InputCall } from '../input'

let shots = 0

interface ExecError extends Error {
  code?: string | number
  killed?: boolean
  stderr?: string
}

/** Run one process to its end, with its stdout, and its stderr attached to a failure. */
function runProcess(file: string, args: string[], timeout: number): Promise<string> {
  return new Promise<string>((resolve, reject) => {
    execFile(
      file,
      args,
      { timeout, windowsHide: true, encoding: 'utf8' },
      (err, stdout, stderr) => {
        if (err) {
          const failed = err as ExecError
          if (typeof stderr === 'string') failed.stderr = stderr
          reject(failed)
          return
        }
        resolve(stdout)
      }
    )
  })
}

/** Read a failed process's reason in one line: what PowerShell wrote to stderr. */
function reason(err: unknown): string {
  const e = err as ExecError | null
  if (e && e.code === 'ENOENT') {
    return 'powershell.exe was not found — the Windows executor runs through Windows PowerShell 5.1, which ships with Windows 10 and 11'
  }
  if (e && e.killed === true) return 'PowerShell did not answer in time'
  if (e && typeof e.stderr === 'string') {
    const lines = e.stderr
      .split('\n')
      .map((line) => line.trim())
      .filter((line) => line !== '')
    if (lines.length > 0) return (lines[0] ?? '').slice(0, 300)
  }
  if (err instanceof Error) {
    const lines = err.message
      .split('\n')
      .map((line) => line.trim())
      .filter((line) => line !== '')
    return (lines[0] ?? err.message).slice(0, 300)
  }
  return String(err)
}

/** How a step's note names the SendInput call it made. */
function describeCall(call: InputCall): string {
  switch (call.kind) {
    case 'move':
      return `SendInput move ${call.x} ${call.y}`
    case 'click':
      return `SendInput click ${call.x} ${call.y} ${call.button}${call.times > 1 ? ` x${call.times}` : ''}`
    case 'drag':
      return `SendInput drag ${call.x1} ${call.y1} ${call.x2} ${call.y2}`
    case 'scroll':
      return `SendInput scroll ${call.x} ${call.y} ${call.dx} ${call.dy}`
    case 'type':
      return `SendInput type "${call.text}"`
    case 'key':
      return `SendInput key ${call.mods === '' ? '' : `${call.mods.split(',').join('+')}+`}${call.key}`
    case 'release':
      return 'SendInput release'
  }
}

/**
 * A Windows desktop: the whole virtual screen, in physical pixels.
 *
 * Capture is GDI's CopyFromScreen and input is SendInput, both called from
 * Windows PowerShell 5.1 — no extra tool has to be installed. Every process
 * is made per-monitor DPI aware first, so the frame, the screen bounds the
 * pointer is moved to and the model's coordinates share one space: the
 * virtual screen, in physical pixels, origin at its top-left corner.
 *
 * What it does not do, and says so in the capability report: there is no
 * element tree (the model works from pixels), SendInput reaches the desktop
 * of the signed-in session only (a UAC prompt or an elevated window ignores
 * it), and the virtual screen spans every monitor, so the frame does too.
 */
export class WindowsExecutor implements Executor {
  readonly id = 'windows'
  readonly label = 'Windows desktop'

  private frame = 0
  private scripts = 0

  constructor(private readonly platform: NodeJS.Platform = process.platform) {}

  async capability(): Promise<ExecutorCapability> {
    const problems: string[] = []
    const checks: CapabilityCheck[] = []

    const onWindows = this.platform === 'win32'
    checks.push({
      label: 'Platform',
      ok: onWindows,
      detail: onWindows
        ? 'Windows'
        : `this is ${this.platform} — the Windows executor drives a Windows desktop only`
    })
    if (!onWindows) {
      problems.push(`this is not Windows (${this.platform}); pick the desktop of this machine instead`)
    }

    let probe: ProbeInfo | null = null
    let input: { ok: boolean; detail: string } | null = null
    let probeError: string | null = null
    if (onWindows) {
      try {
        const out = await this.runScript(probeScript(helperDll()), 60_000)
        probe = parseProbe(out)
        input = parseInput(out)
        if (probe === null) probeError = 'the probe printed no PROBE line'
      } catch (err) {
        probeError = reason(err)
      }
    } else {
      probeError = 'not probed: this is not Windows'
    }

    checks.push({
      label: 'PowerShell',
      ok: probe !== null,
      detail:
        probe !== null
          ? `found — Windows PowerShell ${probe.version}`
          : (probeError ?? 'not found — Windows PowerShell 5.1 ships with Windows 10 and 11')
    })
    if (onWindows && probe === null) {
      problems.push(`Windows PowerShell did not answer: ${probeError ?? 'unknown reason'}`)
    }

    if (probe !== null) {
      checks.push({
        label: 'Session',
        ok: probe.session !== 0,
        detail:
          probe.session !== 0
            ? `interactive session ${probe.session}`
            : 'session 0 — a service session has no interactive desktop'
      })
      if (probe.session === 0) {
        problems.push(
          'this process is in session 0; a service has no interactive desktop to capture or type into — start the app from a signed-in desktop'
        )
      }
    }

    // One frame is taken for real: the check is a frame that came back, not
    // a DLL that loaded. It is the same path the loop's steps use.
    let shot: { width: number; height: number } | null = null
    let captureError: string | null = null
    if (probe !== null) {
      try {
        shot = await this.capture()
      } catch (err) {
        captureError = reason(err)
      }
    }
    checks.push({
      label: 'Capture',
      ok: shot !== null,
      detail:
        shot !== null
          ? `found — GDI CopyFromScreen captured the virtual screen, ${shot.width}×${shot.height} physical pixels`
          : (captureError ?? 'not checked: PowerShell did not answer')
    })
    if (probe !== null && shot === null) {
      problems.push(`capture failed: ${captureError ?? 'CopyFromScreen returned no frame'}`)
    }

    checks.push({
      label: 'Input',
      ok: input?.ok === true,
      detail:
        input === null
          ? probe === null
            ? 'not checked: PowerShell did not answer'
            : 'the probe printed no INPUT line'
          : input.ok
            ? 'found — SendInput (user32) answered; clicks, drags, the wheel and unicode text go through it — a UAC prompt or an elevated window ignores it'
            : `SendInput was refused: ${input.detail}`
    })
    if (probe !== null && input !== null && !input.ok) {
      problems.push(`input failed: ${input.detail}`)
    }

    return {
      kind: problems.length === 0 ? 'windows' : 'unavailable',
      capture:
        shot !== null ? 'GDI CopyFromScreen (virtual screen, per-monitor DPI aware)' : 'unavailable',
      input: input?.ok === true ? 'SendInput (user32)' : 'unavailable',
      checks,
      problems
    }
  }

  async reset(_taskId?: string): Promise<void> {}

  async screenshot(): Promise<Screenshot> {
    const shot = await this.capture()
    this.frame += 1
    return {
      dataUrl: `data:image/png;base64,${shot.buffer.toString('base64')}`,
      width: shot.width,
      height: shot.height,
      frameId: this.frame,
      at: Date.now()
    }
  }

  async elements(): Promise<Element[]> {
    // No accessible tree through this path: the model works from pixels.
    return []
  }

  async act(cmd: Command): Promise<ActResult> {
    const frameId = this.frame
    if (cmd.verb === 'wait') {
      await new Promise((resolve) => setTimeout(resolve, cmd.ms))
      return { ok: true, note: `waited ${cmd.ms}ms`, frameId }
    }
    if (cmd.verb === 'done') return { ok: true, note: `done: ${cmd.summary}`, frameId }
    if (cmd.verb === 'abort') return { ok: true, note: `aborted: ${cmd.reason}`, frameId }
    if (cmd.verb === 'find' || cmd.verb === 'press' || cmd.verb === 'focus') {
      return {
        ok: false,
        note: 'this backend has no element tree; use coordinates from the screenshot instead',
        frameId
      }
    }

    const call = inputCall(cmd)
    if (call === null) return { ok: false, note: `no input for ${cmd.verb}`, frameId }

    try {
      const out = await this.runScript(actScript(helperDll(), call), 20_000)
      const refused = parseRefusal(out)
      if (refused !== null) return { ok: false, note: refused, frameId }
      return { ok: true, note: describeCall(call), frameId }
    } catch (err) {
      return { ok: false, note: reason(err), frameId }
    }
  }

  async snapshot(): Promise<unknown> {
    return { kind: 'windows' }
  }

  async describe(): Promise<string> {
    // No accessibility surface: the verifier must work from the screenshot.
    return ''
  }

  async stats(): Promise<{ noChangeClicks: number; interrupts: number }> {
    return { noChangeClicks: 0, interrupts: 0 }
  }

  /** One frame: the script writes a PNG, and the PNG header is the size it reports. */
  private async capture(): Promise<{ buffer: Buffer; width: number; height: number }> {
    const path = join(tmpdir(), `harness-lab-win-${process.pid}-${shots++}.png`)
    try {
      await this.runScript(captureScript(helperDll(), path), 20_000)
      let buffer: Buffer
      try {
        buffer = await readFile(path)
      } catch {
        throw new Error('CopyFromScreen did not write a frame')
      }
      const size = pngSize(buffer)
      if (size.width <= 0 || size.height <= 0) throw new Error('the capture file is not a PNG')
      return { buffer, width: size.width, height: size.height }
    } finally {
      await unlink(path).catch(() => undefined)
    }
  }

  private async powershell(args: string[], timeout: number): Promise<string> {
    try {
      return await runProcess('powershell.exe', args, timeout)
    } catch (err) {
      // A PATH that lost WindowsPowerShell's folder: the shell is still at
      // its fixed place under SystemRoot.
      if ((err as ExecError | null)?.code !== 'ENOENT') throw err
      const root = process.env['SystemRoot'] ?? 'C:\\Windows'
      const exe = join(root, 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe')
      return await runProcess(exe, args, timeout)
    }
  }

  /**
   * Run one script from a temporary .ps1 file — passed with -File, so no
   * shell, no quoting of the script and no command-line length limit. Each
   * process is short-lived and the file is removed after it ends.
   */
  private async runScript(script: string, timeout: number): Promise<string> {
    const path = join(tmpdir(), `harness-lab-ps-${process.pid}-${this.scripts++}.ps1`)
    await writeFile(path, script, 'utf8')
    try {
      return await this.powershell(
        ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', path],
        timeout
      )
    } finally {
      await unlink(path).catch(() => undefined)
    }
  }
}
