import { execFile } from 'node:child_process'
import { readFile, unlink } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { promisify } from 'node:util'
import type {
  ActResult,
  CapabilityCheck,
  Command,
  Element,
  Executor,
  ExecutorCapability,
  Screenshot
} from '../../shared/types'
import { LinuxX11Executor } from '../executors/linux-x11'
import {
  captureFrame,
  closeScreenCast,
  portalAvailable,
  startScreenCast,
  type PortalSession
} from './portal'

const run = promisify(execFile)

let counter = 0

async function which(binary: string): Promise<boolean> {
  try {
    await run('which', [binary])
    return true
  } catch {
    return false
  }
}

/** The screen cast the executor drives. Injected so a test can run without a portal. */
export interface ScreenCast {
  start(restoreToken?: string): Promise<PortalSession>
  frame(session: PortalSession): Promise<Buffer>
  close(session: PortalSession): Promise<void>
}

const portalCast: ScreenCast = {
  start: (restoreToken) => startScreenCast(restoreToken),
  frame: async (session) => {
    const stream = session.streams[0]
    if (!stream) throw new Error('the screen cast has no stream')
    const path = join(tmpdir(), `harness-lab-wayland-${process.pid}-${counter++}.png`)
    await captureFrame(stream.node, path)
    const buffer = await readFile(path)
    await unlink(path).catch(() => undefined)
    return buffer
  },
  close: (session) => closeScreenCast(session.session)
}

/**
 * A Wayland desktop, captured through xdg-desktop-portal's screen cast.
 *
 * Wayland has no XTEST, so input injection stays on the X11 backend and goes
 * through XWayland — it reaches X11 windows only, and the capability report
 * says that rather than pretending a native Wayland window will take the
 * click.
 */
export class LinuxWaylandExecutor implements Executor {
  readonly id = 'wayland'
  readonly label = 'Wayland desktop (portal)'

  private readonly input = new LinuxX11Executor()
  private session: PortalSession | null = null
  private opening: Promise<void> | null = null
  private restoreToken: string | undefined
  private frame = 0

  constructor(private readonly cast: ScreenCast = portalCast) {}

  async capability(): Promise<ExecutorCapability> {
    const problems: string[] = []
    const checks: CapabilityCheck[] = []

    const sessionType = process.env.XDG_SESSION_TYPE ?? ''
    const waylandSession = sessionType === 'wayland' || (process.env.WAYLAND_DISPLAY ?? '') !== ''
    checks.push({
      label: 'Session',
      ok: waylandSession,
      detail: waylandSession ? 'Wayland session' : 'not a Wayland session — the X11 desktop is the better pick'
    })
    if (!waylandSession) problems.push('this is not a Wayland session; pick the X11 desktop instead')

    const hasGdbus = await which('gdbus')
    checks.push({
      label: 'gdbus',
      ok: hasGdbus,
      detail: hasGdbus ? 'found — the portal is called through gdbus' : 'not found — install glib2 (gdbus)'
    })
    if (!hasGdbus) problems.push('gdbus is not installed; install glib2')

    const portal = hasGdbus ? await portalAvailable() : false
    checks.push({
      label: 'ScreenCast portal',
      ok: portal,
      detail: portal
        ? 'org.freedesktop.portal.Desktop is on the session bus — it will show its share dialog once'
        : 'not found on the session bus — is xdg-desktop-portal running?'
    })
    if (hasGdbus && !portal) problems.push('xdg-desktop-portal is not running on the session bus')

    const hasGst = await which('gst-launch-1.0')
    checks.push({
      label: 'PipeWire capture',
      ok: hasGst,
      detail: hasGst
        ? 'found — gst-launch-1.0 reads the PipeWire node'
        : 'not found — install gstreamer1.0-tools and gstreamer1.0-pipewire'
    })
    if (!hasGst) problems.push('gst-launch-1.0 is not installed; install gstreamer1.0-tools and gstreamer1.0-pipewire')

    const hasXdotool = await which('xdotool')
    const display = process.env.DISPLAY ?? ''
    const inputWorks = hasXdotool && display !== ''
    checks.push({
      label: 'Input (XWayland)',
      ok: inputWorks,
      detail: hasXdotool
        ? display !== ''
          ? 'xdotool over XWayland — clicks and keys reach XWayland windows only, not native Wayland windows'
          : 'xdotool found but DISPLAY is not set — there is no XWayland to inject into'
        : 'xdotool not found — input on a Wayland desktop goes through it'
    })
    if (!hasXdotool) problems.push('xdotool is not installed; input on a Wayland desktop goes through it')
    else if (display === '') problems.push('DISPLAY is not set; xdotool has no XWayland display to inject into')

    return {
      kind: problems.length === 0 ? 'wayland' : 'unavailable',
      capture: hasGst ? 'xdg-desktop-portal ScreenCast → PipeWire' : 'unavailable',
      input: inputWorks ? 'xdotool over XWayland (X11 windows only)' : 'unavailable',
      checks,
      problems
    }
  }

  async reset(_taskId?: string): Promise<void> {}

  async screenshot(): Promise<Screenshot> {
    let session = await this.ensureSession()
    let buffer: Buffer

    try {
      buffer = await this.cast.frame(session)
    } catch {
      // A stream that died — after sleep, usually — is restarted once. The
      // portal may ask for permission again, which is honest: it is the same
      // dialog the first stream needed.
      await this.forget()
      session = await this.ensureSession()
      buffer = await this.cast.frame(session)
    }

    this.frame += 1
    const stream = session.streams[0]

    return {
      dataUrl: `data:image/png;base64,${buffer.toString('base64')}`,
      width: stream?.width ?? 0,
      height: stream?.height ?? 0,
      frameId: this.frame,
      at: Date.now()
    }
  }

  async elements(): Promise<Element[]> {
    return []
  }

  async act(cmd: Command): Promise<ActResult> {
    // Input stays on the X11 backend: xdotool through XWayland.
    return this.input.act(cmd)
  }

  async snapshot(): Promise<unknown> {
    return { kind: 'wayland', describe: '' }
  }

  async describe(): Promise<string> {
    return ''
  }

  async stats(): Promise<{ noChangeClicks: number; interrupts: number }> {
    return { noChangeClicks: 0, interrupts: 0 }
  }

  /**
   * Drop the stream so the next frame asks the portal again — called after
   * the machine wakes, when the PipeWire stream usually no longer works.
   */
  async restore(): Promise<void> {
    await this.forget()
  }

  private async forget(): Promise<void> {
    const session = this.session
    this.session = null
    if (session) await this.cast.close(session)
  }

  private async ensureSession(): Promise<PortalSession> {
    if (this.session) return this.session

    if (this.opening === null) {
      this.opening = (async () => {
        try {
          const session = await this.cast.start(this.restoreToken)
          this.session = session
          if (session.restoreToken) this.restoreToken = session.restoreToken
        } finally {
          this.opening = null
        }
      })()
    }
    await this.opening

    const session = this.session
    if (!session) throw new Error('the screen cast did not start')
    return session
  }
}
