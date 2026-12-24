import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { Mission, MissionEvent, MissionSummary } from '../../product/mission'
import type { BrainChoice } from '../../product/brain'
import { brainProblem, brainProvider } from '../../product/brain'
import type { Ledger } from '../../shared/ledger'
import { renderLedger } from '../../shared/ledger'
import { DEFAULT_LOCAL_URL, DEFAULT_MODELS, NO_MODELS } from '../../shared/routing'
import type { StepRecord } from '../../shared/types'
import { BrainCard, RoutingCard } from './BrainControls'
import { ReinsMark, Waveform } from './ReinsMark'
import { LogView } from './LogView'

/**
 * The mission window: the app.
 *
 * Skydive-style: a black canvas with a floating glass command capsule at the
 * top — type a goal, watch the waveform, stop with the white circular button —
 * and the live screen, ledger, verdict and settings (brain, routing) below.
 * The sidebar keeps the missions on disk and the launcher icon beside the
 * profile row. Escape stops a running mission.
 */
export function MissionApp(): React.ReactElement {
  const [goal, setGoal] = useState('')
  const [choice, setChoice] = useState<BrainChoice>({
    engine: 'openrouter',
    apiKey: '',
    localUrl: DEFAULT_LOCAL_URL,
    fallback: false,
    models: { ...DEFAULT_MODELS },
    localModels: { ...NO_MODELS },
    localVision: true
  })
  const [availableModels, setAvailableModels] = useState<string[]>([])
  const [running, setRunning] = useState(false)
  const [paused, setPaused] = useState(false)
  const [guide, setGuide] = useState(false)
  const [confirming, setConfirming] = useState<{
    question: string
    deadline: number
  } | null>(null)
  const [tick, setTick] = useState(0)
  const [screen, setScreen] = useState('')
  const [ledger, setLedger] = useState<Ledger | null>(null)
  const [steps, setSteps] = useState<StepRecord[]>([])
  const [mission, setMission] = useState<Mission | null>(null)
  const [history, setHistory] = useState<MissionSummary[]>([])
  const [error, setError] = useState<string | null>(null)
  const goalRef = useRef<HTMLTextAreaElement | null>(null)

  const problem = useMemo(() => brainProblem(choice), [choice])

  const refreshHistory = useCallback(async () => {
    try {
      setHistory(await window.reins.missionList())
    } catch {
      // History is a convenience; the window still works without it.
    }
  }, [])

  useEffect(() => {
    void refreshHistory()
  }, [refreshHistory])

  useEffect(() => {
    // The model list comes from the providers the brain can reach: the key's
    // own, and the local endpoint when it is part of the brain. Debounced so
    // typing a key or a URL does not send a request per character.
    let alive = true
    const timer = setTimeout(() => {
      const pending = brainProvider(choice).listModels?.()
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
    // Only the fields that decide what can be listed; the routing ids do not.
  }, [choice.engine, choice.apiKey, choice.fallback, choice.localUrl])

  useEffect(() => {
    return window.reins.onMissionEvent((event: MissionEvent) => {
      if (event.type === 'step') setSteps((prev) => [...prev, event.step])
      else if (event.type === 'shot') setScreen(event.dataUrl)
      else if (event.type === 'confirm') {
        // A short review pause: the card counts down and the action goes ahead
        // when it reaches zero unless the user cancels or accepts first.
        const seconds = event.seconds ?? 5
        setConfirming({ question: event.question, deadline: Date.now() + seconds * 1000 })
        setTick(0)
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

  useEffect(() => {
    if (confirming === null) return
    const timer = setInterval(() => setTick((n) => n + 1), 250)
    return () => clearInterval(timer)
  }, [confirming])

  useEffect(() => {
    if (confirming === null) return
    if (Date.now() >= confirming.deadline) {
      setConfirming(null)
    }
  }, [confirming, tick])

  useEffect(() => {
    const onKey = (event: KeyboardEvent): void => {
      if (event.key === 'Escape' && running) {
        void window.reins.missionStop()
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [running])

  const start = useCallback(async () => {
    setError(null)
    setSteps([])
    setLedger(null)
    setMission(null)
    setScreen('')
    try {
      await window.reins.missionStart(goal, choice, guide)
      setRunning(true)
      setPaused(false)
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
    }
  }, [goal, choice, guide])

  const setEngine = useCallback((value: 'mock' | 'openrouter' | 'local') => {
    if (value === 'mock') return
    setChoice((c) => ({ ...c, engine: value }))
  }, [])

  const openMission = useCallback(async (id: string) => {
    const loaded = await window.reins.missionGet(id)
    if (!loaded) return
    setMission(loaded)
    setSteps(loaded.steps)
    setLedger(loaded.ledger)
    setGoal(loaded.goal)
    setScreen(loaded.verifierFrame ?? loaded.steps[loaded.steps.length - 1]?.frame ?? '')
    setError(null)
  }, [])

  const canStart = !running && goal.trim() !== '' && problem === null

  return (
    <div className="app">
      <nav className="sidebar">
        <div className="brand">
          <ReinsMark size={30} />
          <span>
            Reins
            <small>does it finish the job?</small>
          </span>
        </div>
        {history.map((entry) => (
          <button key={entry.id} className="nav-item" onClick={() => void openMission(entry.id)}>
            {entry.goal.slice(0, 24) || entry.id}
            <span className="count">{entry.status}</span>
          </button>
        ))}
        <div className="launcher-row">
          <div className="launcher-profile">
            <span className="avatar">R</span>
            <span className="launcher-name">{running ? (paused ? 'Paused' : 'Running') : 'Reins'}</span>
          </div>
          <button
            className="launcher-btn"
            onClick={() => goalRef.current?.focus()}
            aria-label="Open Reins"
          >
            <ReinsMark size={26} muted />
            <span className="tooltip">Open Reins</span>
          </button>
        </div>
        <div className="sidebar-status">
          {running ? (paused ? 'paused' : 'running · Esc stops') : 'idle'}
          <br />
          {choice.engine === 'local'
            ? 'local endpoint'
            : choice.fallback
              ? 'OpenRouter → local fallback'
              : 'OpenRouter'}
        </div>
      </nav>

      <main className="main mission-main">
        <div className="mission-top">
          <div className="glass-pill">
            <textarea
              ref={goalRef}
              className="pill-input"
              rows={1}
              value={goal}
              placeholder="Control computer — tell Reins what to do"
              onChange={(e) => setGoal(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.shiftKey) {
                  e.preventDefault()
                  if (canStart) void start()
                }
              }}
              disabled={running}
              spellCheck={false}
              aria-label="Goal"
            />
            <Waveform active={running && !paused} />
            {running ? (
              <button
                className="stop-button"
                aria-label="Stop"
                title="Stop (Esc)"
                onClick={() => void window.reins.missionStop()}
              >
                <span className="stop-square" />
              </button>
            ) : (
              <button
                className="send-button"
                aria-label="Start"
                title="Start"
                disabled={!canStart}
                onClick={() => void start()}
              >
                <svg width="18" height="18" viewBox="0 0 24 24" aria-hidden="true">
                  <path
                    d="M8.2 5.2 L19 12 L8.2 18.8 Z"
                    fill="#1c1c1e"
                    stroke="#1c1c1e"
                    strokeWidth={2.6}
                    strokeLinejoin="round"
                  />
                </svg>
              </button>
            )}
          </div>
          <div className="mission-controls">
            <div className="segmented" role="group" aria-label="Mission mode">
              <button
                className={guide ? '' : 'active'}
                disabled={running}
                onClick={() => setGuide(false)}
                title="The mission clicks and types on the desktop"
              >
                Act
              </button>
              <button
                className={guide ? 'active' : ''}
                disabled={running}
                onClick={() => setGuide(true)}
                title="The mission only points and labels on the overlay — it never clicks"
              >
                Guide
              </button>
            </div>
            {running && (
              <button
                className="ghost"
                onClick={() => void window.reins.missionPause().then(setPaused)}
              >
                {paused ? 'Resume' : 'Pause'}
              </button>
            )}
            <span className="pill">{running ? (paused ? 'paused' : 'working') : guide ? 'guide' : 'act'}</span>
          </div>
          {(problem !== null || running) && (
            <p className="mission-status">
              {problem !== null
                ? problem
                : guide
                  ? 'Guide mode — Reins draws on the overlay and never clicks. Esc stops.'
                  : 'Reins is working the desktop. Esc stops; your own mouse or keyboard pauses it.'}
            </p>
          )}
        </div>

        {error && (
          <div className="card">
            <span className="pill bad">error</span> <span className="mono">{error}</span>
          </div>
        )}

        {confirming !== null && (
          <div className="review-card">
            <div className="row">
              <span className="pill warn">review</span>
              <span>{confirming.question}</span>
              <span className="review-count">
                {Math.max(0, Math.ceil((confirming.deadline - Date.now()) / 1000))}s
              </span>
            </div>
            <div className="row" style={{ marginTop: 12 }}>
              <button
                className="primary"
                onClick={() => {
                  void window.reins.missionConfirm(true)
                  setConfirming(null)
                }}
              >
                Now
              </button>
              <button
                className="ghost"
                onClick={() => {
                  void window.reins.missionConfirm(false)
                  setConfirming(null)
                }}
              >
                Cancel
              </button>
            </div>
            <p className="muted" style={{ marginBottom: 0, marginTop: 10, fontSize: 12 }}>
              It goes ahead when the countdown ends unless you cancel.
            </p>
          </div>
        )}

        <h2>Screen</h2>
        <div className="card">
          {screen ? (
            <div className="screen">
              <img src={screen} alt="The screen the mission is working on" />
            </div>
          ) : (
            <div className="screen-empty">
              <ReinsMark size={56} />
              <span>The screen appears here while Reins works.</span>
            </div>
          )}
        </div>

        {mission && (
          <>
            <h2>Verdict</h2>
            <div className="card">
              <div className="row" style={{ marginBottom: 10 }}>
                <span
                  className={`pill ${mission.status === 'done' ? 'ok' : mission.status === 'failed' ? 'bad' : 'warn'}`}
                >
                  {mission.status}
                </span>
                <span className="muted">
                  {mission.steps.length} step{mission.steps.length === 1 ? '' : 's'}
                </span>
              </div>
              {mission.verdict ? (
                <ul className="tight">
                  {mission.verdict.checks.map((check, i) => (
                    <li key={i} className="mono">
                      {check.passed ? 'pass' : 'FAIL'} {check.criterion}: {check.evidence}
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="muted" style={{ margin: 0 }}>
                  No verifier ran — the mission is unverified, not passed.
                </p>
              )}
              {mission.models && (
                <p className="muted" style={{ marginBottom: 0 }}>
                  Routing: worker <span className="mono">{mission.models.worker}</span> · verifier{' '}
                  <span className="mono">{mission.models.verifier}</span> · decider{' '}
                  <span className="mono">{mission.models.decider}</span>
                </p>
              )}
              {mission.answeredBy && mission.answeredBy.length > 1 && (
                <div className="note">
                  A call failed over mid-mission: {mission.answeredBy.join(' → ')}. The ledger was kept.
                </div>
              )}
              {mission.cost !== undefined && (
                <p className="muted" style={{ marginBottom: 0 }}>
                  Cost: <span className="mono">${mission.cost.toFixed(4)}</span>
                </p>
              )}
              {mission.screenSummary && (
                <>
                  <p className="muted" style={{ marginBottom: 4 }}>
                    What was on screen (saved instead of frames):
                  </p>
                  <pre className="log">{mission.screenSummary}</pre>
                </>
              )}
            </div>
          </>
        )}

        <h2>Ledger</h2>
        <div className="card">
          {ledger ? (
            <pre className="log">{renderLedger(ledger)}</pre>
          ) : (
            <p className="muted" style={{ margin: 0 }}>
              No ledger yet.
            </p>
          )}
        </div>

        <h2>Steps</h2>
        <div className="card">
          {steps.length === 0 ? (
            <p className="muted" style={{ margin: 0 }}>
              No steps yet.
            </p>
          ) : (
            <table>
              <thead>
                <tr>
                  <th>#</th>
                  <th>Commands</th>
                  <th>Retried</th>
                </tr>
              </thead>
              <tbody>
                {steps.map((step) => (
                  <tr key={step.index}>
                    <td className="num">{step.index}</td>
                    <td className="mono">{step.commands.join(' · ') || '(no command)'}</td>
                    <td>{step.retried ? <span className="pill warn">retried</span> : '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>

        <h2>Logs</h2>
        <div className="card">
          <LogView height={220} />
        </div>

        <BrainCard
          engine={choice.engine}
          setEngine={setEngine}
          choice={choice}
          setChoice={setChoice}
          allowMock={false}
        />

        <RoutingCard engine={choice.engine} choice={choice} setChoice={setChoice} availableModels={availableModels} />
      </main>
    </div>
  )
}
