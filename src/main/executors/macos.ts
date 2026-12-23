import { execFile } from 'node:child_process'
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
import { inputCall, type InputCall } from '../input'
import { DesktopHelper } from '../helper'
import {
  daemonScript,
  isMouse,
  macKey,
  modFlags,
  parseMacProbe,
  type MacProbe,
  type MousePlan
} from '../macos/jxa'

let shots = 0
let scripts = 0

/** Read a failed tool's reason in one line: what it wrote to stderr, or why it did not start. */
function reason(err: unknown, tool: string): string {
  const message = err instanceof Error ? err.message : typeof err === 'string' ? err : String(err)
  if (/ENOENT/.test(message)) {
    return `${tool} was not found — macOS ships it as /usr/bin/${tool}`
  }
  if (/did not answer in time/.test(message)) return `${tool} did not answer in time`
  const first = message
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => line !== '')[0]
  return (first ?? message).slice(0, 300)
}

/** How a step's note names a mouse call, in the points it was posted at. */
function describeMouse(plan: MousePlan): string {
  switch (plan.kind) {
    case 'move':
      return `CGEvent move ${plan.x} ${plan.y}`
    case 'click':
      return `CGEvent click ${plan.x} ${plan.y} ${plan.button}${plan.times > 1 ? ` x${plan.times}` : ''}`
    case 'drag':
      return `CGEvent drag ${plan.x1} ${plan.y1} ${plan.x2} ${plan.y2}`
    case 'scroll':
      return `CGEvent scroll ${plan.x} ${plan.y} ${plan.dx} ${plan.dy}`
  }
}

/** A chord as a Mac writes it: the Command key named cmd, not win. */
function describeChord(mods: string, key: string): string {
  if (mods === '') return key
  const names = mods.split(',').map((m) => (m === 'win' ? 'cmd' : m))
  return `${names.join('+')}+${key}`
}

/** The request a mouse plan makes to the helper, in points. */
function mouseParams(plan: MousePlan): Record<string, unknown> {
  if (plan.kind === 'move') return { kind: 'move', x: plan.x, y: plan.y }
  if (plan.kind === 'click') {
    return { kind: 'click', x: plan.x, y: plan.y, button: plan.button, times: plan.times }
  }
  if (plan.kind === 'drag') {
    return { kind: 'drag', x1: plan.x1, y1: plan.y1, x2: plan.x2, y2: plan.y2 }
  }
  return { kind: 'scroll', x: plan.x, y: plan.y, dx: plan.dx, dy: plan.dy }
}

/**
 * A macOS desktop: the main display, its frame in pixels and CGEvent in points.
 *
 * Capture is the system's `screencapture` tool and input is Quartz `CGEvent`
 * through one long-lived osascript (JXA) helper, so a click does not pay for a
 * new osascript process. The frame is the main display in pixels (twice the
 * points on a Retina display); the model's coordinates are image pixels, and
 * each one is divided by the measured scale between the frame and the display's
 * bounds before a click is posted, so a click lands where the model saw the
 * control. Typed text goes through System Events, which follows the keyboard
 * layout. The element list comes from the frontmost app's AX tree.
 */
export class MacExecutor implements Executor {
  readonly id = 'macos'
  readonly label = 'macOS desktop'

  private frame = 0
  private helper: DesktopHelper | null = null
  private screen: MacProbe | null = null
  private lastFrame: { width: number; height: number } | null = null
  private elementCache: { at: number; list: Element[] } | null = null

  constructor(private readonly platform: NodeJS.Platform = process.platform) {}

