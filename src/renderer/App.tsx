import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { TASKS, type Task } from '../tasks/tasks'
import { MockProvider } from '../providers/mock'
import { FixtureExecutor } from '../main/executors/fixture'
import { X11ProxyExecutor } from './executors/x11'
import { WaylandProxyExecutor } from './executors/wayland'
import { WindowsProxyExecutor } from './executors/windows'
import { MacProxyExecutor } from './executors/macos'
import { SubscriptionPlanner } from './planners/subscription'
import { runSuite, type SuiteResult } from '../eval/runner'
import { renderReportMarkdown } from '../eval/report'
import { renderToDataUrl } from './fixture/renderBrowser'
import { DEFAULT_LOCAL_URL, DEFAULT_MODELS, NO_MODELS } from '../shared/routing'
import { brainProblem, brainProvider, primaryModels, type BrainChoice } from '../product/brain'
import type { UpdateDownload, UpdateProgress, UpdateState } from '../main/updates'
import type { Provider } from '../providers'
import type {
  DesktopId,
  ExecutorCapability,
  Planner,
  PlannerChoice,
  RunMode,
  RunResult,
  StepRecord,
  SubscriptionInfo,
  UndoEntry
} from '../shared/types'
import type { Ledger } from '../shared/ledger'
import { Lab } from './views/Lab'
import { RunView } from './views/Run'
import { ReinsMark } from './product/ReinsMark'
import { Results } from './views/Results'
import { LedgerView } from './views/Ledger'
import { Telemetry } from './views/Telemetry'
import { Welcome } from './views/Welcome'
import { RealTests } from './views/RealTests'
import { LogsView } from './views/Logs'
import { desktopLabel, desktopShort } from './product/DesktopPicker'
import { UpdateLine } from './product/UpdateNotice'
import { Icon, type IconName } from './ui/Icon'
import { ThemeMenu } from './ui/ThemeMenu'

export type Tab = 'lab' | 'run' | 'results' | 'ledger' | 'telemetry' | 'tests' | 'logs'

