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
 * The part of the preload bridge the renderer uses.
 *
 * Declared once: two `Window.reins` declarations with different shapes do
 * not merge, one silently replaces the other and a method is then missing from
 * the type the renderer sees.
 */
export interface ReinsBridge {
  x11Capability: () => Promise<ExecutorCapability>
  x11Reset: (taskId: string) => Promise<boolean>
  x11Screenshot: () => Promise<Screenshot>
  x11Act: (cmd: Command) => Promise<ActResult>
  x11Snapshot: () => Promise<unknown>
  x11Describe: () => Promise<string>
  x11Stats: () => Promise<{ noChangeClicks: number; interrupts: number }>
  waylandCapability: () => Promise<ExecutorCapability>
  waylandReset: (taskId: string) => Promise<boolean>
  waylandScreenshot: () => Promise<Screenshot>
  waylandAct: (cmd: Command) => Promise<ActResult>
  waylandSnapshot: () => Promise<unknown>
  waylandDescribe: () => Promise<string>
  waylandStats: () => Promise<{ noChangeClicks: number; interrupts: number }>
  windowsCapability: () => Promise<ExecutorCapability>
  windowsReset: (taskId: string) => Promise<boolean>
  windowsScreenshot: () => Promise<Screenshot>
  windowsAct: (cmd: Command) => Promise<ActResult>
  windowsSnapshot: () => Promise<unknown>
  windowsDescribe: () => Promise<string>
  windowsStats: () => Promise<{ noChangeClicks: number; interrupts: number }>
  macosCapability: () => Promise<ExecutorCapability>
  macosReset: (taskId: string) => Promise<boolean>
  macosScreenshot: () => Promise<Screenshot>
  macosAct: (cmd: Command) => Promise<ActResult>
  macosSnapshot: () => Promise<unknown>
  macosDescribe: () => Promise<string>
  macosStats: () => Promise<{ noChangeClicks: number; interrupts: number }>
  subscriptions: () => Promise<SubscriptionInfo[]>
  subscriptionPlan: (id: SubscriptionId, goal: string) => Promise<string>
  missionList: () => Promise<MissionSummary[]>
  missionGet: (id: string) => Promise<Mission | null>
  missionStart: (goal: string, choice: BrainChoice, guide?: boolean) => Promise<{ id: string }>
  missionStop: () => Promise<boolean>
  missionPause: () => Promise<boolean>
  missionConfirm: (ok: boolean) => Promise<boolean>
  onMissionEvent: (callback: (event: MissionEvent) => void) => () => void
  /** The overlay's annotations while a Guide mission draws them. */
  onOverlayState: (callback: (state: OverlayState) => void) => () => void
  /** The newest log entries already recorded. */
  logsRecent: (limit?: number) => Promise<LogEntry[]>
  /** Where today's log file lives on disk. */
  logsPath: () => Promise<string>
  /** Open the log folder with the system. */
  openLogsFolder: () => Promise<boolean>
  /** Live log entries as they happen. */
  onLog: (callback: (entry: LogEntry) => void) => () => void
  /** The built-in and custom real-world tests. */
  realTestsList: () => Promise<RealTestInfo[]>
  /** Add your own real-world test goal; returns the updated list. */
  realTestsAdd: (input: RealTestInput) => Promise<RealTestInfo[]>
  /** Remove one of your custom tests by id; returns the updated list. */
  realTestsRemove: (id: string) => Promise<RealTestInfo[]>
  /** This machine's real desktop capability report. */
  realTestsCapability: () => Promise<ExecutorCapability>
  /** Start the real-world tests (all of them, or only the ids given). */
  realTestsStart: (choice: BrainChoice, ids?: string[]) => Promise<RealTestStart>
  /** Stop the running real-world test run. */
  realTestsStop: () => Promise<boolean>
  /** Live real-world test events: start, progress, result, finished, error. */
  onRealTestEvent: (callback: (event: RealTestEvent) => void) => () => void
  /** The desktop this machine has — where the first-run screen starts. */
  nativeDesktop: () => Promise<DesktopId>
  /** This machine's native desktop capability report. */
  desktopCapability: () => Promise<ExecutorCapability>
  /** Which mode the window is showing now. */
  modeGet: () => Promise<AppMode>
  /** Switch the window to the other mode; refused while a mission or real tests run. */
  switchMode: (mode: AppMode) => Promise<AppMode>
  /** Product settings and the OpenRouter key for this session (decrypted in main). */
  settingsGet: () => Promise<SettingsSnapshot>
  /** Save non-key Product settings (onboarding mark, brain, routing). */
  settingsUpdate: (patch: SettingsPatch) => Promise<ProductSettings>
  /** Set the OpenRouter key; stored encrypted when the system keychain is available. */
  settingsSetKey: (value: string) => Promise<{ stored: boolean }>
  /** The current theme source and whether the resolved theme is dark. */
  getTheme: () => Promise<{ source: ThemeSource; dark: boolean }>
  /** Set the theme (system, light or dark); persisted and applied to native chrome too. */
  setTheme: (source: ThemeSource) => Promise<{ source: ThemeSource; dark: boolean }>
  /** This build's version (from package.json, stamped in CI). */
  version: () => Promise<string>
  /** The update check, against the latest release's version. */
  checkUpdate: () => Promise<UpdateState>
  /** The newest versioned releases with their notes, for the Updates panel. */
  listUpdates: () => Promise<ReleaseList>
  /** Download the release's installer for this platform and open it with the system. */
  downloadUpdate: () => Promise<UpdateDownload>
  /** The bytes arriving while an update downloads. */
  onUpdateProgress: (callback: (progress: UpdateProgress) => void) => () => void
  /** Open the release page for the installer; any other URL is ignored. */
  openRelease: (url?: string) => Promise<boolean>
  /** Open one of the two macOS privacy panes, where a permission is granted. */
  openPrivacy: (kind: 'accessibility' | 'screen-recording') => Promise<boolean>
}

declare global {
  interface Window {
    reins: ReinsBridge
  }
}