  private ensureHelper(): DesktopHelper {
    if (this.helper !== null) return this.helper
    const path = join(tmpdir(), `harness-lab-jxa-${process.pid}-${scripts++}.js`)
    this.helper = new DesktopHelper({
      command: 'osascript',
      args: ['-l', 'JavaScript', path],
      files: [{ path, content: daemonScript() }],
      timeoutMs: 20_000,
      startTimeoutMs: 30_000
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

    const onMac = this.platform === 'darwin'
    checks.push({
      label: 'Platform',
      ok: onMac,
      detail: onMac ? 'macOS' : `this is ${this.platform} — the macOS executor drives a macOS desktop only`
    })
    if (!onMac) problems.push(`this is not macOS (${this.platform}); pick the desktop of this machine instead`)

    let probe: MacProbe | null = null
    let probeError: string | null = null
    if (onMac) {
      try {
        const hello = await this.ensureHelper().start()
        probe = parseMacProbe(JSON.stringify(hello))
        if (probe === null) probeError = 'the probe printed no readable JSON'
      } catch (err) {
        probeError = reason(err, 'osascript')
      }
    } else {
      probeError = 'not probed: this is not macOS'
    }

    checks.push({
      label: 'osascript',
      ok: probe !== null,
      detail:
        probe !== null
          ? 'found — JXA ran the probe through the CoreGraphics bridge'
          : (probeError ?? 'not found — macOS ships osascript as /usr/bin/osascript')
    })
    if (onMac && probe === null) {
      problems.push(`osascript did not answer: ${probeError ?? 'unknown reason'}`)
    }

    if (probe !== null) {
      this.screen = probe
      checks.push({
        label: 'Screen Recording',
        ok: probe.screen,
        detail: probe.screen
          ? 'granted — screencapture can see the windows on screen'
          : 'not granted — System Settings → Privacy & Security → Screen Recording, for the app that runs osascript'
      })
      if (!probe.screen) {
        problems.push(
          'Screen Recording is not granted to the app that runs osascript (Harness Lab, or the terminal in the console) — without it a capture shows the wallpaper only'
        )
      }

      checks.push({
        label: 'Accessibility',
        ok: probe.ax,
        detail: probe.ax
          ? 'granted — CGEvent can post clicks, the wheel and key chords'
          : 'not granted — System Settings → Privacy & Security → Accessibility, for the app that runs osascript'
      })
      if (!probe.ax) {
        problems.push(
          'Accessibility is not granted to the app that runs osascript (Harness Lab, or the terminal in the console) — clicks and keys posted without it are dropped'
        )
      }
    }

    // One frame is taken for real: the check is a frame that came back, not
    // a machine that answered. It is the same path the loop's steps use.
    let shot: { width: number; height: number } | null = null
    let captureError: string | null = null
    if (probe !== null) {
      try {
        shot = await this.capture()
      } catch (err) {
        captureError = reason(err, 'screencapture')
      }
    }
    checks.push({
      label: 'Capture',
      ok: shot !== null,
      detail:
        shot !== null
          ? `found — screencapture captured the main display, ${shot.width}×${shot.height} pixels${
              probe !== null && probe.bounds.w > 0
                ? ` (${(shot.width / probe.bounds.w).toFixed(1)}× the ${probe.bounds.w}×${probe.bounds.h} points)`
                : ''
            }`
          : (captureError ?? 'not checked: osascript did not answer')
    })
    if (probe !== null && shot === null) {
      problems.push(`capture failed: ${captureError ?? 'screencapture returned no frame'}`)
    }

    checks.push({
      label: 'Input',
      ok: probe !== null && probe.ax,
      detail:
        probe === null
          ? 'not checked: osascript did not answer'
          : probe.ax
            ? 'found — CGEvent posts clicks, drags, the wheel and key chords; typed text goes through System Events (the first keystroke may ask to control System Events)'
            : 'blocked until Accessibility is granted'
    })

    return {
      kind: problems.length === 0 ? 'macos' : 'unavailable',
      capture:
        shot !== null ? 'screencapture (main display, pixels mapped to points)' : 'unavailable',
      input: probe !== null && probe.ax ? 'CGEvent (System Events for text)' : 'unavailable',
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
    this.lastFrame = { width: shot.width, height: shot.height }
    return {
      dataUrl: `data:image/png;base64,${shot.buffer.toString('base64')}`,
      width: shot.width,
      height: shot.height,
      frameId: this.frame,
      at: Date.now()
    }
  }

  async elements(): Promise<Element[]> {
    if (this.platform !== 'darwin') return []
    const cached = this.elementCache
    if (cached !== null && Date.now() - cached.at < 250) return cached.list
    try {
      const screen = await this.ensureScreen()
      const res = await this.ensureHelper().request<{ elements?: unknown }>('elements', {}, 6_000)
      const imageW = this.lastFrame?.width ?? screen.pixels.w
      const imageH = this.lastFrame?.height ?? screen.pixels.h
      const scaleX = screen.bounds.w > 0 && imageW > 0 ? imageW / screen.bounds.w : 1
      const scaleY = screen.bounds.h > 0 && imageH > 0 ? imageH / screen.bounds.h : 1
      const list = desktopElements(parseRawElements(res.elements), (raw) => ({
        x: (raw.x - screen.bounds.x) * scaleX,
        y: (raw.y - screen.bounds.y) * scaleY,
        w: raw.w * scaleX,
        h: raw.h * scaleY
      }))
      this.elementCache = { at: Date.now(), list }
      return list
    } catch {
      this.elementCache = { at: Date.now(), list: [] }
      return []
    }
  }

  async idleMs(): Promise<number | null> {
    if (this.platform !== 'darwin') return null
    try {
      const res = await this.ensureHelper().request<{ idleMs?: unknown }>('idle', {}, 2_000)
      return typeof res.idleMs === 'number' && res.idleMs >= 0 ? res.idleMs : null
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
      const cx = hit.rect.x + Math.round(hit.rect.w / 2)
      const cy = hit.rect.y + Math.round(hit.rect.h / 2)
      const result = await this.sendInput({ kind: 'click', x: cx, y: cy, button: 'left', times: 1 })
      return result.ok
        ? {
            ok: true,
            note:
              cmd.verb === 'focus'
                ? `focused #${hit.id} "${hit.name}" at ${cx} ${cy}`
                : `pressed #${hit.id} "${hit.name}" at ${cx} ${cy}`,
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
    try {
      if (call.kind === 'type') {
        await this.ensureHelper().request('type', { text: call.text }, 30_000)
        return { ok: true, note: `System Events keystroke "${call.text}"`, frameId }
      }
      if (call.kind === 'key') {
        const code = macKey(call.key)
        if (code === null) return { ok: false, note: `no macOS key for "${call.key}"`, frameId }
        const flags = modFlags(call.mods)
        await this.ensureHelper().request('key', { code, flags }, 20_000)
        return { ok: true, note: `CGEvent key ${describeChord(call.mods, call.key)}`, frameId }
      }
      if (call.kind === 'release') {
        await this.ensureHelper().request('release', {}, 20_000)
        return { ok: true, note: 'CGEvent release: modifiers and mouse buttons up', frameId }
      }

      // A mouse call: the frame is in pixels, CGEvent is in points.
      const screen = await this.ensureScreen()
      const plan = this.mousePlan(call, screen)
      await this.ensureHelper().request('mouse', mouseParams(plan), 20_000)
      return { ok: true, note: describeMouse(plan), frameId }
    } catch (err) {
      return { ok: false, note: reason(err, 'osascript'), frameId }
    }
  }

  async snapshot(): Promise<unknown> {
    return { kind: 'macos' }
  }

  async describe(): Promise<string> {
    // The element list feeds the agent's targets; the verifier still judges the frame.
    return ''
  }

  async stats(): Promise<{ noChangeClicks: number; interrupts: number }> {
    return { noChangeClicks: 0, interrupts: 0 }
  }

  /** The screen geometry, probed once if the capability check has not run yet. */
  private async ensureScreen(): Promise<MacProbe> {
    if (this.screen) return this.screen
    const hello = await this.ensureHelper().start()
    const probe = parseMacProbe(JSON.stringify(hello))
    if (probe === null) throw new Error('the macOS probe printed no readable JSON')
    this.screen = probe
    return probe
  }

  /** An image pixel in the last frame → a point in the display's global space. */
  private toPoint(screen: MacProbe, x: number, y: number): { x: number; y: number } {
    const imageW = this.lastFrame?.width ?? screen.pixels.w
    const imageH = this.lastFrame?.height ?? screen.pixels.h
    const scaleX = screen.bounds.w > 0 && imageW > 0 ? imageW / screen.bounds.w : 1
    const scaleY = screen.bounds.h > 0 && imageH > 0 ? imageH / screen.bounds.h : 1
    return {
      x: Math.round(screen.bounds.x + x / scaleX),
      y: Math.round(screen.bounds.y + y / scaleY)
    }
  }

  private mousePlan(call: InputCall, screen: MacProbe): MousePlan {
    if (call.kind === 'move') {
      const p = this.toPoint(screen, call.x, call.y)
      return { kind: 'move', x: p.x, y: p.y }
    }
    if (call.kind === 'click') {
      const p = this.toPoint(screen, call.x, call.y)
      return { kind: 'click', x: p.x, y: p.y, button: call.button, times: call.times }
    }
    if (call.kind === 'drag') {
      const a = this.toPoint(screen, call.x1, call.y1)
      const b = this.toPoint(screen, call.x2, call.y2)
      return { kind: 'drag', x1: a.x, y1: a.y, x2: b.x, y2: b.y }
    }
    if (isMouse(call) && call.kind === 'scroll') {
      const p = this.toPoint(screen, call.x, call.y)
      return { kind: 'scroll', x: p.x, y: p.y, dx: call.dx, dy: call.dy }
    }
    throw new Error('not a mouse call')
  }

  /** One frame: screencapture writes a PNG of the main display, and the PNG header is its size. */
  private async capture(): Promise<{ buffer: Buffer; width: number; height: number }> {
    const path = join(tmpdir(), `harness-lab-mac-${process.pid}-${shots++}.png`)
    try {
      await runTool('screencapture', ['-x', '-m', '-t', 'png', path], 20_000)
      let buffer: Buffer
      try {
        buffer = await readFile(path)
      } catch {
        throw new Error('screencapture did not write a frame')
      }
      const size = pngSize(buffer)
      if (size.width <= 0 || size.height <= 0) throw new Error('the capture file is not a PNG')
      return { buffer, width: size.width, height: size.height }
    } finally {
      await unlink(path).catch(() => undefined)
    }
  }
}

interface ExecError extends Error {
  code?: string | number
  killed?: boolean
  stderr?: string
}

/** Run one tool to its end, with its stdout, and its stderr attached to a failure. */
function runTool(file: string, args: string[], timeout: number): Promise<string> {
  return new Promise<string>((resolve, reject) => {
    execFile(file, args, { timeout, encoding: 'utf8' }, (err, stdout, stderr) => {
      if (err) {
        const failed = err as ExecError
        if (typeof stderr === 'string') failed.stderr = stderr
        reject(failed)
        return
      }
      resolve(stdout)
    })
  })
}