export function App(): React.ReactElement {
  const [tab, setTab] = useState<Tab>('lab')
  const [engine, setEngine] = useState<'mock' | 'openrouter' | 'local'>('mock')
  const [choice, setChoice] = useState<BrainChoice>({
    engine: 'openrouter',
    apiKey: '',
    localUrl: DEFAULT_LOCAL_URL,
    fallback: false,
    models: { ...DEFAULT_MODELS },
    localModels: { ...NO_MODELS },
    localVision: true
  })
  const [desktop, setDesktop] = useState<DesktopId>('fixture')
  /** True once the first-run screen is done — the only thing this app stores on disk. */
  const [onboarded, setOnboarded] = useState<boolean>(() => {
    try {
      return localStorage.getItem('reins.onboarded') === '1'
    } catch {
      return false
    }
  })
  const [update, setUpdate] = useState<UpdateState | null>(null)
  const [download, setDownload] = useState<UpdateDownload | null>(null)
  const [downloadProgress, setDownloadProgress] = useState<UpdateProgress | null>(null)
  const [downloading, setDownloading] = useState(false)
  const [capability, setCapability] = useState<ExecutorCapability | null>(null)
  const [planBrain, setPlanBrain] = useState<PlannerChoice>('worker')
  const [subscriptions, setSubscriptions] = useState<SubscriptionInfo[]>([])
  const [availableModels, setAvailableModels] = useState<string[]>([])
  const [running, setRunning] = useState(false)
  const [progress, setProgress] = useState({ done: 0, total: 0, label: '' })
  const [result, setResult] = useState<SuiteResult | null>(null)
  const [liveSteps, setLiveSteps] = useState<StepRecord[]>([])
  const [liveLedger, setLiveLedger] = useState<Ledger | null>(null)
  const [lastRun, setLastRun] = useState<RunResult | null>(null)
  /** The undo journal of the last run, newest last. Empty when nothing can be undone. */
  const [undo, setUndo] = useState<UndoEntry[]>([])
  const [screen, setScreen] = useState<string>('')
  const [error, setError] = useState<string | null>(null)
  const [switchingMode, setSwitchingMode] = useState(false)
  const [realTestsRunning, setRealTestsRunning] = useState(false)
  const canvasRef = useRef<HTMLCanvasElement | null>(null)

  const fixture = useMemo(
    () => new FixtureExecutor((d) => renderToDataUrl(d, canvasRef.current ?? undefined)),
    []
  )
  const x11 = useMemo(() => new X11ProxyExecutor(), [])
  const wayland = useMemo(() => new WaylandProxyExecutor(), [])
  const windows = useMemo(() => new WindowsProxyExecutor(), [])
  const macos = useMemo(() => new MacProxyExecutor(), [])
  const executor:
    | FixtureExecutor
    | X11ProxyExecutor
    | WaylandProxyExecutor
    | WindowsProxyExecutor
    | MacProxyExecutor =
    desktop === 'x11'
      ? x11
      : desktop === 'wayland'
        ? wayland
        : desktop === 'windows'
          ? windows
          : desktop === 'macos'
            ? macos
            : fixture

  const provider = useMemo<Provider>(() => {
    if (engine === 'mock') {
      // Reads the script of whichever task the executor is currently on.
      // One line per turn, so the two loops consume the script identically —
      // a batching mock would make them diverge for reasons that are not the
      // harness's doing.
      return new MockProvider(() => executor.currentTask?.script ?? [], 1)
    }
    return brainProvider(choice)
  }, [engine, choice, executor])

  const chooseEngine = useCallback((value: 'mock' | 'openrouter' | 'local') => {
    setEngine(value)
    if (value !== 'mock') setChoice((c) => ({ ...c, engine: value }))
  }, [])

  /** Why the chosen brain cannot start a run, or null when it can. */
  const problem = useMemo(() => (engine === 'mock' ? null : brainProblem(choice)), [engine, choice])

  useEffect(() => {
    // The model list comes from the providers the brain can reach: the key's
    // own, and the local endpoint when it is part of the brain. Debounced so
    // typing a key or a URL does not send a request per character.
    if (engine === 'mock') {
      setAvailableModels([])
      return
    }

    let alive = true
    const timer = setTimeout(() => {
      const pending = provider.listModels?.()
      if (!pending) return
      void pending
        .then((list) => {
          if (alive) setAvailableModels(list)
        })
        .catch(() => {
          if (alive) setAvailableModels([])
        })
    }, 400)

    return () => {
      alive = false
      clearTimeout(timer)
    }
  }, [engine, provider])

  const tasks = TASKS

  const refreshCapability = useCallback(async (): Promise<ExecutorCapability | null> => {
    const backend =
      desktop === 'wayland' ? wayland : desktop === 'windows' ? windows : desktop === 'macos' ? macos : x11
    try {
      const report = await backend.capability()
      setCapability(report)
      return report
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
      return null
    }
  }, [desktop, macos, wayland, windows, x11])

  useEffect(() => {
    // A frame from the other desktop would be a lie in the Lab preview.
    setScreen('')
    setUndo([])
    if (desktop === 'fixture') setCapability(null)
    else void refreshCapability()
  }, [desktop, refreshCapability])

  useEffect(() => {
    // The first-run screen starts on the desktop this machine has, with the
    // OpenRouter brain selected so it asks for the key, and the update check
    // asks the latest release which version it is.
    if (!onboarded) setEngine('openrouter')
    let alive = true
    void window.reins
      .nativeDesktop()
      .then((id) => {
        if (alive) setDesktop((current) => (current === 'fixture' ? id : current))
      })
      .catch(() => undefined)
    void window.reins
      .checkUpdate()
      .then((state) => {
        if (alive) setUpdate(state)
      })
      .catch(() => undefined)
    return () => {
      alive = false
    }
  }, [])

  useEffect(() => {
    // The bytes arriving while the installer downloads, from the main process.
    return window.reins.onUpdateProgress((data) => setDownloadProgress(data))
  }, [])

  useEffect(() => {
    let alive = true
    void window.reins
      .subscriptions()
      .then((list) => {
        if (alive) setSubscriptions(list)
      })
      .catch(() => undefined)
    return () => {
      alive = false
    }
  }, [])

  const planner = useMemo<Planner | undefined>(() => {
    if (planBrain === 'worker') return undefined
    const info = subscriptions.find((s) => s.id === planBrain)
    if (!info || !info.installed) return undefined
    return new SubscriptionPlanner(info.id, info.label)
  }, [planBrain, subscriptions])

  const preview = useCallback(
    async (taskId: string) => {
      const task = tasks.find((t) => t.id === taskId)
      if (!task) return
      setError(null)

      if (desktop !== 'fixture') {
        // A real desktop: reset points the executor at this task's script,
        // and the frame is this machine's screen, not a rendering of it.
        try {
          await executor.reset(taskId)
          const shot = await executor.screenshot()
          setScreen(shot.dataUrl)
        } catch (err) {
          setError(err instanceof Error ? err.message : String(err))
        }
        return
      }

      fixture.desktop.reset()
      task.setup?.(fixture.desktop)
      if (task.motion) fixture.desktop.motion = task.motion.map((m) => ({ ...m }))
      // A preview resets the fixture, which clears its undo journal.
      setUndo([])
      setScreen(renderToDataUrl(fixture.desktop, canvasRef.current ?? undefined))
    },
    [desktop, executor, fixture, tasks]
  )

  const run = useCallback(
    async (subset: Task[]) => {
      setError(null)

      // The per-task button on the Lab tab starts a run too: the brain is
      // checked here as well as on the Run button, with the same reason.
      if (engine !== 'mock' && problem !== null) {
        setError(problem)
        return
      }

      // A real desktop can change between the capability report and the click
      // on Run, so it is re-checked here and the run is refused with the
      // reason rather than failing halfway with a raw error.
      if (desktop !== 'fixture') {
        const report = await refreshCapability()
        const name = desktopShort(desktop)
        if (!report || report.problems.length > 0) {
          setError(
            report
              ? `Cannot start on the ${name} desktop: ${report.problems.join(' ')}`
              : `Cannot start on the ${name} desktop: the capability check failed.`
          )
          return
        }
      }

      setRunning(true)
      setResult(null)
      setLiveSteps([])
      setLiveLedger(null)
      setLastRun(null)
      setUndo([])

      const modes: RunMode[] = ['naive', 'harness']
      setProgress({ done: 0, total: subset.length * modes.length, label: 'starting' })

      try {
        let index = 0
        const suite = await runSuite({
          tasks: subset,
          executor,
          provider,
          models: primaryModels(choice),
          modes,
          maxSteps: 30,
          planner,
          // Every frame the executor captures lands in the Lab preview: on the
          // real desktop that is the live screen, on the fixture it is the
          // cached deterministic render.
          onShot: (shot) => setScreen(shot.dataUrl),
          onResult: (r) => {
            index += 1
            setProgress({ done: index, total: subset.length * modes.length, label: `${r.taskId} · ${r.mode}` })
            setLastRun(r)
            setLiveSteps(r.steps)
          },
          onStep: (step) => setLiveSteps((prev) => [...prev.slice(-40), step]),
          onLedger: (l) => setLiveLedger(l)
        })
        setResult(suite)
        if (desktop === 'fixture') {
          // The undo journal of the last run is what the Results tab reverts.
          setUndo([...fixture.desktop.journal])
          setScreen(renderToDataUrl(fixture.desktop, canvasRef.current ?? undefined))
        }
        setTab('results')
      } catch (err) {
        setError(err instanceof Error ? err.message : String(err))
      } finally {
        setRunning(false)
      }
    },
    [choice, desktop, engine, executor, fixture, planner, problem, provider, refreshCapability]
  )

  const startAll = useCallback(() => void run(tasks), [run, tasks])
  const runOne = useCallback((id: string) => {
    const task = tasks.find((t) => t.id === id)
    if (task) void run([task])
  }, [run, tasks])

  const openPrivacy = useCallback((kind: 'accessibility' | 'screen-recording') => {
    void window.reins.openPrivacy(kind)
  }, [])

  const openRelease = useCallback(() => {
    void window.reins.openRelease()
  }, [])

  const switchToProduct = useCallback(async () => {
    if (switchingMode || running || realTestsRunning) return
    setSwitchingMode(true)
    try {
      await window.reins.switchMode('product')
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
      setSwitchingMode(false)
    }
  }, [switchingMode, running, realTestsRunning])

  /** One click: download the release's installer for this platform and open it. */
  const downloadUpdate = useCallback(() => {
    if (downloading) return
    setDownload(null)
    setDownloadProgress(null)
    setDownloading(true)
    void window.reins
      .downloadUpdate()
      .then((result) => setDownload(result))
      .catch((err) =>
        setDownload({ ok: false, detail: err instanceof Error ? err.message : String(err) })
      )
      .finally(() => setDownloading(false))
  }, [downloading])

  /**
   * Leave the first-run screen. "The first action" runs the first task on
   * the desktop that was chosen; "Skip" just opens the app. The done mark is
   * the only thing this app keeps on disk — the key stays in memory.
   */
  const finishOnboarding = useCallback(
    (first: boolean) => {
      try {
        localStorage.setItem('reins.onboarded', '1')
      } catch {
        // Storage can be refused; the screen is then shown again next launch.
      }
      setOnboarded(true)
      if (first) {
        setTab('lab')
        runOne(tasks[0]?.id ?? '')
      }
    },
    [runOne, tasks]
  )

  const undoLastRun = useCallback(() => {
    // Revert the last run's mutations in reverse order, newest first, until
    // the journal is empty.
    let reverted = fixture.desktop.undoLast()
    while (reverted !== null) reverted = fixture.desktop.undoLast()
    setUndo([])
    setScreen(renderToDataUrl(fixture.desktop, canvasRef.current ?? undefined))
  }, [fixture])

  const report = result ? renderReportMarkdown(result) : ''

  const navItems: { key: Tab; label: string; icon: IconName; count: number | null }[] = [
    { key: 'lab', label: 'Lab', icon: 'science', count: tasks.length },
    { key: 'run', label: 'Run', icon: 'play_circle', count: null },
    {
      key: 'results',
      label: 'Results',
      icon: 'bar_chart',
      count: result ? result.runs.filter((r) => r.passed).length : null
    },
    { key: 'ledger', label: 'Ledger', icon: 'checklist', count: liveLedger ? liveLedger.items.length : null },
    { key: 'telemetry', label: 'Telemetry', icon: 'monitoring', count: null },
    { key: 'tests', label: 'Real tests', icon: 'fact_check', count: null },
    { key: 'logs', label: 'Logs', icon: 'article', count: null }
  ]
  const currentTab = navItems.find((item) => item.key === tab)
  const switchBlocked = running || realTestsRunning || switchingMode

  return (
    <div className="scaffold lab-app">
      <aside className="drawer lab-drawer">
        <div className="drawer-brand">
          <ReinsMark size={32} />
          <span>
            Reins
            <small>Lab · measures the harness</small>
          </span>
        </div>

        {onboarded && (
          <div className="drawer-list">
            {navItems.map((item) => (
              <button
                key={item.key}
                className={`drawer-item ${tab === item.key ? 'active' : ''}`}
                aria-current={tab === item.key ? 'page' : undefined}
                onClick={() => setTab(item.key)}
              >
                <Icon name={item.icon} size={20} />
                <span>{item.label}</span>
                {item.count !== null && <span className="count">{item.count}</span>}
              </button>
            ))}
          </div>
        )}

        <div className="drawer-footer">
          <div className="drawer-status muted">
            {running ? `running · ${progress.done}/${progress.total}` : 'idle'}
            <br />
            {engine === 'mock'
              ? 'mock brain (no key)'
              : engine === 'local'
                ? 'local endpoint'
                : choice.fallback
                  ? 'OpenRouter → local fallback'
                  : 'OpenRouter'}
            <br />
            {desktopLabel(desktop)}
          </div>
          {update !== null && (update.state === 'available' || downloading || download !== null) && (
            <div className="drawer-update muted">
              <UpdateLine
                update={update}
                download={download}
                downloading={downloading}
                progress={downloadProgress}
                onDownload={downloadUpdate}
                onOpenRelease={openRelease}
              />
            </div>
          )}
          <button
            className="drawer-item"
            disabled={switchBlocked}
            title={
              switchBlocked
                ? 'Stop the run before switching modes'
                : 'Switch to the Product app'
            }
            onClick={() => void switchToProduct()}
          >
            <Icon name="swap" size={20} />
            <span>Switch to Product</span>
          </button>
        </div>
      </aside>

      <div className="scaffold-main">
        <header className="top-app-bar">
          <h1 className="top-app-bar-title">{onboarded ? currentTab?.label ?? 'Lab' : 'Welcome'}</h1>
          <div className="top-app-bar-actions">
            <ThemeMenu />
          </div>
        </header>

        <main className="content">
          <div className="content-inner">
            {!onboarded ? (
              <Welcome
                engine={engine}
                setEngine={chooseEngine}
                choice={choice}
                setChoice={setChoice}
                brainProblem={problem}
                desktop={desktop}
                setDesktop={setDesktop}
                capability={capability}
                onRecheck={() => void refreshCapability()}
                onOpenPrivacy={openPrivacy}
                firstTask={{ id: tasks[0]?.id ?? 'T01', title: tasks[0]?.title ?? 'the first task' }}
                onFirstAction={() => finishOnboarding(true)}
                onSkip={() => finishOnboarding(false)}
                update={update}
                download={download}
                downloading={downloading}
                progress={downloadProgress}
                onDownload={downloadUpdate}
                onOpenRelease={openRelease}
              />
            ) : (
              <>
                {error && (
                  <div className="banner error" role="alert">
                    <Icon name="error" size={20} />
                    <span className="mono">{error}</span>
                  </div>
                )}

                {tab === 'lab' && (
                  <Lab
                    tasks={tasks}
                    screen={screen}
                    canvasRef={canvasRef}
                    onPreview={preview}
                    onRunOne={runOne}
                    running={running}
                  />
                )}

                {tab === 'run' && (
                  <RunView
                    engine={engine}
                    setEngine={chooseEngine}
                    choice={choice}
                    setChoice={setChoice}
                    brainProblem={problem}
                    desktop={desktop}
                    setDesktop={setDesktop}
                    capability={capability}
                    onRecheck={() => void refreshCapability()}
                    onOpenPrivacy={openPrivacy}
                    planBrain={planBrain}
                    setPlanBrain={setPlanBrain}
                    subscriptions={subscriptions}
                    running={running}
                    progress={progress}
                    onStart={startAll}
                    taskCount={tasks.length}
                    availableModels={availableModels}
                  />
                )}

                {tab === 'results' && (
                  <Results result={result} report={report} lastRun={lastRun} undo={undo} onUndo={undoLastRun} />
                )}
                {tab === 'ledger' && <LedgerView ledger={liveLedger} lastRun={lastRun} />}
                {tab === 'telemetry' && <Telemetry result={result} steps={liveSteps} />}
                <div style={{ display: tab === 'tests' ? undefined : 'none' }}>
                  <RealTests
                    engine={engine}
                    setEngine={chooseEngine}
                    choice={choice}
                    setChoice={setChoice}
                    availableModels={availableModels}
                    brainProblem={problem}
                    onRunningChange={setRealTestsRunning}
                  />
                </div>
                <div style={{ display: tab === 'logs' ? undefined : 'none' }}>
                  <LogsView />
                </div>
              </>
            )}
          </div>
        </main>
      </div>
    </div>
  )
}
