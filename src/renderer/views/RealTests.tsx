import React, { useCallback, useEffect, useMemo, useState } from 'react'
import type { BrainChoice } from '../../product/brain'
import type { RealTestEvent, RealTestInfo, RealTestResult, RealTestRun } from '../../product/real-tests'
import type { ExecutorCapability } from '../../shared/types'
import { BrainCard, RoutingCard } from '../product/BrainControls'

interface Props {
  engine: 'mock' | 'openrouter' | 'local'
  setEngine: (value: 'mock' | 'openrouter' | 'local') => void
  choice: BrainChoice
  setChoice: (value: BrainChoice) => void
  availableModels: string[]
  brainProblem: string | null
  /** Told when a real-world test run starts or stops, so the mode switch can be locked. */
  onRunningChange?: (running: boolean) => void
}

interface Progress {
  testId: string
  stepIndex: number
  commands: string[]
}

/**
 * Real-world tests: real tasks on the real desktop, done by the real AI brain
 * you chose and judged by the real AI verifier from the final screen.
 *
 * There is no test page and no hardcoded check. Each test is an ordinary
 * mission; the pass/fail is the verifier's verdict with its evidence. You can
 * add your own real-world test goals, kept in ~/.reins/real-tests.json.
 */
export function RealTests({
  engine,
  setEngine,
  choice,
  setChoice,
  availableModels,
  brainProblem,
  onRunningChange
}: Props): React.ReactElement {
  const [infos, setInfos] = useState<RealTestInfo[]>([])
  const [capability, setCapability] = useState<ExecutorCapability | null>(null)
  const [capError, setCapError] = useState<string | null>(null)
  const [running, setRunning] = useState(false)
  const [current, setCurrent] = useState<string | null>(null)
  const [progress, setProgress] = useState<Progress | null>(null)
  const [results, setResults] = useState<Record<string, RealTestResult>>({})
  const [run, setRun] = useState<RealTestRun | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [newTitle, setNewTitle] = useState('')
  const [newGoal, setNewGoal] = useState('')
  const [newSteps, setNewSteps] = useState('20')
  const [adding, setAdding] = useState(false)

  useEffect(() => {
    onRunningChange?.(running)
  }, [running, onRunningChange])

  const refreshCapability = useCallback(async (): Promise<void> => {
    setCapError(null)
    try {
      setCapability(await window.reins.realTestsCapability())
    } catch (err) {
      setCapError(err instanceof Error ? err.message : String(err))
    }
  }, [])

  useEffect(() => {
    let alive = true
    void window.reins
      .realTestsList()
      .then((list) => {
        if (alive) setInfos(list)
      })
      .catch((err: unknown) => {
        if (alive) setError(err instanceof Error ? err.message : String(err))
      })
    void refreshCapability()
    return () => {
      alive = false
    }
  }, [refreshCapability])

  useEffect(() => {
    const off = window.reins.onRealTestEvent((event: RealTestEvent) => {
      if (event.type === 'started') {
        setRunning(true)
        setError(null)
        setCurrent(null)
        setProgress(null)
        setResults({})
        setRun(null)
      } else if (event.type === 'test-start') {
        setCurrent(event.testId)
        setProgress(null)
      } else if (event.type === 'test-progress') {
        setProgress({ testId: event.testId, stepIndex: event.stepIndex, commands: event.commands })
      } else if (event.type === 'test-done') {
        setResults((prev) => ({ ...prev, [event.result.id]: event.result }))
        setCurrent(null)
        setProgress(null)
      } else if (event.type === 'finished') {
        setRun(event.run)
        setRunning(false)
        setCurrent(null)
        setProgress(null)
      } else if (event.type === 'error') {
        setError(event.message)
        setRunning(false)
        setCurrent(null)
        setProgress(null)
      }
    })
    return off
  }, [])

  // The mock brain replays the fixture's scripts; real-world tests need a real AI.
  const brain = useMemo<BrainChoice | null>(() => {
    if (engine === 'mock') return null
    return { ...choice, engine: engine === 'local' ? 'local' : 'openrouter' }
  }, [engine, choice])

  const problem =
    brain === null
      ? 'Real-world tests need a real AI brain — pick OpenRouter or a local endpoint below.'
      : brainProblem
  const capabilityReady = capability !== null && capability.problems.length === 0
  const canRun = !running && brain !== null && brainProblem === null && capabilityReady

  const start = useCallback(
    async (ids?: string[]): Promise<void> => {
      if (!brain || !canRun) return
      setError(null)
      setRun(null)
      setResults({})
      setProgress(null)
      setRunning(true)
      try {
        await window.reins.realTestsStart(brain, ids)
      } catch (err) {
        setError(err instanceof Error ? err.message : String(err))
        setRunning(false)
      }
    },
    [brain, canRun]
  )

  const stop = useCallback((): void => {
    void window.reins.realTestsStop()
  }, [])

  const addTest = useCallback(async (): Promise<void> => {
    const goal = newGoal.trim()
    if (goal === '') {
      setError('A custom test needs a goal.')
      return
    }
    const steps = Number(newSteps)
    setAdding(true)
    setError(null)
    try {
      const list = await window.reins.realTestsAdd({
        title: newTitle.trim(),
        goal,
        maxSteps: Number.isFinite(steps) && steps >= 3 ? steps : 20
      })
      setInfos(list)
      setNewTitle('')
      setNewGoal('')
      setNewSteps('20')
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
    } finally {
      setAdding(false)
    }
  }, [newGoal, newSteps, newTitle])

  const removeTest = useCallback(async (id: string): Promise<void> => {
    try {
      const list = await window.reins.realTestsRemove(id)
      setInfos(list)
      setResults((prev) => {
        const next = { ...prev }
        delete next[id]
        return next
      })
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
    }
  }, [])

  const progressText = running
    ? current !== null
      ? `Running ${current}${progress !== null ? ` · step ${progress.stepIndex + 1}: ${progress.commands.join(' · ') || '(no command)'}` : ''}`
      : 'Starting…'
    : run !== null
      ? `Finished — ${run.passed}/${run.total} passed in ${(run.durationMs / 1000).toFixed(1)} s`
      : 'Not run yet.'

  return (
    <>
      <h1>Real-world tests</h1>
      <p className="lede">
        Real tasks on your real desktop, done by the AI brain you choose and judged by the AI verifier from the final
        screen. Nothing is scripted or checked by a test page: each test is an ordinary mission, and the verifier&rsquo;s
        verdict with its per-criterion evidence decides pass or fail. Add your own goals below; they are kept on disk.
      </p>

      {error !== null && (
        <div className="card">
          <span className="pill bad">error</span> <span className="mono">{error}</span>
        </div>
      )}

      <h2>This machine&rsquo;s desktop</h2>
      <div className="card">
        {capability === null ? (
          <p className="muted" style={{ margin: 0 }}>
            {capError ?? 'Checking this machine’s desktop…'}
          </p>
        ) : (
          <>
            <div className="row" style={{ marginBottom: 8 }}>
              <span className={`pill ${capability.kind === 'unavailable' ? 'bad' : 'ok'}`}>
                {capability.kind === 'unavailable' ? 'not ready' : capability.kind}
              </span>
              <span className="muted">
                {capability.capture} · {capability.input}
              </span>
              <button className="ghost" style={{ marginLeft: 'auto' }} onClick={() => void refreshCapability()}>
                Recheck
              </button>
            </div>
            <ul className="tight">
              {capability.checks.map((check) => (
                <li key={check.label}>
                  <span className={`pill ${check.ok ? 'ok' : 'missing'}`}>{check.ok ? 'ok' : 'missing'}</span>{' '}
                  <strong>{check.label}</strong> <span className="muted">{check.detail}</span>
                </li>
              ))}
            </ul>
            {capability.problems.length > 0 && (
              <div className="note" style={{ marginBottom: 0 }}>
                Not ready: {capability.problems.join(' ')}
              </div>
            )}
          </>
        )}
      </div>

      <h2>Tests</h2>
      <div className="card">
        <div className="row" style={{ marginBottom: 8 }}>
          <button className="primary" disabled={!canRun} onClick={() => void start()}>
            Run all tests
          </button>
          <button className="ghost" disabled={!running} onClick={stop}>
            Stop
          </button>
          <span className="muted" style={{ marginLeft: 'auto', fontSize: 12 }}>
            {testsSummary(infos.length)}
          </span>
        </div>
        <p className="rt-progress">{progressText}</p>
        {problem !== null && (
          <p className="muted" style={{ marginBottom: 0 }}>
            {problem}
          </p>
        )}
        <div className="note" style={{ marginBottom: 0 }}>
          Each test drives your real desktop with the chosen model and spends real tokens; the verifier is a second real
          AI call on the final screenshot. The safety review pause is auto-accepted during tests so the run does not
          wait for a click.
        </div>
      </div>

      <h2>Add your own test</h2>
      <div className="card">
        <div className="row" style={{ alignItems: 'flex-start' }}>
          <label className="field" style={{ flex: '1 1 180px' }}>
            Title (optional)
            <input
              type="text"
              value={newTitle}
              placeholder="e.g. Open the calculator"
              onChange={(e) => setNewTitle(e.target.value)}
              disabled={running || adding}
              spellCheck={false}
            />
          </label>
          <label className="field" style={{ width: 120 }}>
            Max steps
            <input
              type="text"
              inputMode="numeric"
              value={newSteps}
              onChange={(e) => setNewSteps(e.target.value)}
              disabled={running || adding}
              spellCheck={false}
            />
          </label>
        </div>
        <label className="field" style={{ marginTop: 10 }}>
          Goal — what the AI should do on your desktop
          <textarea
            rows={3}
            value={newGoal}
            placeholder="Open the system calculator and compute 21 × 2"
            onChange={(e) => setNewGoal(e.target.value)}
            disabled={running || adding}
            spellCheck={false}
          />
        </label>
        <div className="row" style={{ marginTop: 10 }}>
          <button className="ghost" disabled={running || adding || newGoal.trim() === ''} onClick={() => void addTest()}>
            {adding ? 'Adding…' : 'Add test'}
          </button>
          <span className="muted" style={{ fontSize: 12 }}>
            Saved in <span className="mono">~/.reins/real-tests.json</span> (or <span className="mono">REINS_REAL_TESTS_FILE</span>).
          </span>
        </div>
      </div>

      {infos.map((info) => {
        const result = results[info.id]
        const isCurrent = current === info.id
        const badge = isCurrent
          ? 'running'
          : result === undefined
            ? 'not run'
            : result.pass
              ? 'pass'
              : result.status === 'unverified'
                ? 'unverified'
                : 'fail'
        return (
          <div key={info.id} className="card" style={{ padding: '16px 18px' }}>
            <div className="row" style={{ marginBottom: 6 }}>
              <strong>{info.title}</strong>
              <span
                className={`pill ${
                  badge === 'pass'
                    ? 'ok'
                    : badge === 'fail'
                      ? 'bad'
                      : badge === 'running' || badge === 'unverified'
                        ? 'warn'
                        : ''
                }`}
              >
                {badge}
              </span>
              <span className="pill">{info.builtin ? 'built-in' : 'custom'}</span>
              <span className="muted" style={{ marginLeft: 'auto', fontSize: 11 }}>
                max {info.maxSteps} steps
              </span>
              <button className="ghost" disabled={!canRun} onClick={() => void start([info.id])}>
                Run
              </button>
              {!info.builtin && (
                <button
                  className="ghost"
                  disabled={running}
                  title="Remove this custom test"
                  onClick={() => void removeTest(info.id)}
                >
                  Remove
                </button>
              )}
            </div>
            <p className="muted" style={{ margin: '0 0 6px' }}>
              {info.description}
            </p>
            <div className="mono muted" style={{ fontSize: 11.5, overflowWrap: 'anywhere' }}>
              goal: {info.goal}
            </div>
            {isCurrent && (
              <p className="rt-progress">
                {progress !== null
                  ? `step ${progress.stepIndex + 1}: ${progress.commands.join(' · ') || '(no command)'}`
                  : 'waiting for the first step…'}
              </p>
            )}
            {result !== undefined && (
              <div style={{ marginTop: 10 }}>
                <div className="row" style={{ marginBottom: 4 }}>
                  <span className={`pill ${result.pass ? 'ok' : result.status === 'unverified' ? 'warn' : 'bad'}`}>
                    {result.pass ? 'verifier: pass' : `verifier: ${result.status}`}
                  </span>
                  <span className="mono muted" style={{ fontSize: 11.5 }}>
                    {result.steps} step{result.steps === 1 ? '' : 's'} · {(result.durationMs / 1000).toFixed(1)} s · $
                    {result.cost.toFixed(4)}
                    {result.gateSkips > 0 ? ` · ${result.gateSkips} gate skip(s)` : ''}
                  </span>
                </div>
                <div
                  className="mono"
                  style={{
                    fontSize: 12,
                    overflowWrap: 'anywhere',
                    color: result.pass ? 'var(--ok)' : result.status === 'unverified' ? 'var(--warn)' : 'var(--danger)'
                  }}
                >
                  {result.evidence}
                </div>
                {result.error !== undefined && (
                  <div className="mono muted" style={{ fontSize: 11.5, overflowWrap: 'anywhere' }}>
                    error: {result.error}
                  </div>
                )}
                {result.verdict !== undefined && result.verdict.checks.length > 0 && (
                  <ul className="tight" style={{ marginTop: 6 }}>
                    {result.verdict.checks.map((check, index) => (
                      <li key={index} className="mono muted" style={{ fontSize: 11.5 }}>
                        {check.passed ? 'pass' : 'FAIL'} {check.criterion}: {check.evidence}
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            )}
          </div>
        )
      })}

      <BrainCard engine={engine} setEngine={setEngine} choice={choice} setChoice={setChoice} allowMock={false} />
      <RoutingCard engine={engine} choice={choice} setChoice={setChoice} availableModels={availableModels} />
    </>
  )
}

function testsSummary(count: number): string {
  return count === 0 ? 'no tests yet' : `${count} test${count === 1 ? '' : 's'} · real desktop · real AI`
}
