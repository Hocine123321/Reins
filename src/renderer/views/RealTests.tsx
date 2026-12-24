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
}

interface Progress {
  testId: string
  stepIndex: number
  commands: string[]
}

/**
 * Real-world tests: the end-to-end check of Reins on this machine.
 *
 * Every test opens the Reins test pad window on the real desktop, lets the
 * chosen brain try the goal with the real executor, and then reads the pad's
 * own state from the page to decide pass or fail — the model's claim is never
 * the verdict. The configured key or local endpoint is the brain.
 */
export function RealTests({
  engine,
  setEngine,
  choice,
  setChoice,
  availableModels,
  brainProblem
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

  // The mock brain replays the fixture's scripts and cannot drive the test pad.
  const brain = useMemo<BrainChoice | null>(() => {
    if (engine === 'mock') return null
    return { ...choice, engine: engine === 'local' ? 'local' : 'openrouter' }
  }, [engine, choice])

  const problem =
    brain === null
      ? 'Real-world tests need a real brain — pick OpenRouter or a local endpoint below.'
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
        The one real end-to-end test of Reins on this machine. Each test opens the Reins test pad on your real desktop,
        lets the agent try the goal with the chosen brain, then reads the pad&rsquo;s own state to decide pass or fail —
        never the agent&rsquo;s claim. Every step is written to the logs.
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
                  <span className={`pill ${check.ok ? 'ok' : 'bad'}`}>{check.ok ? 'ok' : 'missing'}</span>{' '}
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
          Tests run against the test pad window on your real desktop with the brain configured below. They click and
          type only in that window; the pass/fail comes from its state, and the safety review is auto-accepted so the
          run does not wait for you.
        </div>
      </div>

      {infos.map((info) => {
        const result = results[info.id]
        const isCurrent = current === info.id
        const status = isCurrent ? 'running' : result ? (result.pass ? 'pass' : 'fail') : 'not run'
        return (
          <div key={info.id} className="card" style={{ padding: '16px 18px' }}>
            <div className="row" style={{ marginBottom: 6 }}>
              <strong>{info.title}</strong>
              <span className={`pill ${status === 'pass' ? 'ok' : status === 'fail' ? 'bad' : status === 'running' ? 'warn' : ''}`}>
                {status}
              </span>
              <span className="pill">{info.guide ? 'guide' : 'act'}</span>
              <button
                className="ghost"
                style={{ marginLeft: 'auto' }}
                disabled={!canRun}
                onClick={() => void start([info.id])}
              >
                Run
              </button>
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
                  <span className={`pill ${result.pass ? 'ok' : 'bad'}`}>{result.pass ? 'pass' : 'fail'}</span>
                  <span className="mono muted" style={{ fontSize: 11.5 }}>
                    {result.steps} step{result.steps === 1 ? '' : 's'} · {(result.durationMs / 1000).toFixed(1)} s · $
                    {result.cost.toFixed(4)}
                    {result.verifierPass !== undefined
                      ? ` · verifier: ${result.verifierPass ? 'pass' : 'fail'}`
                      : ' · verifier: —'}
                    {result.annotations > 0 ? ` · ${result.annotations} annotation(s)` : ''}
                  </span>
                </div>
                <div className="mono" style={{ fontSize: 12, overflowWrap: 'anywhere', color: result.pass ? 'var(--ok)' : 'var(--danger)' }}>
                  {result.evidence}
                </div>
                {result.error !== undefined && (
                  <div className="mono muted" style={{ fontSize: 11.5, overflowWrap: 'anywhere' }}>
                    error: {result.error}
                  </div>
                )}
                {result.verdict !== undefined && result.verdict.checks.length > 0 && !result.pass && (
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

      <BrainCard engine={engine} setEngine={setEngine} choice={choice} setChoice={setChoice} />
      <RoutingCard engine={engine} choice={choice} setChoice={setChoice} availableModels={availableModels} />
    </>
  )
}

function testsSummary(count: number): string {
  return count === 0 ? 'loading…' : `${count} tests · real desktop · real model`
}
