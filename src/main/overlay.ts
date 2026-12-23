import { BrowserWindow, screen } from 'electron'
import { join } from 'node:path'
import type { Annotation, OverlayState } from '../shared/types'

/**
 * The overlay: a transparent, click-through, always-on-top window over every
 * display, where a Guide mission draws its annotations.
 *
 * It never takes focus and never takes a click — `setIgnoreMouseEvents(true)`
 * lets the user keep working underneath it. The window spans the union of all
 * displays; the drawing scales to it from the frame's own pixel size.
 */
export class Overlay {
  private win: BrowserWindow | null = null
  private annotations: Annotation[] = []
  private width = 1280
  private height = 800
  private loaded = false
  private pending: OverlayState | null = null

  private state(): OverlayState {
    return { annotations: [...this.annotations], width: this.width, height: this.height }
  }

  private ensure(): BrowserWindow | null {
    if (this.win !== null && !this.win.isDestroyed()) return this.win

    const displays = screen.getAllDisplays()
    let left = 0
    let top = 0
    let right = 0
    let bottom = 0
    for (const display of displays) {
      left = Math.min(left, display.bounds.x)
      top = Math.min(top, display.bounds.y)
      right = Math.max(right, display.bounds.x + display.bounds.width)
      bottom = Math.max(bottom, display.bounds.y + display.bounds.height)
    }

    const win = new BrowserWindow({
      x: left,
      y: top,
      width: Math.max(1, right - left),
      height: Math.max(1, bottom - top),
      transparent: true,
      frame: false,
      show: false,
      focusable: false,
      skipTaskbar: true,
      resizable: false,
      movable: false,
      hasShadow: false,
      backgroundColor: '#00000000',
      webPreferences: {
        preload: join(__dirname, '../preload/index.js'),
        sandbox: false,
        contextIsolation: true,
        nodeIntegration: false
      }
    })
    win.setAlwaysOnTop(true, 'screen-saver')
    win.setIgnoreMouseEvents(true)
    try {
      win.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true })
    } catch {
      // Not every window manager has workspaces.
    }
    win.on('closed', () => {
      if (this.win === win) {
        this.win = null
        this.loaded = false
      }
    })
    win.webContents.on('did-finish-load', () => {
      this.loaded = true
      const state = this.pending ?? this.state()
      this.pending = null
      if (!win.isDestroyed()) win.webContents.send('overlay:state', state)
      if (!win.isDestroyed() && state.annotations.length > 0) win.showInactive()
    })

    const devUrl = process.env['ELECTRON_RENDERER_URL']
    if (devUrl) void win.loadURL(`${devUrl}/overlay.html`)
    else void win.loadFile(join(__dirname, '../renderer/overlay.html'))

    this.win = win
    return win
  }

  private send(): void {
    const state = this.state()
    const win = this.ensure()
    if (win === null || win.isDestroyed()) return
    if (!this.loaded) {
      this.pending = state
      return
    }
    win.webContents.send('overlay:state', state)
  }

  /** Draw one annotation. `clear` empties the canvas first. */
  annotate(cmd: Annotation, frameWidth: number, frameHeight: number): void {
    if (frameWidth > 0 && frameHeight > 0) {
      this.width = frameWidth
      this.height = frameHeight
    }
    if (cmd.verb === 'clear') {
      this.annotations = []
    } else {
      this.annotations = [...this.annotations, cmd]
    }
    const win = this.ensure()
    if (win !== null && !win.isDestroyed() && !win.isVisible() && this.annotations.length > 0) {
      win.showInactive()
    }
    this.send()
  }

  /** Wipe every annotation and hide the window. */
  clear(): void {
    const had = this.annotations.length > 0
    this.annotations = []
    const win = this.win
    if (win === null || win.isDestroyed()) return
    if (this.loaded) win.webContents.send('overlay:state', this.state())
    else this.pending = this.state()
    if (had || win.isVisible()) win.hide()
  }

  /** Close the overlay window (on quit). */
  close(): void {
    const win = this.win
    this.win = null
    this.loaded = false
    if (win !== null && !win.isDestroyed()) win.destroy()
  }
}
