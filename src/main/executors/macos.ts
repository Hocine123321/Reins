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
import { inputCall, type InputCall } from '../input'
import {
  isMouse,
  keyScript,
  macKey,
  modFlags,
  mouseScript,
  parseMacProbe,
  probeScript,
  releaseScript,
  typeScript,
  type MacProbe,
  type MousePlan
} from '../macos/jxa'

let shots = 0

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

/** Read a failed tool's reason in one line: what it wrote to stderr, or why it did not start. */
function reason(err: unknown, tool: string): string {
  const e = err as ExecError | null
  if (e && e.code === 'ENOENT') {
    return `${tool} was not found — macOS ships it as /usr/bin/${tool}`
  }
  if (e && e.killed === true) return `${tool} did not answer in time`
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

/**
 * A macOS desktop: the main display, its frame in pixels and CGEvent in points.
 *
 * Capture is the system's `screencapture` tool and input is Quartz `CGEvent`
 * through `osascript`'s JXA bridge — both ship with macOS. The frame is the
 * main display in pixels (twice the points on a Retina display); the model's
 * coordinates are image pixels, and each one is divided by the measured scale
 * between the frame and the display's bounds before a click is posted, so a
 * click lands where the model saw the control. Typed text goes through System
 * Events, which follows the keyboard layout.
 *
 * What it does not do, and says so in the capability report: there is no
 * element tree (the model works from pixels), it captures the main display
 * only, and the app that runs osascript — Harness Lab, or the terminal in the
 * console — needs Accessibility (for CGEvent) and Screen Recording (for
 * screencapture) granted in System Settings; the first keystroke may also ask
 * to control System Events.
 */
export class MacExecutor implements Executor {
  readonly id = 'macos'
  readonly label = 'macOS desktop'

  private frame = 0
  private scripts = 0
  private screen: MacProbe | null = null
  private lastFrame: { width: number; height: number } | null = null

  constructor(private readonly platform: NodeJS.Platform = process.platform) {}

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
        const out = await this.osascript(probeScript(), 30_000)
        probe = parseMacProbe(out)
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

  async reset(_taskId?: string): Promise<void> {}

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
      if (call.kind === 'type') {
        await this.osascript(typeScript(call.text), 30_000)
        return { ok: true, note: `System Events keystroke "${call.text}"`, frameId }
      }
      if (call.kind === 'key') {
        const code = macKey(call.key)
        if (code === null) return { ok: false, note: `no macOS key for "${call.key}"`, frameId }
        const flags = modFlags(call.mods)
        await this.osascript(keyScript(code, flags), 20_000)
        return { ok: true, note: `CGEvent key ${describeChord(call.mods, call.key)}`, frameId }
      }
      if (call.kind === 'release') {
        await this.osascript(releaseScript(), 20_000)
        return { ok: true, note: 'CGEvent release: modifiers and mouse buttons up', frameId }
      }

      // A mouse call: the frame is in pixels, CGEvent is in points.
      const screen = await this.ensureScreen()
      const plan = this.mousePlan(call, screen)
      await this.osascript(mouseScript(plan), 20_000)
      return { ok: true, note: describeMouse(plan), frameId }
    } catch (err) {
      return { ok: false, note: reason(err, 'osascript'), frameId }
    }
  }

  async snapshot(): Promise<unknown> {
    return { kind: 'macos' }
  }

  async describe(): Promise<string> {
    // No accessibility surface: the verifier must work from the screenshot.
    return ''
  }

  async stats(): Promise<{ noChangeClicks: number; interrupts: number }> {
    return { noChangeClicks: 0, interrupts: 0 }
  }

  /** The screen geometry, probed once if the capability check has not run yet. */
  private async ensureScreen(): Promise<MacProbe> {
    if (this.screen) return this.screen
    const probe = parseMacProbe(await this.osascript(probeScript(), 30_000))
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

  /** One JXA script, written to a temporary .js file and run by osascript. */
  private async osascript(script: string, timeout: number): Promise<string> {
    const path = join(tmpdir(), `harness-lab-jxa-${process.pid}-${this.scripts++}.js`)
    await writeFile(path, script, 'utf8')
    try {
      return await runTool('osascript', ['-l', 'JavaScript', path], timeout)
    } finally {
      await unlink(path).catch(() => undefined)
    }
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
