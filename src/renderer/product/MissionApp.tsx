import React, { useCallback, useEffect, useState } from 'react'
import type { Mission, MissionEvent, MissionSummary } from '../../product/mission'
import type { Ledger } from '../../shared/ledger'
import { renderLedger } from '../../shared/ledger'
import { formatUsd } from '../../shared/cost'
import type { StepRecord } from '../../shared/types'

/**
 * The mission window: the first slice of the full app.
 *
 * A goal, Start, the live screen, the ledger, the steps, the verdict — and the
 * missions already on disk. Escape stops the mission: it is checked between
 * steps and the run says so in its evidence.
 */
export function MissionApp(): React.ReactElement {
  const [goal, setGoal] = useState('')
  const [running, setRunning] = useState(false)
  const [paused, setPaused] = useState(false)
  const [confirming, setConfirming] = useState<string | null>(null)
  const [screen, setScreen] = useState('')
  const [ledger, setLedger] = useState<Ledger | null>(null)
  const [steps, setSteps] = useState<StepRecord[]>([])
  const [mission, setMission] = useState<Mission | null>(null)
  const [history, setHistory] = useState<MissionSummary[]>([])
  const [error, setError] = useState<string | null>(null)

  const refreshHistory = useCallback(async () => {
    try {
      setHistory(await window.harnessLab.missionList())
    } catch {
      // History is a convenience; the window still works without it.
    }
  }, [])

  useEffect(() => {
    void refreshHistory()
  }, [refreshHistory])

  useEffect(() => {
    return window.harnessLab.onMissionEvent((event: MissionEvent) => {
      if (event.type === 'step') setSteps((prev) => [...prev, event.step])
      else if (event.type === 'shot') setScreen(event.dataUrl)
      else if (event.type === 'confirm') setConfirming(event.question)
      else if (event.type === 'ledger') setLedger(event.ledger)
      else if (event.type === 'done') {
        setMission(event.mission)
        setRunning(false)
        setPaused(false)
        void refreshHistory()
      } else if (event.type === 'error') {
        setError(event.message)
        setRunning(false)
        setPaused(false)
      }
    })
  }, [refreshHistory])

  useEffect(() => {
    const onKey = (event: KeyboardEvent): void => {
      if (event.key === 'Escape' && running) {
        void window.harnessLab.missionStop()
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
      await window.harnessLab.missionStart(goal)
      setRunning(true)
      setPaused(false)
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
    }
  }, [goal])

  const openMission = useCallback(async (id: string) => {
    const loaded = await window.harnessLab.missionGet(id)
    if (!loaded) return
    setMission(loaded)
    setSteps(loaded.steps)
    setLedger(loaded.ledger)
    setGoal(loaded.goal)
    setScreen(loaded.verifierFrame ?? loaded.steps[loaded.steps.length - 1]?.frame ?? '')
    setError(null)
  }, [])

  return (
    <div className="app">
      <nav className="sidebar">
        <div className="brand">
          Harness
          <small>does it finish the job?</small>
        </div>
        {history.map((entry) => (
          <button key={entry.id} className="nav-item" onClick={() => void openMission(entry.id)}>
            {entry.goal.slice(0, 24) || entry.id}
            <span className="count">{entry.status}</span>
          </button>
        ))}
        <div className="sidebar-foot">
          {running ? (paused ? 'paused' : 'running · Esc stops') : 'idle'}
        </div>
      </nav>

      <main className="main">
        <h1>Mission</h1>
        <p className="lede">
          Type a goal, press Start, and the agent works the real desktop. The verifier decides whether it is done —
          the result is done, failed, or unverified when no verifier ran.
        </p>

        {error && (
          <div className="card">
            <span className="pill bad">error</span> <span className="mono">{error}</span>
          </div>
        )}

        {confirming !== null && (
          <div className="card">
            <div className="row">
              <span className="pill warn">confirm</span>
              <span>{confirming}</span>
            </div>
            <div className="row" style={{ marginTop: 10 }}>
              <button
                className="primary"
                onClick={() => {
                  void window.harnessLab.missionConfirm(true)
                  setConfirming(null)
                }}
              >
                Confirm
              </button>
              <button
                className="ghost"
                onClick={() => {
                  void window.harnessLab.missionConfirm(false)
                  setConfirming(null)
                }}
              >
                Skip it
              </button>
            </div>
          </div>
        )}

        <div className="card">
          <label className="field">
            Goal
            <textarea
              rows={3}
              value={goal}
              placeholder="put the Q1 numbers in column B"
              onChange={(e) => setGoal(e.target.value)}
              disabled={running}
              spellCheck={false}
            />
          </label>
          <div className="row" style={{ marginTop: 10 }}>
            <button className="primary" disabled={running || goal.trim() === ''} onClick={() => void start()}>
              Start
            </button>
            <button className="ghost" disabled={!running} onClick={() => void window.harnessLab.missionStop()}>
              Stop (Esc)
            </button>
            <button
              className="ghost"
              disabled={!running}
              onClick={() => void window.harnessLab.missionPause().then(setPaused)}
            >
              {paused ? 'Resume' : 'Pause'}
            </button>
          </div>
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
            </div>
          </>
        )}

        <h2>Screen</h2>
        <div className="card">
          {screen ? (
            <div className="screen">
              <img src={screen} alt="The screen the mission is working on" />
            </div>
          ) : (
            <p className="muted" style={{ margin: 0 }}>
              The screen appears here while the mission runs.
            </p>
          )}
        </div>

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
      </main>
    </div>
  )
}
