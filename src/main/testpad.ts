import { app, BrowserWindow, screen } from 'electron'
import { join } from 'node:path'
import { log } from '../shared/log'
import type { PadReader, PadState } from '../product/real-tests'

/**
 * The Reins test pad: a real window on the real desktop showing the page the
 * real-world tests run against. The agent has to see it, click it and type in
 * it through the OS executor; the main process reads its state back straight
 * from the page to decide pass or fail.
 */
export class TestPad implements PadReader {
  private win: BrowserWindow | null = null
  private ready: Promise<void> | null = null
  private loadError: string | null = null

  private ensure(): BrowserWindow {
    if (this.win !== null && !this.win.isDestroyed()) return this.win

    const win = new BrowserWindow({
      width: 720,
      height: 620,
      show: false,
      title: 'Reins test pad',
      backgroundColor: '#000000',
      autoHideMenuBar: true,
      resizable: true,
      minWidth: 620,
      minHeight: 520,
      webPreferences: {
        contextIsolation: true,
        nodeIntegration: false,
        sandbox: false
      }
    })
    this.win = win
    this.loadError = null
    win.on('closed', () => {
      if (this.win === win) {
        this.win = null
        this.ready = null
      }
    })

    const devUrl = process.env['ELECTRON_RENDERER_URL']
    const loading = devUrl
      ? win.loadURL(`${devUrl}/selftest.html`)
      : win.loadFile(join(__dirname, '../renderer/selftest.html'))
    this.ready = loading
      .then(() => {
        log('info', 'testpad', 'window loaded')
      })
      .catch((err: unknown) => {
        this.loadError = err instanceof Error ? err.message : String(err)
        log('error', 'testpad', 'window failed to load', { message: this.loadError })
      })
    log('info', 'testpad', 'window created')
    return win
  }

  private async waitReady(): Promise<void> {
    if (this.ready !== null) await this.ready
    if (this.loadError !== null) throw new Error(`The test pad did not load: ${this.loadError}`)
  }

  private async waitForPad(win: BrowserWindow): Promise<void> {
    for (let attempt = 0; attempt < 80; attempt += 1) {
      const ready = (await win.webContents.executeJavaScript(
        'typeof window.__padState === "function" && typeof window.__padReset === "function"',
        true
      )) as boolean
      if (ready) return
      await new Promise((resolve) => setTimeout(resolve, 50))
    }
    throw new Error('The test pad did not become ready.')
  }

  private place(win: BrowserWindow): void {
    const area = screen.getPrimaryDisplay().workArea
    const width = Math.min(760, Math.max(620, area.width - 80))
    const height = Math.min(640, Math.max(520, area.height - 140))
    const x = Math.round(area.x + (area.width - width) / 2)
    const y = Math.round(area.y + (area.height - height) / 2)
    win.setBounds({ x, y, width, height })
  }

  async focus(): Promise<void> {
    const win = this.ensure()
    await this.waitReady()
    await this.waitForPad(win)
    this.place(win)
    try {
      win.setAlwaysOnTop(true, 'floating')
    } catch {
      // Not every window manager has a floating level.
    }
    if (process.platform === 'darwin') {
      try {
        app.focus({ steal: true })
      } catch {
        // Best effort; win.focus below still runs.
      }
    }
    win.show()
    win.focus()
    try {
      win.moveTop()
    } catch {
      // Best effort.
    }
    log('info', 'testpad', 'focused for a test', { bounds: win.getBounds() })
  }

  async reset(): Promise<void> {
    const win = this.ensure()
    await this.waitReady()
    await this.waitForPad(win)
    await win.webContents.executeJavaScript(
      'window.__padReset ? (window.__padReset(), true) : false',
      true
    )
  }

  async state(): Promise<PadState> {
    const win = this.ensure()
    await this.waitReady()
    const raw = (await win.webContents.executeJavaScript(
      'window.__padState ? window.__padState() : null',
      true
    )) as Record<string, unknown> | null
    if (raw === null || typeof raw !== 'object') {
      throw new Error('The test pad did not report its state.')
    }
    return raw as unknown as PadState
  }

  release(): void {
    const win = this.win
    if (win !== null && !win.isDestroyed()) {
      try {
        win.setAlwaysOnTop(false)
      } catch {
        // Best effort.
      }
    }
  }

  close(): void {
    const win = this.win
    this.win = null
    this.ready = null
    if (win !== null && !win.isDestroyed()) win.destroy()
  }
}
