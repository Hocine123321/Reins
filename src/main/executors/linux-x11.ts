import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { readFile, unlink } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { ActResult, Command, Element, Executor, ExecutorCapability, Screenshot } from '../../shared/types'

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

/**
 * A real X11 desktop.
 *
 * Capture and input go through whichever tool is present. `xdotool` is the
 * baseline: it is packaged everywhere, it speaks XTest, and it is enough to
 * click, type and key. `import` (ImageMagick) or `scrot` handles the frame.
 *
 * Wayland is deliberately not supported: it needs the RemoteDesktop portal or
 * uinput, and pretending otherwise would produce a tool that silently does
 * nothing on a modern GNOME session.
 */
export class LinuxX11Executor implements Executor {
  readonly id = 'x11'
  readonly label = 'Linux X11 desktop'

  private hasXdotool = false
  private captureTool: 'import' | 'scrot' | null = null
  private lastDescribe = ''

  async capability(): Promise<ExecutorCapability> {
    const problems: string[] = []

    this.hasXdotool = await which('xdotool')
    if (!this.hasXdotool) problems.push('xdotool is not installed (apt install xdotool)')

    if (await which('import')) this.captureTool = 'import'
    else if (await which('scrot')) this.captureTool = 'scrot'
    else problems.push('no capture tool found (install imagemagick or scrot)')

    if (!process.env.DISPLAY) problems.push('DISPLAY is not set; is there an X server?')
    const session = process.env.XDG_SESSION_TYPE
    if (session === 'wayland') {
      problems.push('this is a Wayland session; the X11 backend will not control the pointer')
    }

    return {
      kind: problems.length > 0 && !this.hasXdotool ? 'unavailable' : 'x11',
      capture: this.captureTool ? `${this.captureTool} (X11 root window)` : 'unavailable',
      input: this.hasXdotool ? 'xdotool (XTest)' : 'unavailable',
      problems
    }
  }

  async reset(): Promise<void> {
    this.lastDescribe = ''
  }

  async screenshot(): Promise<Screenshot> {
    const path = join(tmpdir(), `harness-lab-${process.pid}-${counter++}.png`)

    if (this.captureTool === 'import') {
      await run('import', ['-window', 'root', path])
    } else if (this.captureTool === 'scrot') {
      await run('scrot', ['-o', path])
    } else {
      throw new Error('no capture tool available')
    }

    const buffer = await readFile(path)
    await unlink(path).catch(() => undefined)

    return {
      dataUrl: `data:image/png;base64,${buffer.toString('base64')}`,
      width: 0,
      height: 0,
      frameId: counter,
      at: Date.now()
    }
  }

  async elements(): Promise<Element[]> {
    // X11 has no accessibility tree without AT-SPI; an honest empty list beats a
    // fabricated one, because the model is then told to work from pixels.
    return []
  }

  async act(cmd: Command): Promise<ActResult> {
    const frameId = counter
    const xdotool = async (args: string[]): Promise<ActResult> => {
      try {
        await run('xdotool', args)
        return { ok: true, note: `xdotool ${args.join(' ')}`, frameId }
      } catch (err) {
        return { ok: false, note: err instanceof Error ? err.message : String(err), frameId }
      }
    }

    switch (cmd.verb) {
      case 'move':
        return xdotool(['mousemove', String(cmd.x), String(cmd.y)])

      case 'click': {
        const button = cmd.button === 'right' ? '3' : cmd.button === 'middle' ? '2' : '1'
        const repeat = cmd.times ?? 1
        const args = ['mousemove', String(cmd.x), String(cmd.y), 'click', '--repeat', String(repeat), String(button)]
        return xdotool(args)
      }

      case 'double':
        return xdotool(['mousemove', String(cmd.x), String(cmd.y), 'click', '--repeat', '2', '1'])

      case 'drag':
        return xdotool([
          'mousemove', String(cmd.x1), String(cmd.y1),
          'mousedown', '1',
          'mousemove', String(cmd.x2), String(cmd.y2),
          'mouseup', '1'
        ])

      case 'scroll':
        return xdotool(['mousemove', String(cmd.x), String(cmd.y), 'click', '--repeat', String(Math.max(1, Math.abs(cmd.dy))), cmd.dy > 0 ? '5' : '4'])

      case 'type':
        return xdotool(['type', '--delay', '12', cmd.text])

      case 'key':
        return xdotool(['key', '--clearmodifiers', cmd.keys])

      case 'release':
        return xdotool(['keyup', 'ctrl', 'shift', 'alt', 'super'])

      case 'wait':
        await new Promise((r) => setTimeout(r, cmd.ms))
        return { ok: true, note: `waited ${cmd.ms}ms`, frameId }

      case 'find':
      case 'press':
      case 'focus':
        return {
          ok: false,
          note: 'this backend has no element tree; use coordinates from the screenshot instead',
          frameId
        }

      case 'done':
        return { ok: true, note: `done: ${cmd.summary}`, frameId }

      case 'abort':
        return { ok: true, note: `aborted: ${cmd.reason}`, frameId }
    }
  }

  async snapshot(): Promise<unknown> {
    return { kind: 'x11', describe: this.lastDescribe }
  }

  async describe(): Promise<string> {
    // No accessibility surface: the verifier must work from the screenshot.
    return ''
  }

  async stats(): Promise<{ noChangeClicks: number; interrupts: number }> {
    return { noChangeClicks: 0, interrupts: 0 }
  }
}
