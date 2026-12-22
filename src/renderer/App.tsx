import React, { useCallback, useMemo, useRef, useState } from 'react'
import { TASKS, type Task } from '../../tasks/tasks'
import { MockProvider } from '../../providers/mock'
import { OpenRouterProvider } from '../../providers/openrouter'
import { FixtureExecutor } from '../../main/executors/fixture'
import { runSuite, type SuiteResult } from '../../eval/runner'
import { renderReportMarkdown } from '../../eval/report'
import { renderToDataUrl } from '../fixture/renderBrowser'
import type { RunMode, RunResult, StepRecord } from '../../shared/types'
import type { Ledger } from '../../shared/ledger'
import { Lab } from './views/Lab'
import { RunView } from './views/Run'
import { Results } from './views/Results'
import { LedgerView } from './views/Ledger'
import { Telemetry } from './views/Telemetry'

export type Tab = 'lab' | 'run' | 'results' | 'ledger' | 'telemetry'

export const MODELS = {
  worker: 'anthropic/claude-sonnet-5.5',
  verifier: 'google/gemini-4-carbon',
  decider: 'deepseek/deepseek-flash'
}

export function App(): React.ReactElement {
  const [tab, setTab] = useState<Tab>('lab')
  const [apiKey, setApiKey] = useState('')
  const [engine, setEngine] = useState<'mock' | 'openrouter'>('mock')
  const [running, setRunning] = useState(false)
  const [progress, setProgress] = useState({ done: 0, total: 0, label: '' })
  const [result, setResult] = useState<SuiteResult | null>(null)
  const [liveSteps, setLiveSteps] = useState<StepRecord[]>([])
  const [liveLedger, setLiveLedger] = useState<Ledger | null>(null)
  const [lastRun, setLastRun] = useState<RunResult | null>(null)
  const [screen, setScreen] = useState<string>('')
  const [error, setError] = useState<string | null>(null)
  const canvasRef = useRef<HTMLCanvasElement | null>(null)

  const executor = useMemo(
    () => new FixtureExecutor((d) => renderToDataUrl(d, canvasRef.current ?? undefined)),
    []
  )

  const provider = useMemo(() => {
    if (engine === 'mock') {
      // Reads the script of whichever task the executor is currently on.
      // One line per turn, so the two loops consume the script identically —
      // a batching mock would make them diverge for reasons that are not the
      // harness's doing.
      return new MockProvider(() => executor.currentTask?.script ?? [], 1)
    }
    return new OpenRouterProvider(() => apiKey)
  }, [engine, apiKey, executor])

  const tasks = TASKS

  const preview = useCallback(
    (taskId: string) => {
      const task = tasks.find((t) => t.id === taskId)
      if (!task) return
      executor.desktop.reset()
      task.setup?.(executor.desktop)
      if (task.motion) executor.desktop.motion = task.motion.map((m) => ({ ...m }))
      setScreen(renderToDataUrl(executor.desktop, canvasRef.current ?? undefined))
    },
    [executor, tasks]
  )

  const run = useCallback(
    async (subset: Task[]) => {
      setError(null)
      setRunning(true)
      setResult(null)
      setLiveSteps([])
      setLiveLedger(null)
      setLastRun(null)

      const modes: RunMode[] = ['naive', 'harness']
      setProgress({ done: 0, total: subset.length * modes.length, label: 'starting' })

      try {
        let index = 0
        const suite = await runSuite({
          tasks: subset,
          executor,
          provider,
          models: MODELS,
          modes,
          maxSteps: 30,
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
        setScreen(renderToDataUrl(executor.desktop, canvasRef.current ?? undefined))
        setTab('results')
      } catch (err) {
        setError(err instanceof Error ? err.message : String(err))
      } finally {
        setRunning(false)
      }
    },
    [executor, provider]
  )

  const startAll = useCallback(() => void run(tasks), [run, tasks])
  const runOne = useCallback((id: string) => {
    const task = tasks.find((t) => t.id === id)
    if (task) void run([task])
  }, [run, tasks])

  const report = result ? renderReportMarkdown(result) : ''

  return (
    <div className="app">
      <nav className="sidebar">
        <div className="brand">
          Harness Lab
          <small>does the harness finish the job?</small>
        </div>
        {(
          [
            ['lab', 'Lab', tasks.length],
            ['run', 'Run', null],
            ['results', 'Results', result ? result.runs.filter((r) => r.passed).length : null],
            ['ledger', 'Ledger', liveLedger ? liveLedger.items.length : null],
            ['telemetry', 'Telemetry', null]
          ] as [Tab, string, number | null][]
        ).map(([key, label, count]) => (
          <button key={key} className={`nav-item ${tab === key ? 'active' : ''}`} onClick={() => setTab(key)}>
            {label}
            {count !== null && <span className="count">{count}</span>}
          </button>
        ))}
        <div className="sidebar-foot">
          {running ? `running · ${progress.done}/${progress.total}` : 'idle'}
          <br />
          {engine === 'mock' ? 'mock brain (no key)' : 'OpenRouter'}
        </div>
      </nav>

      <main className="main">
        {error && (
          <div className="card">
            <span className="pill bad">error</span> <span className="mono">{error}</span>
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
            apiKey={apiKey}
            setApiKey={setApiKey}
            engine={engine}
            setEngine={setEngine}
            running={running}
            progress={progress}
            onStart={startAll}
            taskCount={tasks.length}
            models={MODELS}
          />
        )}

        {tab === 'results' && <Results result={result} report={report} lastRun={lastRun} />}
        {tab === 'ledger' && <LedgerView ledger={liveLedger} lastRun={lastRun} />}
        {tab === 'telemetry' && <Telemetry result={result} steps={liveSteps} />}
      </main>
    </div>
  )
}
