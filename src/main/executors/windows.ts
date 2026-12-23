import { existsSync } from 'node:fs'
import { readFile, unlink } from 'node:fs/promises'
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
import { desktopElements, parseRawElements } from './elements'
import { daemonScript, helperDll, inputFromHandshake, probeFromHandshake, type ProbeInfo } from '../windows/powershell'
import { inputCall, type InputCall } from '../input'
import { DesktopHelper } from '../helper'

let shots = 0
let scripts = 0

/** Read a failed helper's reason in one line. */
function reason(err: unknown): string {
  const message = err instanceof Error ? err.message : typeof err === 'string' ? err : String(err)
  if (/ENOENT/.test(message) && /powershell/i.test(message)) {
    return 'powershell.exe was not found — the Windows executor runs through Windows PowerShell 5.1, which ships with Windows 10 and 11'
  }
  const first = message
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => line !== '')[0]
  return (first ?? message).slice(0, 300)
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

/** The one input call a request makes, flattened for the PowerShell helper. */
function inputParams(call: InputCall): { op: string; params: Record<string, unknown> } {
  switch (call.kind) {
    case 'move':
      return { op: 'move', params: { x: call.x, y: call.y } }
    case 'click':
      return { op: 'click', params: { x: call.x, y: call.y, button: call.button, times: call.times } }
    case 'drag':
      return { op: 'drag', params: { x1: call.x1, y1: call.y1, x2: call.x2, y2: call.y2 } }
    case 'scroll':
      return { op: 'scroll', params: { x: call.x, y: call.y, dx: call.dx, dy: call.dy } }
    case 'type':
      return { op: 'type', params: { textB64: Buffer.from(call.text, 'utf8').toString('base64') } }
    case 'key':
      return { op: 'key', params: { mods: call.mods, key: call.key } }
    case 'release':
      return { op: 'release', params: {} }
  }
}

/**
 * A Windows desktop: the whole virtual screen, in physical pixels.
 *
 * One long-lived PowerShell helper process does the work — capture through
 * GDI's CopyFromScreen, input through SendInput, idle time through
 * GetLastInputInfo and the element tree through UI Automation — instead of a
 * fresh PowerShell process per action. The helper is per-monitor DPI aware, so
 * the frame, the elements' rectangles and SendInput's coordinates share one
 * space: the virtual screen, in physical pixels, origin at its top-left.
 */
export class WindowsExecutor implements Executor {
  readonly id = 'windows'
  readonly label = 'Windows desktop'

  private frame = 0
  private helper: DesktopHelper | null = null
  private probe: ProbeInfo | null = null
  private elementCache: { at: number; list: Element[] } | null = null

  constructor(private readonly platform: NodeJS.Platform = process.platform) {}

  /** The PowerShell executable: Windows' fixed path when it exists, else PATH. */
  private powershellExe(): string {
    if (process.platform === 'win32') {
      const root = process.env['SystemRoot'] ?? 'C:\\Windows'
      const fixed = join(root, 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe')
      if (existsSync(fixed)) return fixed
    }
    return 'powershell.exe'
  }

  private ensureHelper(): DesktopHelper {
    if (this.helper !== null) return this.helper
    const path = join(tmpdir(), `harness-lab-ps-${process.pid}-${scripts++}.ps1`)
    this.helper = new DesktopHelper({
      command: this.powershellExe(),
      args: ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', path],
      files: [{ path, content: daemonScript(helperDll()) }],
      timeoutMs: 20_000,
      startTimeoutMs: 60_000
    })
    return this.helper
  }

  stop(): void {
    this.helper?.stop()
    this.helper = null
  }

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
        const hello = await this.ensureHelper().start()
        probe = probeFromHandshake(hello)
        input = inputFromHandshake(hello)
        if (probe === null) probeError = 'the helper printed no probe facts'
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
      this.probe = probe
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
            : 'the helper printed no input check'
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

  async reset(_taskId?: string): Promise<void> {
    this.elementCache = null
  }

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
    if (this.platform !== 'win32') return []
    const cached = this.elementCache
    if (cached !== null && Date.now() - cached.at < 250) return cached.list
    try {
      const res = await this.ensureHelper().request<{ elements?: unknown }>('elements', {}, 4_000)
      const origin = this.probe?.origin ?? { x: 0, y: 0 }
      const list = desktopElements(parseRawElements(res.elements), (raw) => ({
        x: raw.x - origin.x,
        y: raw.y - origin.y,
        w: raw.w,
        h: raw.h
      }))
      this.elementCache = { at: Date.now(), list }
      return list
    } catch {
      this.elementCache = { at: Date.now(), list: [] }
      return []
    }
  }

  async idleMs(): Promise<number | null> {
    if (this.platform !== 'win32') return null
    try {
      const res = await this.ensureHelper().request<{ idleMs?: unknown }>('idle', {}, 2_000)
      return typeof res.idleMs === 'number' && Number.isFinite(res.idleMs) ? res.idleMs : null
    } catch {
      return null
    }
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
      const elements = await this.elements()
      if (elements.length === 0) {
        return {
          ok: false,
          note: 'this backend has no element tree; use coordinates from the screenshot instead',
          frameId
        }
      }
      if (cmd.verb === 'find') {
        const wanted = cmd.description.trim().toLowerCase()
        const found = elements.find((el) => el.name.toLowerCase().includes(wanted))
        return found
          ? { ok: true, note: `found #${found.id} "${found.name}"`, frameId }
          : { ok: false, note: `no control matching "${cmd.description}"`, frameId }
      }
      const wanted = cmd.target.toLowerCase()
      const hit =
        elements.find((el) => el.id === wanted) ??
        elements.find((el) => el.name.toLowerCase().includes(wanted))
      if (!hit) return { ok: false, note: `no element ${cmd.target}`, frameId }
      const x = hit.rect.x + Math.round(hit.rect.w / 2)
      const y = hit.rect.y + Math.round(hit.rect.h / 2)
      const result = await this.sendInput({ kind: 'click', x, y, button: 'left', times: 1 })
      return result.ok
        ? {
            ok: true,
            note:
              cmd.verb === 'focus'
                ? `focused #${hit.id} "${hit.name}" at ${x} ${y}`
                : `pressed #${hit.id} "${hit.name}" at ${x} ${y}`,
            frameId
          }
        : { ok: false, note: result.note, frameId }
    }

    const call = inputCall(cmd)
    if (call === null) return { ok: true, note: `no desktop effect: ${cmd.verb}`, frameId }
    return this.sendInput(call)
  }

  private async sendInput(call: InputCall): Promise<ActResult> {
    const frameId = this.frame
    const { op, params } = inputParams(call)
    try {
      await this.ensureHelper().request(op, params, 20_000)
      return { ok: true, note: describeCall(call), frameId }
    } catch (err) {
      return { ok: false, note: reason(err), frameId }
    }
  }

  async snapshot(): Promise<unknown> {
    return { kind: 'windows' }
  }

  async describe(): Promise<string> {
    // The element list feeds the agent's targets; the verifier still judges the frame.
    return ''
  }

  async stats(): Promise<{ noChangeClicks: number; interrupts: number }> {
    return { noChangeClicks: 0, interrupts: 0 }
  }

  /** One frame from the helper: it writes a PNG, and the PNG header is the size it reports. */
  private async capture(): Promise<{ buffer: Buffer; width: number; height: number }> {
    const path = join(tmpdir(), `harness-lab-win-${process.pid}-${shots++}.png`)
    try {
      await this.ensureHelper().request('capture', { path }, 20_000)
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
}
