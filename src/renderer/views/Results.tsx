import React from 'react'
import type { SuiteResult } from '../../eval/runner'
import type { RunResult, UndoEntry } from '../../shared/types'

interface Props {
  result: SuiteResult | null
  report: string
  lastRun: RunResult | null
  /** The undo journal of the last run, oldest first. */
  undo: UndoEntry[]
  onUndo: () => void
}

function download(name: string, text: string): void {
  const blob = new Blob([text], { type: 'text/markdown' })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = name
  a.click()
  URL.revokeObjectURL(url)
}

/**
 * Results: the only number that matters, and the numbers that decide whether to
 * trust it.
 */
export function Results({ result, report, lastRun, undo, onUndo }: Props): React.ReactElement {
  if (!result) {
    return (
      <>
        <h1>Results</h1>
        <p className="lede">No run yet. Start one from the Run tab.</p>
      </>
    )
  }

  const naive = result.summary.naive
  const harness = result.summary.harness
  const lift = result.lift

  return (
    <>
      <h1>Results</h1>
      <p className="lede">
        {result.executor} · {result.provider} · {(result.durationMs / 1000).toFixed(1)}s · digest{' '}
        <span className="mono">{result.digest}</span>
      </p>

      {result.executor === 'x11' && (
        <div className="note">
          This run drove a real X11 desktop. The task predicates read the fixture&apos;s state, so the pass/fail column
          reads “not scored” — what this run measured is the step telemetry, not the completion rate.
        </div>
      )}

      <h2>Score</h2>
      <div className="card">
        <div className="grid-2">
          <div>
            <div className="muted">Lift</div>
            <div className="big-number">{lift === null ? '—' : `${lift.toFixed(2)}×`}</div>
            <div className="muted">
              {lift === null
                ? 'the baseline passed nothing, so there is nothing to divide by'
                : lift >= 1.15
                  ? 'meets the 1.15× bar'
                  : 'below the 1.15× bar — the harness is not carrying its weight here'}
            </div>
          </div>
          <div>
            <div className="muted">Binary completion</div>
            <div className="big-number">
              {harness ? `${(harness.rate * 100).toFixed(0)}%` : '—'}
              <span style={{ fontSize: 15, color: 'var(--muted)' }}>
                {' '}
                vs {naive ? `${(naive.rate * 100).toFixed(0)}%` : '—'}
              </span>
            </div>
            <div className="muted">
              harness {harness?.passed ?? 0}/{harness?.total ?? 0} · baseline {naive?.passed ?? 0}/{naive?.total ?? 0}
            </div>
          </div>
        </div>
      </div>

      <h2>Detail</h2>
      <div className="card">
        <table>
          <thead>
            <tr>
              <th>Mode</th>
              <th>Passed</th>
              <th>Median latency</th>
              <th>p95</th>
              <th>Steps</th>
              <th>Tokens</th>
              <th>Misclicks</th>
              <th>Prefix stable</th>
            </tr>
          </thead>
          <tbody>
            {[naive, harness].filter(Boolean).map((s) => (
              <tr key={s!.mode}>
                <td>{s!.mode}</td>
                <td className="num">
                  {s!.passed}/{s!.total}
                </td>
                <td className="num">{s!.medianLatencyMs} ms</td>
                <td className="num">{s!.p95LatencyMs} ms</td>
                <td className="num">{s!.totalSteps}</td>
                <td className="num">{s!.totalTokens}</td>
                <td className="num">{s!.misclicks}</td>
                <td>
                  <span className={`pill ${s!.prefixStability >= 0.9 ? 'ok' : 'warn'}`}>
                    {(s!.prefixStability * 100).toFixed(0)}%
                  </span>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        {harness && harness.prefixStability < 0.9 && (
          <div className="note">
            Prefix stability is {(harness.prefixStability * 100).toFixed(0)}%. Below 90% means bands 1–3 are drifting,
            so the provider re-reads the whole prompt every step — roughly a second each time, silently.
          </div>
        )}
      </div>

      <h2>Per task</h2>
      <div className="card">
        <table>
          <thead>
            <tr>
              <th>Task</th>
              <th>Mode</th>
              <th>Result</th>
              <th>Steps</th>
              <th>Evidence</th>
            </tr>
          </thead>
          <tbody>
            {result.runs.map((r) => (
              <tr key={`${r.taskId}-${r.mode}`}>
                <td className="num">{r.taskId}</td>
                <td>{r.mode}</td>
                <td>
                  <span className={`pill ${r.passed ? 'ok' : 'bad'}`}>{r.passed ? 'pass' : 'fail'}</span>
                </td>
                <td className="num">{r.steps.length}</td>
                <td className="muted">{r.evidence}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <h2>Undo</h2>
      <div className="card">
        <div className="row" style={{ marginBottom: 10 }}>
          <button className="ghost" disabled={undo.length === 0} onClick={onUndo}>
            Undo the last run
          </button>
          <span className="muted">
            {undo.length > 0
              ? `${undo.length} action${undo.length === 1 ? '' : 's'} recorded — the prior value of every cell, field and toggle, and the folder of every file a move changed.`
              : result.executor === 'x11'
                ? 'The X11 desktop has no undo journal: it is recorded on the fixture desktop only.'
                : 'Nothing is left to undo.'}
          </span>
        </div>
        {undo.length > 0 && (
          <>
            <table>
              <thead>
                <tr>
                  <th>Action</th>
                  <th>What changed</th>
                </tr>
              </thead>
              <tbody>
                {[...undo].reverse().map((entry, i) => (
                  <tr key={i}>
                    <td className="mono">{entry.action}</td>
                    <td>
                      {entry.changes.map((change, j) => (
                        <div key={j} className="mono">
                          {change.what}: {change.before === '' ? '(empty)' : change.before} →{' '}
                          {change.after === '' ? '(empty)' : change.after}
                        </div>
                      ))}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            <div className="note">
              Reverted in the order shown, newest first. The journal is cleared by a new run or by previewing a task.
            </div>
          </>
        )}
      </div>

      {lastRun && lastRun.verifierEvidence.length > 0 && (
        <>
          <h2>Verifier on the last run</h2>
          <div className="card">
            <ul className="tight">
              {lastRun.verifierEvidence.map((line, i) => (
                <li key={i} className="mono">
                  {line}
                </li>
              ))}
            </ul>
          </div>
        </>
      )}

      <h2>Report</h2>
      <div className="card">
        <div className="row" style={{ marginBottom: 10 }}>
          <button className="ghost" onClick={() => download('harness-lab-report.md', report)}>
            Download Markdown
          </button>
        </div>
        <pre className="log">{report}</pre>
      </div>
    </>
  )
}
