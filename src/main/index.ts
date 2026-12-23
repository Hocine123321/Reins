import { app, BrowserWindow, ipcMain, powerMonitor, shell } from 'electron'
import { join } from 'node:path'
import { renderToDataUrl } from '../renderer/fixture/renderNode'
import { FixtureExecutor } from './executors/fixture'
import { LinuxX11Executor } from './executors/linux-x11'
import { LinuxWaylandExecutor } from './wayland/executor'
import { TASKS } from '../tasks/tasks'
import { subscriptionCapability, subscriptionPlan } from './subscription'
import type { Command, SubscriptionId } from '../shared/types'

const isSmokeTest = process.argv.includes('--smoke')

let window: BrowserWindow | null = null
const x11 = new LinuxX11Executor()
const wayland = new LinuxWaylandExecutor()

function createWindow(): void {
  window = new BrowserWindow({
    width: 1440,
    height: 960,
    show: !isSmokeTest,
    backgroundColor: '#0d1117',
    title: 'Harness Lab',
    webPreferences: {
      preload: join(__dirname, '../preload/index.js'),
      sandbox: false,
      contextIsolation: true,
      nodeIntegration: false
    }
  })

  window.on('closed', () => {
    window = null
  })

  // External links never take over the app window.
  window.webContents.setWindowOpenHandler(({ url }) => {
    void shell.openExternal(url)
    return { action: 'deny' }
  })

  const devUrl = process.env['ELECTRON_RENDERER_URL']
  if (devUrl) {
    void window.loadURL(devUrl)
  } else {
    void window.loadFile(join(__dirname, '../renderer/index.html'))
  }
}

/**
 * The Electron side is deliberately thin: it owns the window, the key store and
 * the real-desktop executor. The fixture, the runtime, the providers and the
 * scorer all live in plain modules so the same code runs headlessly in CI.
 */
ipcMain.handle('fixture:render', async () => {
  const executor = new FixtureExecutor((d) => renderToDataUrl(d))
  return executor.screenshot()
})

ipcMain.handle('tasks:list', () => TASKS.map((t) => ({ id: t.id, title: t.title, category: t.category, goal: t.goal })))

ipcMain.handle('x11:capability', async () => x11.capability())

// The renderer has no Node, so every call to the real desktop crosses this
// bridge. The executor contract is the same one the fixture satisfies.
ipcMain.handle('x11:reset', async (_event, taskId: string) => {
  await x11.reset(taskId)
  return true
})

ipcMain.handle('x11:screenshot', async () => x11.screenshot())

ipcMain.handle('x11:act', async (_event, cmd: Command) => x11.act(cmd))

ipcMain.handle('x11:snapshot', async () => x11.snapshot())

ipcMain.handle('x11:describe', async () => x11.describe())

ipcMain.handle('x11:stats', async () => x11.stats())

// The Wayland desktop: frames come from xdg-desktop-portal's screen cast, and
// input stays on xdotool over XWayland.
ipcMain.handle('wayland:capability', async () => wayland.capability())

ipcMain.handle('wayland:reset', async (_event, taskId: string) => {
  await wayland.reset(taskId)
  return true
})

ipcMain.handle('wayland:screenshot', async () => wayland.screenshot())

ipcMain.handle('wayland:act', async (_event, cmd: Command) => wayland.act(cmd))

ipcMain.handle('wayland:snapshot', async () => wayland.snapshot())

ipcMain.handle('wayland:describe', async () => wayland.describe())

ipcMain.handle('wayland:stats', async () => wayland.stats())

// The subscription planner runs a CLI the user is already signed in to. It
// answers the planning call only; no API key is involved.
ipcMain.handle('subscription:check', async () => subscriptionCapability())

ipcMain.handle('subscription:plan', async (_event, id: SubscriptionId, goal: string) =>
  subscriptionPlan(id, goal)
)

ipcMain.handle('key:set', async (_event, value: string) => {
  // Held in memory only: this is a local measurement tool, not a product, and a
  // key that never touches disk cannot be recovered from disk.
  process.env['HARNESS_OPENROUTER_KEY'] = value
  return true
})

ipcMain.handle('key:present', async () => (process.env['HARNESS_OPENROUTER_KEY'] ?? '') !== '')

ipcMain.handle('app:version', async () => app.getVersion())

app.whenReady().then(() => {
  createWindow()

  // A suspend kills the PipeWire stream. On resume the stream is dropped so the
  // next frame asks the portal again, instead of showing a frozen frame and
  // blaming the model for it.
  powerMonitor.on('resume', () => {
    void wayland.restore()
  })

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow()
  })

  if (isSmokeTest) {
    // The CI launch check: the window must reach `ready-to-show` and the IPC
    // surface must answer, then the process exits cleanly.
    window?.webContents.once('did-finish-load', async () => {
      const capability = await x11.capability()
      process.stdout.write(`smoke: loaded; x11=${capability.kind}\n`)
      setTimeout(() => app.quit(), 250)
    })
  }
})

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin' || isSmokeTest) app.quit()
})
