import React, { useCallback, useEffect, useRef, useState } from 'react'
import type { Mission, MissionEvent, MissionSummary } from '../../product/mission'
import type { BrainChoice } from '../../product/brain'
import { brainProblem, brainProvider } from '../../product/brain'
import type { Ledger } from '../../shared/ledger'
import type { DesktopId, ExecutorCapability, StepRecord } from '../../shared/types'
import type { ReleaseList, UpdateDownload, UpdateProgress, UpdateState } from '../../main/updates'
import {
  brainSettingsOf,
  toBrainChoice,
  type AppMode,
  type ProductSettings
} from '../../product/settings'
import { ReinsMark, Waveform } from './ReinsMark'
import { ProductOnboarding } from './ProductOnboarding'
import { ProductSettingsPanel } from './ProductSettings'
import { ProductUpdates } from './ProductUpdates'
import {
  ProductMissionView,
  missionStatusLabel,
  missionStatusTone
} from './ProductMissionView'
import { Icon } from '../ui/Icon'
import { Snackbar } from '../ui/Snackbar'
import { ThemeMenu } from '../ui/ThemeMenu'
import { useTheme } from '../ui/theme'

/**
 * Product mode: the shipping face of Reins.
 *
 * First run is an onboarding screen (brain + desktop access). After that the
 * app is a home composer, the live task view (screen, plan checklist, review
 * pauses, plain-language result) and a history of saved tasks. Settings hold
 * the brain, routing, desktop permissions and updates; `Details` exposes the
 * plan, verifier evidence and steps. No fixture, mock, scores, telemetry or
 * logs live here — those stay in Lab mode.
 */
