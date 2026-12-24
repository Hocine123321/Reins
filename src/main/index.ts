import {
  app,
  BrowserWindow,
  ipcMain,
  nativeTheme,
  Notification,
  powerMonitor,
  safeStorage,
  shell,
  type WebContents
} from 'electron'
import { chmod, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { renderToDataUrl } from '../renderer/fixture/renderNode'
import { FixtureExecutor } from './executors/fixture'
import { LinuxX11Executor } from './executors/linux-x11'
import { WindowsExecutor } from './executors/windows'
import { MacExecutor } from './executors/macos'
import { nativeExecutor } from './executors/native'
import { LinuxWaylandExecutor } from './wayland/executor'
import { TASKS } from '../tasks/tasks'
import { subscriptionCapability, subscriptionPlan } from './subscription'
import { brainProvider, brainProblem, primaryModels, type BrainChoice } from '../product/brain'
import { createMission, type MissionEvent } from '../product/mission'
import { REVIEW_PAUSE_MS } from '../product/safety'
import { runMission } from '../product/run-mission'
import { listMissions, loadMission, saveMission } from '../product/store'
import {
  DEFAULT_PRODUCT_SETTINGS,
  mergeSettingsPatch,
  modeSwitchProblem,
  type AppMode,
  type ProductSettings,
  type SettingsPatch,
  type SettingsSnapshot,
  type ThemeSource
} from '../product/settings'
import { loadEncryptedKey, loadSettings, saveEncryptedKey, saveSettings } from './settings-store'
import { nativeDesktop } from './desktop'
import { missionNotice, shouldNotify, type MissionEnd } from './notify'
import { Overlay } from './overlay'
import { realTestInfos, runRealTests, type RealTestEvent } from '../product/real-tests'
import { log, recentLogs, subscribeLogs } from '../shared/log'
import { installFileLog, logDir, logFileFor } from './log'
import {
  addCustomTest,
  allRealTests,
  removeCustomTest
} from './real-tests-store'
import {
  parseReleaseAssets,
  parseReleaseList,
  parseReleaseVersion,
  pickAsset,
  updateState,
  type ReleaseList,
  type UpdateDownload,
  type UpdateProgress,
  type UpdateState
} from './updates'
import type { Command, DesktopId, SubscriptionId } from '../shared/types'

/**
 * The commit this build was made from, stamped in by electron-vite's define
 * from REINS_BUILD_SHA. A build run from source says 'dev'.
 */
declare const __BUILD_SHA__: string

function buildSha(): string {
  return typeof __BUILD_SHA__ === 'string' ? __BUILD_SHA__ : 'dev'
}

const RELEASE_PAGE = 'https://github.com/Hocine123321/Reins/releases/latest'
const RELEASE_API = 'https://api.github.com/repos/Hocine123321/Reins/releases/latest'
const RELEASES_API = 'https://api.github.com/repos/Hocine123321/Reins/releases?per_page=10'

const isSmokeTest = process.argv.includes('--smoke')

// Every log line goes to the daily file under ~/.reins/logs and is pushed to
// every open window as it happens.
installFileLog()
subscribeLogs((entry) => {
  try {
    for (const win of BrowserWindow.getAllWindows()) {
      if (!win.isDestroyed() && !win.webContents.isDestroyed()) win.webContents.send('logs:entry', entry)
    }
  } catch {
    // No windows yet (before app ready).
  }
})
process.on('uncaughtException', (err) => {
  log('error', 'process', 'uncaught exception', { message: err.message, stack: err.stack ?? '' })
})
process.on('unhandledRejection', (reason) => {
  log('error', 'process', 'unhandled rejection', {
    message: reason instanceof Error ? reason.message : String(reason),
    stack: reason instanceof Error ? reason.stack ?? '' : ''
  })
})

let window: BrowserWindow | null = null
let currentMode: AppMode = 'product'
let productSettings: ProductSettings = DEFAULT_PRODUCT_SETTINGS
/** The OpenRouter key for this session, decrypted from the OS keychain or set in it. */
let apiKey = ''
let keyStored = false
let lastLoad: Promise<void> = Promise.resolve()
const x11 = new LinuxX11Executor()
const windows = new WindowsExecutor()
const macos = new MacExecutor()
const wayland = new LinuxWaylandExecutor()

function modeEntry(mode: AppMode): string {
  return mode === 'product' ? 'mission.html' : 'index.html'
}

/** Load one of the two mode entries in the one app window. */
function loadMode(mode: AppMode): Promise<void> {
  currentMode = mode
  const win = window
  if (win === null || win.isDestroyed()) return Promise.resolve()
  win.setTitle(mode === 'product' ? 'Reins' : 'Reins — Lab')
  const devUrl = process.env['ELECTRON_RENDERER_URL']
  const entry = modeEntry(mode)
  const pending = devUrl ? win.loadURL(`${devUrl}/${entry}`) : win.loadFile(join(__dirname, `../renderer/${entry}`))
  lastLoad = pending
  log('info', 'window', 'mode loaded', { mode })
  return pending
}

/** Open the one app window in the given mode (Product by default). */
/** The window background matches the active Material surface, so no dark flash on a light theme. */
function windowBackground(): string {
  return nativeTheme.shouldUseDarkColors ? '#121316' : '#F9F9FF'
}

function applyTheme(source: ThemeSource): void {
  nativeTheme.themeSource = source
  const background = windowBackground()
  for (const win of BrowserWindow.getAllWindows()) {
    if (!win.isDestroyed()) win.setBackgroundColor(background)
  }
}

function createWindow(mode: AppMode = currentMode): void {
  const product = mode === 'product'
  window = new BrowserWindow({
    width: product ? 1100 : 1440,
    height: product ? 860 : 960,
    minWidth: product ? 960 : 1000,
    minHeight: product ? 640 : 700,
    show: !isSmokeTest,
    backgroundColor: windowBackground(),
    title: product ? 'Reins' : 'Reins — Lab',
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

  void loadMode(mode)
  log('info', 'window', 'window created', { mode })
}

/** Bring the app window to the front, opening it again if it was closed. */
function showMainWindow(): void {
  if (window === null || window.isDestroyed()) createWindow()
  const shown = window
  if (shown === null) return
  if (shown.isMinimized()) shown.restore()
  shown.show()
  shown.focus()
}

/**
 * Tell the user a mission ended — the status on the title, the goal on one
 * line — but only when the app window is not focused: a focused window
 * already says it. Clicking the notification brings the window to the front,
 * reopening it if it was closed.
 */
function notifyMissionEnd(goal: string, status: MissionEnd): void {
  const focused = window !== null && !window.isDestroyed() && window.isFocused()
  if (!shouldNotify(Notification.isSupported(), focused)) return
  const notice = missionNotice(goal, status)
  const shown = new Notification({ title: notice.title, body: notice.body })
  shown.on('click', () => showMainWindow())
  shown.show()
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

// The Windows desktop: PowerShell for the frame (GDI CopyFromScreen, per-monitor
// DPI aware) and for input (SendInput). On another platform its capability
// report says so in plain words instead of failing on the first click.
ipcMain.handle('windows:capability', async () => windows.capability())

ipcMain.handle('windows:reset', async (_event, taskId: string) => {
  await windows.reset(taskId)
  return true
})

ipcMain.handle('windows:screenshot', async () => windows.screenshot())

ipcMain.handle('windows:act', async (_event, cmd: Command) => windows.act(cmd))

ipcMain.handle('windows:snapshot', async () => windows.snapshot())

ipcMain.handle('windows:describe', async () => windows.describe())

ipcMain.handle('windows:stats', async () => windows.stats())

// The macOS desktop: osascript's JXA bridge for CGEvent input, and the
// system's screencapture for the frame. On another platform its capability
// report says so in plain words instead of failing on the first click.
ipcMain.handle('macos:capability', async () => macos.capability())

ipcMain.handle('macos:reset', async (_event, taskId: string) => {
  await macos.reset(taskId)
  return true
})

ipcMain.handle('macos:screenshot', async () => macos.screenshot())

ipcMain.handle('macos:act', async (_event, cmd: Command) => macos.act(cmd))

ipcMain.handle('macos:snapshot', async () => macos.snapshot())

ipcMain.handle('macos:describe', async () => macos.describe())

ipcMain.handle('macos:stats', async () => macos.stats())

// The subscription planner runs a CLI the user is already signed in to. It
// answers the planning call only; no API key is involved.
ipcMain.handle('subscription:check', async () => subscriptionCapability())

ipcMain.handle('subscription:plan', async (_event, id: SubscriptionId, goal: string) =>
  subscriptionPlan(id, goal)
)

// ---- settings, the API key and the Product/Lab mode ----

/** True only when the OS keychain really encrypts the key (not Linux's plain basic_text fallback). */
function keyEncryptionAvailable(): boolean {
  if (!safeStorage.isEncryptionAvailable()) return false
  if (process.platform === 'linux' && safeStorage.getSelectedStorageBackend() === 'basic_text') return false
  return true
}

async function initProductSettings(): Promise<void> {
  try {
    productSettings = await loadSettings()
  } catch (err) {
    productSettings = DEFAULT_PRODUCT_SETTINGS
    log('warn', 'settings', 'could not read settings — using defaults', {
      message: err instanceof Error ? err.message : String(err)
    })
  }
  currentMode = productSettings.mode
  applyTheme(productSettings.theme)
  apiKey = ''
  keyStored = false
  const encrypted = await loadEncryptedKey().catch(() => null)
  if (encrypted !== null && keyEncryptionAvailable()) {
    try {
      apiKey = safeStorage.decryptString(Buffer.from(encrypted, 'base64'))
      keyStored = true
    } catch (err) {
      log('warn', 'settings', 'the stored key could not be decrypted', {
        message: err instanceof Error ? err.message : String(err)
      })
    }
  }
}

/** Keep the key in memory for this session and store it encrypted when the OS keychain is available. */
async function persistKey(value: string): Promise<boolean> {
  apiKey = value
  if (value.trim() === '') {
    await saveEncryptedKey(null).catch(() => undefined)
    keyStored = false
    log('info', 'key', 'openrouter key cleared')
    return false
  }
  if (!keyEncryptionAvailable()) {
    await saveEncryptedKey(null).catch(() => undefined)
    keyStored = false
    log('info', 'key', 'openrouter key set (this session only — system keychain unavailable)')
    return false
  }
  try {
    const cipher = safeStorage.encryptString(value).toString('base64')
    await saveEncryptedKey(cipher)
    keyStored = true
    log('info', 'key', 'openrouter key set (stored encrypted)')
  } catch (err) {
    keyStored = false
    log('warn', 'key', 'openrouter key set (this session only — encryption failed)', {
      message: err instanceof Error ? err.message : String(err)
    })
  }
  return keyStored
}

function switchWindowMode(mode: AppMode): void {
  if (window === null || window.isDestroyed()) {
    createWindow(mode)
    return
  }
  void loadMode(mode)
}

ipcMain.handle('mode:get', async (): Promise<AppMode> => currentMode)

ipcMain.handle('mode:switch', async (_event, next: AppMode): Promise<AppMode> => {
  const mode: AppMode = next === 'lab' ? 'lab' : 'product'
  const problem = modeSwitchProblem({
    missionRunning: missionControl !== null,
    realTestsRunning: realTestControl !== null
  })
  if (problem !== null) throw new Error(problem)
  if (mode === currentMode) return currentMode
  productSettings = await saveSettings({ ...productSettings, mode })
  currentMode = mode
  log('info', 'mode', 'switch requested', { mode })
  // Let the IPC reply reach the renderer before the page navigates away.
  setTimeout(() => switchWindowMode(mode), 30)
  return mode
})

ipcMain.handle('settings:get', async (): Promise<SettingsSnapshot> => ({
  settings: productSettings,
  apiKey,
  keyStored
}))

ipcMain.handle('settings:update', async (_event, patch: SettingsPatch): Promise<ProductSettings> => {
  const next = mergeSettingsPatch(productSettings, patch ?? {})
  productSettings = await saveSettings(next)
  if (productSettings.theme !== nativeTheme.themeSource) applyTheme(productSettings.theme)
  return productSettings
})

ipcMain.handle('settings:setKey', async (_event, value: string): Promise<{ stored: boolean }> => {
  const stored = await persistKey(typeof value === 'string' ? value : '')
  return { stored }
})

ipcMain.handle('theme:get', async (): Promise<{ source: ThemeSource; dark: boolean }> => ({
  source: productSettings.theme,
  dark: nativeTheme.shouldUseDarkColors
}))

ipcMain.handle('theme:set', async (_event, next: ThemeSource): Promise<{ source: ThemeSource; dark: boolean }> => {
  const source: ThemeSource = next === 'light' || next === 'dark' ? next : 'system'
  productSettings = await saveSettings({ ...productSettings, theme: source })
  applyTheme(source)
  const dark = nativeTheme.shouldUseDarkColors
  log('info', 'theme', 'set', { source, dark })
  return { source, dark }
})

ipcMain.handle('app:version', async () => app.getVersion())

// ---- logs ----

ipcMain.handle('logs:recent', async (_event, limit?: number) => recentLogs(limit ?? 500))

ipcMain.handle('logs:path', async () => logFileFor(Date.now()))

ipcMain.handle('logs:open', async () => {
  const err = await shell.openPath(logDir())
  if (err !== '') {
    log('warn', 'logs', 'could not open the log folder', { error: err })
    return false
  }
  return true
})

// The desktop this machine has — what the first-run screen starts on.
ipcMain.handle('desktop:native', async (): Promise<DesktopId> => nativeDesktop())

// The native desktop's capability report, for Product settings and onboarding.
ipcMain.handle('desktop:capability', async () => {
  const executor = nativeExecutor()
  try {
    return await executor.capability()
  } finally {
    executor.stop?.()
  }
})

// The update check: every release carries its own version in its tag, and the
// app knows the version it was built as. A check and a hand-off — the release
// page opens for the installer; nothing replaces a running app.
ipcMain.handle('updates:check', async (): Promise<UpdateState> => {
  const current = app.getVersion()
  const sha = buildSha()
  if (sha === 'dev') return { state: 'dev', current }
  try {
    const res = await fetch(RELEASE_API, {
      headers: { Accept: 'application/vnd.github+json', 'User-Agent': 'Reins' }
    })
    if (!res.ok) {
      log('warn', 'updates', 'check failed', { status: res.status })
      return { state: 'unknown', current, detail: `GitHub answered ${res.status}` }
    }
    const json = (await res.json()) as Record<string, unknown>
    const url = typeof json['html_url'] === 'string' ? json['html_url'] : RELEASE_PAGE
    const latest = parseReleaseVersion(json)
    const next = updateState(current, latest)
    log('info', 'updates', 'check', { state: next.state, current, latest: latest ?? null, build: sha })
    return { ...next, ...(next.state === 'current' || next.state === 'available' ? { url } : {}) }
  } catch (err) {
    const detail = err instanceof Error ? err.message : String(err)
    log('warn', 'updates', 'check failed', { error: detail })
    return { state: 'unknown', current, detail }
  }
})

// The release history for the Updates panel: the newest versioned releases,
// with their notes, so old and new builds can be told apart and read about.
ipcMain.handle('updates:releases', async (): Promise<ReleaseList> => {
  const current = app.getVersion()
  try {
    const res = await fetch(RELEASES_API, {
      headers: { Accept: 'application/vnd.github+json', 'User-Agent': 'Reins' }
    })
    if (!res.ok) {
      log('warn', 'updates', 'release history failed', { status: res.status })
      return { current, releases: [], detail: `GitHub answered ${res.status}` }
    }
    const releases = parseReleaseList(await res.json(), 10)
    log('info', 'updates', 'release history listed', { count: releases.length })
    return { current, releases }
  } catch (err) {
    const detail = err instanceof Error ? err.message : String(err)
    log('warn', 'updates', 'release history failed', { error: detail })
    return { current, releases: [], detail }
  }
})

// The one-click update: ask the release for its assets, choose the installer
// for this platform and architecture, download it into the Downloads folder
// while the window shows the bytes arriving, and open it with the system
// when it arrives. The installer still does the replacing.
ipcMain.handle('updates:download', async (event): Promise<UpdateDownload> => {
  const sender = event.sender
  const progress = (data: UpdateProgress): void => {
    if (!sender.isDestroyed()) sender.send('updates:progress', data)
  }
  try {
    const res = await fetch(RELEASE_API, {
      headers: { Accept: 'application/vnd.github+json', 'User-Agent': 'Reins' }
    })
    if (!res.ok) return { ok: false, detail: `GitHub answered ${res.status} for the release` }
    const json = (await res.json()) as Record<string, unknown>
    const asset = pickAsset(parseReleaseAssets(json), process.platform, process.arch)
    if (asset === null) {
      return { ok: false, detail: 'the release has no installer for this platform and architecture' }
    }

    const path = join(app.getPath('downloads'), asset.name)
    log('info', 'updates', 'download started', {
      name: asset.name,
      platform: process.platform,
      arch: process.arch
    })
    const download = await fetch(asset.url, { headers: { 'User-Agent': 'Reins' } })
    if (!download.ok || !download.body) {
      log('warn', 'updates', 'download failed', { name: asset.name, status: download.status })
      return { ok: false, detail: `GitHub answered ${download.status} for ${asset.name}` }
    }
    const total = Number(download.headers.get('content-length') ?? asset.size ?? 0) || 0

    const reader = download.body.getReader()
    const chunks: Buffer[] = []
    let received = 0
    let last = 0
    for (;;) {
      const { done, value } = await reader.read()
      if (done) break
      if (!value) continue
      chunks.push(Buffer.from(value))
      received += value.byteLength
      const now = Date.now()
      if (now - last >= 100) {
        last = now
        progress({ name: asset.name, received, total })
      }
    }
    await writeFile(path, Buffer.concat(chunks))
    progress({ name: asset.name, received, total })

    // An AppImage must be executable before the system can open it.
    if (asset.name.toLowerCase().endsWith('.appimage')) {
      await chmod(path, 0o755).catch(() => undefined)
    }
    const error = await shell.openPath(path)
    log('info', 'updates', 'download finished', { name: asset.name, bytes: received, opened: error === '' })
    return {
      ok: true,
      name: asset.name,
      path,
      bytes: received,
      ...(error !== '' ? { detail: `the system did not open it: ${error}` } : {})
    }
  } catch (err) {
    const detail = err instanceof Error ? err.message : String(err)
    log('error', 'updates', 'download crashed', { error: detail })
    return { ok: false, detail }
  }
})

// Only the release page is opened from the renderer, whatever URL it passes.
ipcMain.handle('shell:release', async (_event, url: string) => {
  const target = url.startsWith('https://github.com/Hocine123321/Reins/releases')
    ? url
    : RELEASE_PAGE
  await shell.openExternal(target)
  return true
})

// The two macOS privacy panes, opened at the pane the capability report names.
ipcMain.handle('shell:privacy', async (_event, kind: string) => {
  if (process.platform !== 'darwin') return false
  const pane =
    kind === 'accessibility'
      ? 'x-apple.systempreferences:com.apple.preference.security?Privacy_Accessibility'
      : 'x-apple.systempreferences:com.apple.preference.security?Privacy_ScreenCapture'
  await shell.openExternal(pane)
  return true
})

// ---- the mission loop: Product mode's task runner ----

let missionControl: { stop: boolean; paused: boolean } | null = null
let pendingConfirm: ((ok: boolean) => void) | null = null
let realTestControl: { stop: boolean } | null = null
const overlay = new Overlay()

function sendMission(webContents: WebContents, event: MissionEvent): void {
  if (!webContents.isDestroyed()) webContents.send('mission:event', event)
}

ipcMain.handle('mission:list', async () => {
  const ids = await listMissions()
  const out: { id: string; goal: string; createdAt: number; status: string }[] = []
  for (const id of ids) {
    const mission = await loadMission(id)
    if (mission) out.push({ id: mission.id, goal: mission.goal, createdAt: mission.createdAt, status: mission.status })
  }
  return out.sort((a, b) => b.createdAt - a.createdAt)
})

ipcMain.handle('mission:get', async (_event, id: string) => loadMission(id))

ipcMain.handle('mission:start', async (event, goal: string, choice: BrainChoice, guide?: boolean) => {
  const text = goal.trim()
  if (text === '') throw new Error('A mission needs a goal.')
  if (missionControl) throw new Error('A mission is already running.')
  if (realTestControl) throw new Error('The real-world tests are running — stop them before starting a mission.')

  // A plain-language reason before anything is captured: a missing key, an
  // endpoint that is not loopback and not https, or a tier with no model.
  const problem = brainProblem(choice)
  if (problem !== null) throw new Error(problem)

  // The desktop of this machine: Windows on Windows, X11 elsewhere for now.
  const executor = nativeExecutor()
  const capability = await executor.capability()
  if (capability.kind === 'unavailable') {
    log('warn', 'mission', 'refused — desktop not ready', {
      executor: executor.label,
      problems: capability.problems
    })
    executor.stop?.()
    throw new Error(
      `The desktop is not ready (${executor.label}): ${capability.problems.join(' ') || 'unknown reason'}`
    )
  }

  const models = primaryModels(choice)
  const mission = createMission(text, models)
  const control = { stop: false, paused: false }
  missionControl = control
  const sender = event.sender
  const guideMode = guide === true
  const frameSize = { width: 0, height: 0 }
  overlay.clear()
  log('info', 'mission', 'requested', {
    id: mission.id,
    goal: text.slice(0, 240),
    guide: guideMode,
    engine: choice.engine,
    executor: executor.label
  })

  void (async () => {
    try {
      const done = await runMission({
        mission,
        executor,
        provider: brainProvider(choice),
        models,
        maxSteps: 30,
        guide: guideMode,
        shouldStop: () => control.stop,
        shouldPause: () => control.paused,
        // An irreversible command asks the window; the answer is the user's —
        // a short review pause, then it goes ahead on its own.
        confirm: (question) =>
          new Promise<boolean>((resolve) => {
            let settled = false
            let timer: ReturnType<typeof setTimeout> | undefined
            const finish = (ok: boolean): void => {
              if (settled) return
              settled = true
              if (timer !== undefined) clearTimeout(timer)
              if (pendingConfirm === finish) pendingConfirm = null
              resolve(ok)
            }
            timer = setTimeout(() => finish(true), REVIEW_PAUSE_MS)
            pendingConfirm = finish
            sendMission(sender, {
              type: 'confirm',
              question,
              seconds: Math.ceil(REVIEW_PAUSE_MS / 1000)
            })
          }),
        ...(guideMode
          ? {
              onAnnotate: (cmd: Parameters<Overlay['annotate']>[0]) =>
                overlay.annotate(cmd, frameSize.width, frameSize.height)
            }
          : {}),
        onStep: (step) => sendMission(sender, { type: 'step', step }),
        onShot: (shot) => {
          frameSize.width = shot.width
          frameSize.height = shot.height
          sendMission(sender, { type: 'shot', dataUrl: shot.dataUrl })
        },
        onLedger: (ledger) => sendMission(sender, { type: 'ledger', ledger })
      })
      await saveMission(done)
      log('info', 'mission', 'saved', { id: done.id, status: done.status })
      sendMission(sender, { type: 'done', mission: done })
      notifyMissionEnd(done.goal, done.status)
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err)
      log('error', 'mission', 'error', {
        id: mission.id,
        message,
        stack: err instanceof Error ? err.stack ?? '' : ''
      })
      sendMission(sender, { type: 'error', message })
      notifyMissionEnd(mission.goal, 'error')
    } finally {
      missionControl = null
      executor.stop?.()
      if (pendingConfirm) {
        const resolve = pendingConfirm
        pendingConfirm = null
        resolve(false)
      }
    }
  })()

  return { id: mission.id }
})

ipcMain.handle('mission:stop', async () => {
  if (missionControl) missionControl.stop = true
  log('info', 'mission', 'stop requested', { running: missionControl !== null })
  // A stop also declines a review card that is still waiting, and clears the overlay.
  if (pendingConfirm) {
    const resolve = pendingConfirm
    pendingConfirm = null
    resolve(false)
  }
  overlay.clear()
  return missionControl !== null
})

ipcMain.handle('mission:pause', async () => {
  if (!missionControl) return false
  missionControl.paused = !missionControl.paused
  log('info', 'mission', missionControl.paused ? 'paused' : 'resumed')
  return missionControl.paused
})

ipcMain.handle('mission:confirm', async (_event, ok: boolean) => {
  log('info', 'mission', 'review answered', { confirmed: ok })
  const resolve = pendingConfirm
  pendingConfirm = null
  if (resolve) resolve(ok)
  return true
})

// ---- the built-in real-world tests ----

ipcMain.handle('realtests:list', async () => realTestInfos(await allRealTests()))

ipcMain.handle('realtests:add', async (_event, input: { title?: string; description?: string; goal: string; maxSteps?: number }) => {
  await addCustomTest(input)
  return realTestInfos(await allRealTests())
})

ipcMain.handle('realtests:remove', async (_event, id: string) => {
  await removeCustomTest(id)
  return realTestInfos(await allRealTests())
})

ipcMain.handle('realtests:capability', async () => {
  const executor = nativeExecutor()
  try {
    return await executor.capability()
  } finally {
    executor.stop?.()
  }
})

ipcMain.handle('realtests:start', async (event, choice: BrainChoice, ids?: string[]) => {
  if (realTestControl !== null) throw new Error('The real-world tests are already running.')
  if (missionControl !== null) {
    throw new Error('A mission is running — stop it before starting the real-world tests.')
  }
  const problem = brainProblem(choice)
  if (problem !== null) throw new Error(problem)

  const executor = nativeExecutor()
  const capability = await executor.capability()
  if (capability.kind === 'unavailable') {
    executor.stop?.()
    log('warn', 'realtests', 'refused — desktop not ready', {
      executor: executor.label,
      problems: capability.problems
    })
    throw new Error(
      `The desktop is not ready (${executor.label}): ${capability.problems.join(' ') || 'unknown reason'}`
    )
  }

  const tests = await allRealTests()
  const wanted = ids !== undefined && ids.length > 0 ? new Set(ids) : null
  const selected = tests.filter((test) => wanted === null || wanted.has(test.id))
  if (selected.length === 0) {
    executor.stop?.()
    throw new Error('No real-world test matches the selected ids.')
  }

  const control = { stop: false }
  realTestControl = control
  const sender = event.sender
  const selectedIds = selected.map((test) => test.id)
  const send = (payload: RealTestEvent): void => {
    if (!sender.isDestroyed()) sender.send('realtests:event', payload)
  }
  log('info', 'realtests', 'requested', {
    tests: selectedIds,
    engine: choice.engine,
    executor: executor.label
  })

  void (async () => {
    overlay.clear()
    try {
      const models = primaryModels(choice)
      await runRealTests({
        choice,
        models,
        provider: brainProvider(choice),
        executor,
        tests,
        ids: selectedIds,
        shouldStop: () => control.stop,
        confirm: async (question) => {
          log('info', 'realtests', 'review pause', { question })
          return true
        },
        onEvent: send
      })
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err)
      log('error', 'realtests', 'run failed', {
        message,
        stack: err instanceof Error ? err.stack ?? '' : ''
      })
      send({ type: 'error', message })
    } finally {
      realTestControl = null
      executor.stop?.()
      overlay.clear()
    }
  })()

  return { started: true, tests: selectedIds }
})

ipcMain.handle('realtests:stop', async () => {
  if (realTestControl) realTestControl.stop = true
  log('info', 'realtests', 'stop requested', { running: realTestControl !== null })
  overlay.clear()
  return realTestControl !== null
})

async function runSmokeCheck(): Promise<void> {
  try {
    await lastLoad
    const productSurface = (await window?.webContents.executeJavaScript(
      "typeof window.reins === 'object' && typeof window.reins.switchMode === 'function' && typeof window.reins.getTheme === 'function' && typeof window.reins.setTheme === 'function'",
      true
    )) as unknown
    const capability = await x11.capability()
    process.stdout.write(`smoke: loaded product; ipc=${String(productSurface)}; x11=${capability.kind}\n`)
    await loadMode('lab')
    const labSurface = (await window?.webContents.executeJavaScript(
      "typeof window.reins === 'object' && typeof window.reins.settingsGet === 'function'",
      true
    )) as unknown
    process.stdout.write(`smoke: loaded lab; ipc=${String(labSurface)}\n`)
    setTimeout(() => app.quit(), 100)
  } catch (err) {
    process.stderr.write(`smoke: failed — ${err instanceof Error ? err.message : String(err)}\n`)
    app.exit(1)
  }
}

app.whenReady().then(async () => {
  await initProductSettings()
  const startMode: AppMode = isSmokeTest ? 'product' : currentMode
  log('info', 'app', 'ready', {
    version: app.getVersion(),
    platform: process.platform,
    arch: process.arch,
    build: buildSha(),
    mode: startMode,
    theme: productSettings.theme,
    keyStored,
    logFile: logFileFor(Date.now())
  })
  createWindow(startMode)

  // The OS theme can change while a forced theme is not set; keep the window
  // backing colour in step.
  nativeTheme.on('updated', () => {
    const background = windowBackground()
    for (const win of BrowserWindow.getAllWindows()) {
      if (!win.isDestroyed()) win.setBackgroundColor(background)
    }
  })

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
    // The CI launch check: both mode entries must reach did-finish-load and
    // expose the IPC surface, then the process exits cleanly.
    void runSmokeCheck()
  }
})

app.on('before-quit', () => {
  log('info', 'app', 'quitting')
  overlay.close()
  windows.stop()
  macos.stop()
})

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin' || isSmokeTest) app.quit()
})
