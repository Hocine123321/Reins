import { contextBridge, ipcRenderer } from 'electron'
import type {
  ActResult,
  Command,
  DesktopId,
  ExecutorCapability,
  OverlayState,
  Screenshot,
  SubscriptionId,
  SubscriptionInfo
} from '../shared/types'
import type { Mission, MissionEvent, MissionSummary } from '../product/mission'
import type { BrainChoice } from '../product/brain'
import type { AppMode, ProductSettings, SettingsPatch, SettingsSnapshot, ThemeSource } from '../product/settings'
import type { RealTestEvent, RealTestInfo, RealTestInput, RealTestStart } from '../product/real-tests'
import type { LogEntry } from '../shared/log'
import type { ReleaseList, UpdateDownload, UpdateProgress, UpdateState } from '../main/updates'

/**
 * The only surface the renderer can reach. Everything else — the providers, the
 * runtime, the scorer — is plain TypeScript imported directly, which is why the
 * app and the CI run share one implementation.
 */
const api = {
  renderFixture: (): Promise<{ dataUrl: string; frameId: number }> => ipcRenderer.invoke('fixture:render'),
  listTasks: (): Promise<{ id: string; title: string; category: string; goal: string }[]> =>
    ipcRenderer.invoke('tasks:list'),
  x11Capability: (): Promise<ExecutorCapability> => ipcRenderer.invoke('x11:capability'),
  x11Reset: (taskId: string): Promise<boolean> => ipcRenderer.invoke('x11:reset', taskId),
  x11Screenshot: (): Promise<Screenshot> => ipcRenderer.invoke('x11:screenshot'),
  x11Act: (cmd: Command): Promise<ActResult> => ipcRenderer.invoke('x11:act', cmd),
  x11Snapshot: (): Promise<unknown> => ipcRenderer.invoke('x11:snapshot'),
  x11Describe: (): Promise<string> => ipcRenderer.invoke('x11:describe'),
  x11Stats: (): Promise<{ noChangeClicks: number; interrupts: number }> =>
    ipcRenderer.invoke('x11:stats'),
  waylandCapability: (): Promise<ExecutorCapability> => ipcRenderer.invoke('wayland:capability'),
  waylandReset: (taskId: string): Promise<boolean> => ipcRenderer.invoke('wayland:reset', taskId),
  waylandScreenshot: (): Promise<Screenshot> => ipcRenderer.invoke('wayland:screenshot'),
  waylandAct: (cmd: Command): Promise<ActResult> => ipcRenderer.invoke('wayland:act', cmd),
  waylandSnapshot: (): Promise<unknown> => ipcRenderer.invoke('wayland:snapshot'),
  waylandDescribe: (): Promise<string> => ipcRenderer.invoke('wayland:describe'),
  waylandStats: (): Promise<{ noChangeClicks: number; interrupts: number }> =>
    ipcRenderer.invoke('wayland:stats'),
  windowsCapability: (): Promise<ExecutorCapability> => ipcRenderer.invoke('windows:capability'),
  windowsReset: (taskId: string): Promise<boolean> => ipcRenderer.invoke('windows:reset', taskId),
  windowsScreenshot: (): Promise<Screenshot> => ipcRenderer.invoke('windows:screenshot'),
  windowsAct: (cmd: Command): Promise<ActResult> => ipcRenderer.invoke('windows:act', cmd),
  windowsSnapshot: (): Promise<unknown> => ipcRenderer.invoke('windows:snapshot'),
  windowsDescribe: (): Promise<string> => ipcRenderer.invoke('windows:describe'),
  windowsStats: (): Promise<{ noChangeClicks: number; interrupts: number }> =>
    ipcRenderer.invoke('windows:stats'),
  macosCapability: (): Promise<ExecutorCapability> => ipcRenderer.invoke('macos:capability'),
  macosReset: (taskId: string): Promise<boolean> => ipcRenderer.invoke('macos:reset', taskId),
  macosScreenshot: (): Promise<Screenshot> => ipcRenderer.invoke('macos:screenshot'),
  macosAct: (cmd: Command): Promise<ActResult> => ipcRenderer.invoke('macos:act', cmd),
  macosSnapshot: (): Promise<unknown> => ipcRenderer.invoke('macos:snapshot'),
  macosDescribe: (): Promise<string> => ipcRenderer.invoke('macos:describe'),
  macosStats: (): Promise<{ noChangeClicks: number; interrupts: number }> =>
    ipcRenderer.invoke('macos:stats'),
  subscriptions: (): Promise<SubscriptionInfo[]> => ipcRenderer.invoke('subscription:check'),
  subscriptionPlan: (id: SubscriptionId, goal: string): Promise<string> =>
    ipcRenderer.invoke('subscription:plan', id, goal),
  missionList: (): Promise<MissionSummary[]> => ipcRenderer.invoke('mission:list'),
  missionGet: (id: string): Promise<Mission | null> => ipcRenderer.invoke('mission:get', id),
  missionStart: (goal: string, choice: BrainChoice, guide?: boolean): Promise<{ id: string }> =>
    ipcRenderer.invoke('mission:start', goal, choice, guide === true),
  missionStop: (): Promise<boolean> => ipcRenderer.invoke('mission:stop'),
  missionPause: (): Promise<boolean> => ipcRenderer.invoke('mission:pause'),
  missionConfirm: (ok: boolean): Promise<boolean> => ipcRenderer.invoke('mission:confirm', ok),
  onMissionEvent: (callback: (event: MissionEvent) => void): (() => void) => {
    const listener = (_event: unknown, data: MissionEvent): void => callback(data)
    ipcRenderer.on('mission:event', listener)
    return () => {
      ipcRenderer.removeListener('mission:event', listener)
    }
  },
  onOverlayState: (callback: (state: OverlayState) => void): (() => void) => {
    const listener = (_event: unknown, data: OverlayState): void => callback(data)
    ipcRenderer.on('overlay:state', listener)
    return () => {
      ipcRenderer.removeListener('overlay:state', listener)
    }
  },
  logsRecent: (limit?: number): Promise<LogEntry[]> => ipcRenderer.invoke('logs:recent', limit ?? 500),
  logsPath: (): Promise<string> => ipcRenderer.invoke('logs:path'),
  openLogsFolder: (): Promise<boolean> => ipcRenderer.invoke('logs:open'),
  onLog: (callback: (entry: LogEntry) => void): (() => void) => {
    const listener = (_event: unknown, data: LogEntry): void => callback(data)
    ipcRenderer.on('logs:entry', listener)
    return () => {
      ipcRenderer.removeListener('logs:entry', listener)
    }
  },
  realTestsList: (): Promise<RealTestInfo[]> => ipcRenderer.invoke('realtests:list'),
  realTestsAdd: (input: RealTestInput): Promise<RealTestInfo[]> =>
    ipcRenderer.invoke('realtests:add', input),
  realTestsRemove: (id: string): Promise<RealTestInfo[]> => ipcRenderer.invoke('realtests:remove', id),
  realTestsCapability: (): Promise<ExecutorCapability> => ipcRenderer.invoke('realtests:capability'),
  realTestsStart: (choice: BrainChoice, ids?: string[]): Promise<RealTestStart> =>
    ipcRenderer.invoke('realtests:start', choice, ids),
  realTestsStop: (): Promise<boolean> => ipcRenderer.invoke('realtests:stop'),
  onRealTestEvent: (callback: (event: RealTestEvent) => void): (() => void) => {
    const listener = (_event: unknown, data: RealTestEvent): void => callback(data)
    ipcRenderer.on('realtests:event', listener)
    return () => {
      ipcRenderer.removeListener('realtests:event', listener)
    }
  },
  /** Which mode the window is showing now: the polished Product app or the Lab. */
  modeGet: (): Promise<AppMode> => ipcRenderer.invoke('mode:get'),
  /** Switch the window to the other mode. Refused while a mission or real tests run. */
  switchMode: (mode: AppMode): Promise<AppMode> => ipcRenderer.invoke('mode:switch', mode),
  /** Product settings and the OpenRouter key for this session (decrypted in main). */
  settingsGet: (): Promise<SettingsSnapshot> => ipcRenderer.invoke('settings:get'),
  /** Save non-key Product settings (onboarding mark, brain, routing). */
  settingsUpdate: (patch: SettingsPatch): Promise<ProductSettings> => ipcRenderer.invoke('settings:update', patch),
  /** Set the OpenRouter key; stored encrypted when the system keychain is available. */
  settingsSetKey: (value: string): Promise<{ stored: boolean }> => ipcRenderer.invoke('settings:setKey', value),
  /** The current theme source and whether the resolved theme is dark. */
  getTheme: (): Promise<{ source: ThemeSource; dark: boolean }> => ipcRenderer.invoke('theme:get'),
  /** Set the theme: system, light or dark. Persisted and applied to native chrome too. */
  setTheme: (source: ThemeSource): Promise<{ source: ThemeSource; dark: boolean }> =>
    ipcRenderer.invoke('theme:set', source),
  /** This machine's native desktop capability report. */
  desktopCapability: (): Promise<ExecutorCapability> => ipcRenderer.invoke('desktop:capability'),
  version: (): Promise<string> => ipcRenderer.invoke('app:version'),
  nativeDesktop: (): Promise<DesktopId> => ipcRenderer.invoke('desktop:native'),
  checkUpdate: (): Promise<UpdateState> => ipcRenderer.invoke('updates:check'),
  /** The newest versioned releases with their notes, for the Updates panel. */
  listUpdates: (): Promise<ReleaseList> => ipcRenderer.invoke('updates:releases'),
  downloadUpdate: (): Promise<UpdateDownload> => ipcRenderer.invoke('updates:download'),
  onUpdateProgress: (callback: (progress: UpdateProgress) => void): (() => void) => {
    const listener = (_event: unknown, data: UpdateProgress): void => callback(data)
    ipcRenderer.on('updates:progress', listener)
    return () => {
      ipcRenderer.removeListener('updates:progress', listener)
    }
  },
  openRelease: (url?: string): Promise<boolean> => ipcRenderer.invoke('shell:release', url ?? ''),
  openPrivacy: (kind: 'accessibility' | 'screen-recording'): Promise<boolean> =>
    ipcRenderer.invoke('shell:privacy', kind)
}

contextBridge.exposeInMainWorld('reins', api)

export type ReinsApi = typeof api
