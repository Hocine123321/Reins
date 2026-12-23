import React, { useState } from 'react'
import type { SuiteResult } from '../../eval/runner'
import { renderLedger } from '../../shared/ledger'
import { sameVendor, vendorOf } from '../../shared/routing'
import { formatUsd } from '../../shared/cost'
import type { RunMode, RunResult, UndoEntry } from '../../shared/types'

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
  const [openRun, setOpenRun] = useState<string | null>(null)
  const [replay, setReplay] = useState<{ taskId: string; mode: RunMode; index: number } | null>(null)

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

  const replayRun =
    replay === null
      ? undefined
      : result.runs.find((r) => r.taskId === replay.taskId && r.mode === replay.mode)
  const replayStep =
    replay === null ? undefined : replayRun?.steps.find((s) => s.index === replay.index)

  return (
    <>
      <h1>Results</h1>
      <p className="lede">
        {result.executor} · {result.provider} · {(result.durationMs / 1000).toFixed(1)}s · digest{' '}
        <span className="mono">{result.digest}</span>
      </p>

      {result.executor !== 'fixture' && (
        <div className="note">
          This run drove a real desktop ({result.executor}). The task predicates read the fixture&apos;s state, so
          the pass/fail column reads “not scored” — what this run measured is the step telemetry, not the completion
          rate.
        </div>
      )}

      <h2>Routing</h2>
      <div className="card">
        <table>
          <thead>
            <tr>
              <th>Tier</th>
              <th>Model that answered</th>
            </tr>
          </thead>
          <tbody>
            <tr>
              <td>Worker</td>
              <td className="mono">{result.models.worker}</td>
            </tr>
            <tr>
              <td>Verifier</td>
              <td className="mono">{result.models.verifier}</td>
            </tr>
            <tr>
              <td>Decider</td>
              <td className="mono">{result.models.decider}</td>
            </tr>
          </tbody>
        </table>
        {sameVendor(result.models.worker, result.models.verifier) && (
          <div className="note">
            The verifier was the same vendor as the worker ({vendorOf(result.models.worker)}) on this run.
          </div>
        )}
      </div>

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
              <th>Task time (median)</th>
              <th>Steps</th>
              <th>Tokens</th>
              <th>Gate skips</th>
              <th>Misclicks</th>
              <th>Cost</th>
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
                <td className="num">{(s!.medianDurationMs / 1000).toFixed(1)} s</td>
                <td className="num">{s!.totalSteps}</td>
                <td className="num">{s!.totalTokens}</td>
                <td className="num">{s!.gateSkips}</td>
                <td className="num">{s!.misclicks}</td>
                <td className="num">{formatUsd(s!.totalCost)}</td>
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
            {result.runs.map((r) => {
              const key = `${r.taskId}-${r.mode}`
              const open = openRun === key
              return (
                <React.Fragment key={key}>
                  <tr>
                    <td className="num">{r.taskId}</td>
                    <td>{r.mode}</td>
                    <td>
                      <span className={`pill ${r.passed ? 'ok' : 'bad'}`}>{r.passed ? 'pass' : 'fail'}</span>
                    </td>
                    <td className="num">
                      <button className="ghost" onClick={() => setOpenRun(open ? null : key)}>
                        {r.steps.length} step{r.steps.length === 1 ? '' : 's'}
                      </button>
                    </td>
                    <td className="muted">{r.evidence}</td>
                  </tr>
                  {open && (
                    <tr>
                      <td colSpan={5}>
                        {r.steps.length === 0 ? (
                          <span className="muted">No steps were recorded for this run.</span>
                        ) : (
                          <>
                            <div className="row">
                              {r.steps.map((step) => {
                                const active =
                                  replay !== null &&
                                  replay.taskId === r.taskId &&
                                  replay.mode === r.mode &&
                                  replay.index === step.index
                                return (
                                  <button
                                    key={step.index}
                                    className={active ? 'primary' : 'ghost'}
                                    onClick={() =>
                                      setReplay({ taskId: r.taskId, mode: r.mode, index: step.index })
                                    }
                                  >
                                    step {step.index}
                                    {step.retried ? ' · retried' : ''}
                                  </button>
                                )
                              })}
                            </div>
                            <div className="note">
                              Click a step to open the frame it saw, the commands it ran, the results and the
                              ledger as it stood at that step.
                            </div>
                          </>
                        )}
                      </td>
                    </tr>
                  )}
                </React.Fragment>
              )
            })}
          </tbody>
        </table>
      </div>

      {replay && replayRun && replayStep && (
        <>
          <h2>Replay</h2>
          <div className="card">
            <div className="row">
              <span className="pill">{replayRun.taskId}</span>
              <span className="pill">{replayRun.mode}</span>
              <span className="pill">step {replayStep.index}</span>
              {replayStep.retried && <span className="pill warn">retried</span>}
              <span className="muted">frame {replayStep.frameId}</span>
            </div>
          </div>

          <h2>Frame</h2>
          <div className="card">
            {replayStep.frame ? (
              <div className="screen">
                <img src={replayStep.frame} alt={`The frame step ${replayStep.index} acted on`} />
              </div>
            ) : (
              <p className="muted" style={{ margin: 0 }}>
                No frame was recorded for this step.
              </p>
            )}
          </div>

          <h2>Commands</h2>
          <div className="card">
            {replayStep.commands.length === 0 ? (
              <p className="muted" style={{ margin: 0 }}>
                No command was emitted at this step.
              </p>
            ) : (
              <ul className="tight">
                {replayStep.commands.map((cmd, i) => (
                  <li key={i} className="mono">
                    {cmd}
                  </li>
                ))}
              </ul>
            )}
          </div>

          <h2>Results</h2>
          <div className="card">
            {replayStep.results.length === 0 ? (
              <p className="muted" style={{ margin: 0 }}>
                No command ran at this step.
              </p>
            ) : (
              <ul className="tight">
                {replayStep.results.map((r, i) => (
                  <li key={i}>
                    <span className={`pill ${r.ok ? 'ok' : 'bad'}`}>{r.ok ? 'ok' : 'failed'}</span>{' '}
                    <span className="mono">{r.note}</span>
                  </li>
                ))}
              </ul>
            )}
          </div>

          <h2>Ledger at this step</h2>
          <div className="card">
            {replayStep.ledger ? (
              <pre className="log">{renderLedger(replayStep.ledger)}</pre>
            ) : (
              <p className="muted" style={{ margin: 0 }}>
                The baseline keeps no ledger — only the harness carries one.
              </p>
            )}
          </div>
        </>
      )}

      <h2>Undo</h2>
      <div className="card">
        <div className="row" style={{ marginBottom: 10 }}>
          <button className="ghost" disabled={undo.length === 0} onClick={onUndo}>
            Undo the last run
          </button>
          <span className="muted">
            {undo.length > 0
              ? `${undo.length} action${undo.length === 1 ? '' : 's'} recorded — the prior value of every cell, field and toggle, and the folder of every file a move changed.`
              : result.executor !== 'fixture'
                ? 'A real desktop has no undo journal: it is recorded on the fixture desktop only.'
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
            {lastRun.verifierFrame && (
              <>
                <div className="screen" style={{ marginTop: 10 }}>
                  <img src={lastRun.verifierFrame} alt="The frame the verifier judged from" />
                </div>
                <p className="muted" style={{ marginBottom: 0 }}>
                  The frame the verifier was shown when it wrote this verdict.
                </p>
              </>
            )}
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
