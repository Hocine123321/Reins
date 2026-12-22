import React from 'react'

interface Props {
  apiKey: string
  setApiKey: (value: string) => void
  engine: 'mock' | 'openrouter'
  setEngine: (value: 'mock' | 'openrouter') => void
  running: boolean
  progress: { done: number; total: number; label: string }
  onStart: () => void
  taskCount: number
  models: { worker: string; verifier: string; decider: string }
}

/**
 * Run: choose the brain and start the suite.
 *
 * The mock engine is the default so the app is useful with no key. The real
 * engine needs an OpenRouter key, which is held in memory and sent only to
 * openrouter.ai.
 */
export function RunView({
  apiKey,
  setApiKey,
  engine,
  setEngine,
  running,
  progress,
  onStart,
  taskCount,
  models
}: Props): React.ReactElement {
  const canStart = !running && (engine === 'mock' || apiKey.trim() !== '')

  return (
    <>
      <h1>Run</h1>
      <p className="lede">
        Every task runs twice: once through the naive baseline (screenshot, ask, one action) and once through the
        harness (prompt bands, ledger, streaming executor, verifier). The score is the difference between them.
      </p>

      <h2>Brain</h2>
      <div className="card">
        <div className="row" style={{ marginBottom: 12 }}>
          <button className={engine === 'mock' ? 'primary' : 'ghost'} onClick={() => setEngine('mock')}>
            Mock · no key
          </button>
          <button className={engine === 'openrouter' ? 'primary' : 'ghost'} onClick={() => setEngine('openrouter')}>
            OpenRouter
          </button>
        </div>

        {engine === 'openrouter' ? (
          <label className="field">
            OpenRouter API key
            <input
              type="password"
              value={apiKey}
              placeholder="sk-or-v1-…"
              onChange={(e) => setApiKey(e.target.value)}
              spellCheck={false}
            />
          </label>
        ) : (
          <p className="muted" style={{ margin: 0 }}>
            Replays a scripted sequence per task. Deterministic, offline, and honest about what it can prove: the
            plumbing and the scoring, not the thesis.
          </p>
        )}

        <div className="note">
          The key is kept in memory for this session and sent only to <span className="mono">openrouter.ai</span>. It is
          never written to disk and never logged.
        </div>
      </div>

      <h2>Routing</h2>
      <div className="card">
        <table>
          <thead>
            <tr>
              <th>Tier</th>
              <th>Model</th>
              <th>Why this tier exists</th>
            </tr>
          </thead>
          <tbody>
            <tr>
              <td>Worker</td>
              <td className="mono">{models.worker}</td>
              <td className="muted">Emits the DSL lines. Small output, cheap, streamed.</td>
            </tr>
            <tr>
              <td>Verifier</td>
              <td className="mono">{models.verifier}</td>
              <td className="muted">
                A different vendor on purpose: a confident error survives checking by the model that made it.
              </td>
            </tr>
            <tr>
              <td>Decider</td>
              <td className="mono">{models.decider}</td>
              <td className="muted">Bounded questions — “is this done?”, “is this risky?”. Never a generation.</td>
            </tr>
          </tbody>
        </table>
      </div>

      <h2>Start</h2>
      <div className="card">
        <div className="row">
          <button className="primary" disabled={!canStart} onClick={onStart}>
            Run all {taskCount} tasks × 2 modes
          </button>
          {running && (
            <span className="muted">
              {progress.done}/{progress.total} · {progress.label}
            </span>
          )}
        </div>
        {engine === 'openrouter' && apiKey.trim() === '' && (
          <p className="muted" style={{ marginBottom: 0 }}>
            Add a key to start, or switch to the mock brain.
          </p>
        )}
      </div>
    </>
  )
}