export function ProductApp(): React.ReactElement {
  const [loaded, setLoaded] = useState(false)
  const [settings, setSettings] = useState<ProductSettings | null>(null)
  const [choice, setChoice] = useState<BrainChoice | null>(null)
  const [keyStored, setKeyStored] = useState(false)
  const [desktop, setDesktop] = useState<DesktopId>('x11')
  const [capability, setCapability] = useState<ExecutorCapability | null>(null)
  const [version, setVersion] = useState('')
  const [availableModels, setAvailableModels] = useState<string[]>([])
  const [update, setUpdate] = useState<UpdateState | null>(null)
  const [releases, setReleases] = useState<ReleaseList | null>(null)
  const [checkingUpdates, setCheckingUpdates] = useState(false)
  const [download, setDownload] = useState<UpdateDownload | null>(null)
  const [downloadProgress, setDownloadProgress] = useState<UpdateProgress | null>(null)
  const [downloading, setDownloading] = useState(false)
  const [showSettings, setShowSettings] = useState(false)
  const [showUpdates, setShowUpdates] = useState(false)
  const [goal, setGoal] = useState('')
  const [guide, setGuide] = useState(false)
  const [running, setRunning] = useState(false)
  const [paused, setPaused] = useState(false)
  const [confirming, setConfirming] = useState<{ question: string; deadline: number; windowMs: number } | null>(null)
  const [screen, setScreen] = useState('')
  const [ledger, setLedger] = useState<Ledger | null>(null)
  const [steps, setSteps] = useState<StepRecord[]>([])
  const [mission, setMission] = useState<Mission | null>(null)
  const [history, setHistory] = useState<MissionSummary[]>([])
  const [error, setError] = useState<string | null>(null)
  const [stoppedByUser, setStoppedByUser] = useState(false)
  const [showMission, setShowMission] = useState(false)
  const [starting, setStarting] = useState(false)
  const [switching, setSwitching] = useState(false)
  const goalRef = useRef<HTMLTextAreaElement | null>(null)
  const savedBrainRef = useRef('')
  const savedKeyRef = useRef('')
  const theme = useTheme()

  const refreshHistory = useCallback(async (): Promise<void> => {
    try {
      setHistory(await window.reins.missionList())
    } catch {
      // History is a convenience; the app still works without it.
    }
  }, [])

  const refreshCapability = useCallback(async (): Promise<void> => {
    try {
      setCapability(await window.reins.desktopCapability())
    } catch {
      setCapability(null)
    }
  }, [])

  const openPrivacy = useCallback((kind: 'accessibility' | 'screen-recording'): void => {
    void window.reins.openPrivacy(kind)
  }, [])

  // Load settings, the machine's desktop, version, update state and history.
  useEffect(() => {
    let alive = true
    const load = async (): Promise<void> => {
      try {
        const snapshot = await window.reins.settingsGet()
        if (!alive) return
        const brain = toBrainChoice(snapshot.settings, snapshot.apiKey)
        setSettings(snapshot.settings)
        setChoice(brain)
        setKeyStored(snapshot.keyStored)
        savedBrainRef.current = JSON.stringify(brainSettingsOf(brain))
        savedKeyRef.current = snapshot.apiKey
        setLoaded(true)

        const [native, cap, ver, upd, missions, list] = await Promise.all([
          window.reins.nativeDesktop().catch(() => 'x11' as DesktopId),
          window.reins.desktopCapability().catch(() => null),
          window.reins.version().catch(() => ''),
          window.reins.checkUpdate().catch(() => null),
          window.reins.missionList().catch(() => [] as MissionSummary[]),
          window.reins.listUpdates().catch(() => null)
        ])
        if (!alive) return
        setDesktop(native)
        setCapability(cap)
        setVersion(ver)
        setUpdate(upd)
        setHistory(missions)
        setReleases(list)
      } catch (err) {
        if (!alive) return
        setError(err instanceof Error ? err.message : String(err))
        setLoaded(true)
      }
    }
    void load()
    return () => {
      alive = false
    }
  }, [])

  // Save the brain (debounced) and the key whenever they change in Product mode.
  const persistChoice = useCallback(async (brain: BrainChoice): Promise<void> => {
    const brainSettings = brainSettingsOf(brain)
    const brainJson = JSON.stringify(brainSettings)
    if (brainJson !== savedBrainRef.current) {
      const saved = await window.reins.settingsUpdate({ brain: brainSettings })
      savedBrainRef.current = JSON.stringify(saved.brain)
      setSettings(saved)
    }
    if (brain.apiKey !== savedKeyRef.current) {
      const previous = savedKeyRef.current
      savedKeyRef.current = brain.apiKey
      try {
        const result = await window.reins.settingsSetKey(brain.apiKey)
        setKeyStored(result.stored)
      } catch (err) {
        savedKeyRef.current = previous
        throw err
      }
    }
  }, [])

  useEffect(() => {
    if (!loaded || choice === null) return
    if (
      JSON.stringify(brainSettingsOf(choice)) === savedBrainRef.current &&
      choice.apiKey === savedKeyRef.current
    ) {
      return
    }
    const timer = setTimeout(() => {
      void persistChoice(choice).catch(() => undefined)
    }, 450)
    return () => clearTimeout(timer)
  }, [choice, loaded, persistChoice])

  // The model ids the current brain can reach, for the routing fields in Settings.
  useEffect(() => {
    if (choice === null) return
    const brain = choice
    let alive = true
    const timer = setTimeout(() => {
      const pending = brainProvider(brain).listModels?.()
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
  }, [choice?.engine, choice?.apiKey, choice?.fallback, choice?.localUrl])

  // Live mission events from the main process.
  useEffect(() => {
    return window.reins.onMissionEvent((event: MissionEvent) => {
      if (event.type === 'step') setSteps((previous) => [...previous, event.step])
      else if (event.type === 'shot') setScreen(event.dataUrl)
      else if (event.type === 'confirm') {
        const seconds = event.seconds ?? 5
        setConfirming({ question: event.question, deadline: Date.now() + seconds * 1000, windowMs: seconds * 1000 })
      } else if (event.type === 'ledger') setLedger(event.ledger)
      else if (event.type === 'done') {
        setMission(event.mission)
        setRunning(false)
        setPaused(false)
        setConfirming(null)
        void refreshHistory()
      } else if (event.type === 'error') {
        setError(event.message)
        setRunning(false)
        setPaused(false)
        setConfirming(null)
      }
    })
  }, [refreshHistory])

  // The review card disappears when its countdown ends — the main process goes
  // ahead on its own at the same moment unless the user answered first.
  useEffect(() => {
    if (confirming === null) return
    const remaining = Math.max(0, confirming.deadline - Date.now())
    const timer = setTimeout(() => setConfirming(null), remaining + 80)
    return () => clearTimeout(timer)
  }, [confirming])

  // Esc stops a running task — except while the settings or updates panel is open.
  useEffect(() => {
    const onKey = (event: KeyboardEvent): void => {
      if (event.key === 'Escape' && running && !showSettings && !showUpdates) {
        setStoppedByUser(true)
        void window.reins.missionStop()
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [running, showSettings, showUpdates])

  useEffect(() => {
    return window.reins.onUpdateProgress((progress) => setDownloadProgress(progress))
  }, [])

  const start = useCallback(async () => {
    if (choice === null || running || starting) return
    const text = goal.trim()
    if (text === '') return
    const problem = brainProblem(choice)
    if (problem !== null) {
      setError(problem)
      return
    }
    if (capability === null) {
      setError('Still checking access to your desktop — try again in a moment.')
      return
    }
    if (capability.kind === 'unavailable' || capability.problems.length > 0) {
      setError(
        `Reins can’t control your desktop yet: ${capability.problems.join(' ') || 'a required permission is missing.'} Open Settings → Desktop access.`
      )
      return
    }
    setError(null)
    setSteps([])
    setLedger(null)
    setMission(null)
    setScreen('')
    setStoppedByUser(false)
    setConfirming(null)
    setPaused(false)
    setStarting(true)
    setShowMission(true)
    try {
      await window.reins.missionStart(text, choice, guide)
      setRunning(true)
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
      setShowMission(false)
    } finally {
      setStarting(false)
    }
  }, [choice, running, starting, goal, capability, guide])

  const stop = useCallback(() => {
    if (!running) return
    setStoppedByUser(true)
    void window.reins.missionStop()
  }, [running])

  const togglePause = useCallback(() => {
    void window.reins.missionPause().then(setPaused)
  }, [])

  const newTask = useCallback(() => {
    if (running) return
    setShowMission(false)
    setMission(null)
    setSteps([])
    setLedger(null)
    setScreen('')
    setGoal('')
    setError(null)
    setStoppedByUser(false)
    setConfirming(null)
    setPaused(false)
    setTimeout(() => goalRef.current?.focus(), 0)
  }, [running])

  const openMission = useCallback(
    async (id: string) => {
      if (running) return
      try {
        const loadedMission = await window.reins.missionGet(id)
        if (!loadedMission) return
        setMission(loadedMission)
        setSteps(loadedMission.steps)
        setLedger(loadedMission.ledger)
        setGoal(loadedMission.goal)
        setScreen(
          loadedMission.verifierFrame ?? loadedMission.steps[loadedMission.steps.length - 1]?.frame ?? ''
        )
        setShowMission(true)
        setError(null)
        setStoppedByUser(false)
        setRunning(false)
        setPaused(false)
        setConfirming(null)
      } catch (err) {
        setError(err instanceof Error ? err.message : String(err))
      }
    },
    [running]
  )

  const completeOnboarding = useCallback(async () => {
    if (choice === null || starting) return
    const problem = brainProblem(choice)
    if (problem !== null) {
      setError(problem)
      return
    }
    setStarting(true)
    setError(null)
    try {
      await persistChoice(choice)
      const saved = await window.reins.settingsUpdate({ productOnboarded: true })
      setSettings(saved)
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
    } finally {
      setStarting(false)
    }
  }, [choice, starting, persistChoice])

  const switchMode = useCallback(
    async (mode: AppMode) => {
      if (switching || running) return
      setSwitching(true)
      try {
        await window.reins.switchMode(mode)
      } catch (err) {
        setError(err instanceof Error ? err.message : String(err))
        setSwitching(false)
      }
    },
    [switching, running]
  )

  const downloadUpdate = useCallback(() => {
    if (downloading) return
    setDownload(null)
    setDownloading(true)
    void window.reins
      .downloadUpdate()
      .then((result) => setDownload(result))
      .catch((err) =>
        setDownload({ ok: false, detail: err instanceof Error ? err.message : String(err) })
      )
      .finally(() => setDownloading(false))
  }, [downloading])

  const openRelease = useCallback(
    (url?: string) => {
      void window.reins.openRelease(url ?? update?.url)
    },
    [update]
  )

  const refreshUpdates = useCallback(async (): Promise<void> => {
    if (checkingUpdates) return
    setCheckingUpdates(true)
    try {
      const [state, list] = await Promise.all([
        window.reins.checkUpdate().catch(() => null),
        window.reins.listUpdates().catch(() => null)
      ])
      if (state !== null) setUpdate(state)
      if (list !== null) setReleases(list)
    } finally {
      setCheckingUpdates(false)
    }
  }, [checkingUpdates])

  const openUpdates = useCallback(() => {
    setShowUpdates(true)
    void refreshUpdates()
  }, [refreshUpdates])

  if (!loaded) {
    return (
      <div className="product-loading">
        <ReinsMark size={44} />
        <span>Starting Reins…</span>
      </div>
    )
  }

  if (settings === null || choice === null) {
    return (
      <div className="product-loading">
        <ReinsMark size={44} />
        <span>{error ?? 'Reins couldn’t load its settings.'}</span>
        <button className="ghost" onClick={() => window.location.reload()}>
          Try again
        </button>
      </div>
    )
  }

  if (!settings.productOnboarded) {
    return (
      <ProductOnboarding
        choice={choice}
        setChoice={setChoice}
        brainProblem={brainProblem(choice)}
        desktop={desktop}
        capability={capability}
        onRecheck={() => void refreshCapability()}
        onOpenPrivacy={openPrivacy}
        update={update}
        download={download}
        downloading={downloading}
        progress={downloadProgress}
        onDownload={downloadUpdate}
        onOpenRelease={openRelease}
        onStart={() => void completeOnboarding()}
        starting={starting}
        error={error}
      />
    )
  }

  const problem = brainProblem(choice)
  const canStart = !running && !starting && goal.trim() !== '' && problem === null

  return (
    <div className="scaffold product-app">
      <aside className="drawer product-drawer">
        <div className="drawer-brand">
          <ReinsMark size={32} />
          <span>
            Reins
            <small>your desktop agent</small>
          </span>
        </div>

        <button className="filled-button drawer-new" disabled={running} onClick={newTask}>
          <Icon name="add" size={20} />
          New task
        </button>

        <div className="drawer-section-label">Recent tasks</div>
        <div className="drawer-list">
          {history.length === 0 ? (
            <p className="drawer-empty muted">Nothing yet — tell Reins what to do.</p>
          ) : (
            history.map((entry) => (
              <button
                key={entry.id}
                className={`drawer-item product-history-item ${
                  showMission && mission?.id === entry.id ? 'active' : ''
                }`}
                disabled={running}
                onClick={() => void openMission(entry.id)}
                title={entry.goal}
              >
                <Icon name="task" size={20} className="drawer-item-icon" />
                <span className="history-text">
                  <span className="history-goal">{entry.goal}</span>
                  <span className={`history-status-text ${missionStatusTone(entry.status)}`}>
                    {missionStatusLabel(entry.status)}
                  </span>
                </span>
              </button>
            ))
          )}
        </div>

        <div className="drawer-footer">
          <button
            className="drawer-item"
            disabled={running || switching}
            title={running ? 'Stop the task before switching modes' : 'Switch to the measurement lab'}
            onClick={() => void switchMode('lab')}
          >
            <Icon name="science" size={20} />
            <span>Lab mode</span>
          </button>
          <div className="drawer-version muted">Version {version || '—'}</div>
        </div>
      </aside>

      <div className="scaffold-main">
        <header className="top-app-bar">
          <h1 className="top-app-bar-title">{showMission ? goal || mission?.goal || 'Task' : 'New task'}</h1>
          <div className="top-app-bar-actions">
            <ThemeMenu />
            <button
              className="icon-btn"
              onClick={openUpdates}
              aria-label={
                update?.state === 'available' ? `Updates — version ${update.latest} is available` : 'Updates'
              }
              title="Updates"
            >
              <Icon name="updates" />
              {update?.state === 'available' && <span className="icon-badge" aria-hidden="true" />}
            </button>
            <button
              className="icon-btn"
              onClick={() => setShowSettings(true)}
              aria-label="Settings"
              title="Settings"
            >
              <Icon name="settings" />
            </button>
          </div>
        </header>

        <main className="content">
          <div className="content-inner">
            {!showMission ? (
              <div className="product-home">
                <div className="product-home-hero">
                  <ReinsMark size={64} />
                  <h1>What should Reins do?</h1>
                  <p className="lede">
                    Describe the task in your own words. Reins works your desktop for you and checks the result.
                  </p>
                </div>

                <div className="glass-pill product-composer">
                  <textarea
                    ref={goalRef}
                    rows={1}
                    value={goal}
                    placeholder="Tell Reins what to do…"
                    onChange={(event) => setGoal(event.target.value)}
                    onKeyDown={(event) => {
                      if (event.key === 'Enter' && !event.shiftKey) {
                        event.preventDefault()
                        if (canStart) void start()
                      }
                    }}
                    disabled={running}
                    spellCheck={false}
                    aria-label="What should Reins do?"
                  />
                  <Waveform active={false} />
                  <button
                    className="send-button"
                    aria-label="Start"
                    title="Start"
                    disabled={!canStart}
                    onClick={() => void start()}
                  >
                    <Icon name="send" size={20} />
                  </button>
                </div>

                <div className="mission-controls product-home-controls">
                  <div className="segmented" role="group" aria-label="Task mode">
                    <button
                      className={guide ? '' : 'active'}
                      onClick={() => setGuide(false)}
                      title="Reins clicks and types on the desktop"
                    >
                      Act
                    </button>
                    <button
                      className={guide ? 'active' : ''}
                      onClick={() => setGuide(true)}
                      title="Reins only points and labels on the overlay — it never clicks"
                    >
                      Guide
                    </button>
                  </div>
                  <span className="pill">{guide ? 'guide' : 'act'}</span>
                </div>

                {problem !== null && (
                  <div className="banner warn product-banner">
                    <Icon name="warning" size={20} />
                    <span>{problem}</span>
                    <button className="text-button" onClick={() => setShowSettings(true)}>
                      Open settings
                    </button>
                  </div>
                )}
                {capability !== null &&
                  (capability.kind === 'unavailable' || capability.problems.length > 0) && (
                    <div className="banner warn product-banner">
                      <Icon name="monitor" size={20} />
                      <span>
                        Reins needs access to your desktop:{' '}
                        {capability.problems[0] ?? 'a required permission is missing.'}
                      </span>
                      <button className="text-button" onClick={() => setShowSettings(true)}>
                        Check permissions
                      </button>
                    </div>
                  )}

                <p className="product-privacy muted">
                  Your screen goes only to the brain you chose. Press Enter to start; Esc stops a running task.
                </p>
              </div>
            ) : (
              <ProductMissionView
                goal={goal}
                running={running}
                paused={paused}
                guide={guide}
                stoppedByUser={stoppedByUser}
                screen={screen}
                ledger={ledger}
                steps={steps}
                mission={mission}
                error={error}
                confirming={confirming}
                onConfirm={(ok) => {
                  setConfirming(null)
                  void window.reins.missionConfirm(ok)
                }}
                onPause={togglePause}
                onStop={stop}
              />
            )}
          </div>
        </main>
      </div>

      {showSettings && (
        <ProductSettingsPanel
          choice={choice}
          setChoice={setChoice}
          availableModels={availableModels}
          keyStored={keyStored}
          desktop={desktop}
          capability={capability}
          onRecheck={() => void refreshCapability()}
          onOpenPrivacy={openPrivacy}
          version={version}
          update={update}
          theme={theme.source}
          onThemeChange={(source) => void theme.setSource(source)}
          onOpenUpdates={() => {
            setShowSettings(false)
            openUpdates()
          }}
          onClose={() => setShowSettings(false)}
        />
      )}

      {showUpdates && (
        <ProductUpdates
          version={version}
          update={update}
          releases={releases}
          checking={checkingUpdates}
          onCheck={() => void refreshUpdates()}
          download={download}
          downloading={downloading}
          progress={downloadProgress}
          onDownload={downloadUpdate}
          onOpenRelease={openRelease}
          onClose={() => setShowUpdates(false)}
        />
      )}

      {error !== null && <Snackbar message={error} tone="error" onClose={() => setError(null)} />}
    </div>
  )
}
