import React from 'react'
import type { Ledger } from '../../shared/ledger'
import type { RunResult } from '../../shared/types'

interface Props {
  ledger: Ledger | null
  lastRun: RunResult | null
}

/**
 * Ledger: the state the model may advance but not rewrite.
 *
 * Refused mutations are shown rather than swallowed. A ledger that quietly
 * accepts everything is theatre, and the only defence is making the refusals
 * visible.
 */
export function LedgerView({ ledger, lastRun }: Props): React.ReactElement {
  if (!ledger) {
    return (
      <>
        <h1>Ledger</h1>
        <p className="lede">
          No run yet. The ledger appears here while the harness works: the goal verbatim, the constraints it may not
          delete, the items it may only mark done, and the facts it must cite.
        </p>
        <div className="card">
          <p className="muted" style={{ margin: 0 }}>
            Two rules are enforced in code, not in the prompt: the goal cannot be rewritten, and a constraint cannot be
            removed. Both are the failure the design exists to prevent.
          </p>
        </div>
      </>
    )
  }

  return (
    <>
      <h1>Ledger</h1>
      <p className="lede">
        State that lives outside the model’s context and is re-read against the world every step. This is the part of
        the harness the thesis rests on.
      </p>

      {lastRun && (
        <div className="card">
          <div className="row">
            <span className="pill">{lastRun.taskId}</span>
            <span className={`pill ${lastRun.passed ? 'ok' : 'bad'}`}>{lastRun.passed ? 'pass' : 'fail'}</span>
            <span className="muted">{lastRun.evidence}</span>
          </div>
        </div>
      )}

      <h2>Goal</h2>
      <div className="card">
        <p style={{ margin: 0 }}>{ledger.goal}</p>
        <p className="muted" style={{ margin: '8px 0 0' }}>
          Immutable. A model that could restate its own goal could quietly narrow it.
        </p>
      </div>

      {ledger.constraints.length > 0 && (
        <>
          <h2>Constraints</h2>
          <div className="card">
            <ul className="tight">
              {ledger.constraints.map((c, i) => (
                <li key={i}>
                  {c.text} <span className="muted">[{c.source}]</span>
                </li>
              ))}
            </ul>
          </div>
        </>
      )}

      {ledger.items.length > 0 && (
        <>
          <h2>Items</h2>
          <div className="card">
            <table>
              <thead>
                <tr>
                  <th>Item</th>
                  <th>Status</th>
                  <th>Evidence</th>
                </tr>
              </thead>
              <tbody>
                {ledger.items.map((item) => (
                  <tr key={item.id}>
                    <td className="mono">{item.id}</td>
                    <td>
                      <span className={`pill ${item.status === 'done' ? 'ok' : item.status === 'failed' ? 'bad' : ''}`}>
                        {item.status}
                      </span>
                    </td>
                    <td className="muted">{item.evidence.join('; ') || '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}

      {ledger.facts.length > 0 && (
        <>
          <h2>Facts</h2>
          <div className="card">
            <table>
              <thead>
                <tr>
                  <th>Claim</th>
                  <th>Source</th>
                </tr>
              </thead>
              <tbody>
                {ledger.facts.map((f, i) => (
                  <tr key={i}>
                    <td>{f.claim}</td>
                    <td className="mono muted">{f.source}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}

      {ledger.rejections.length > 0 && (
        <>
          <h2>Refused mutations</h2>
          <div className="card">
            <ul className="tight">
              {ledger.rejections.map((r, i) => (
                <li key={i}>
                  <span className="pill bad">refused</span> {r.reason}
                </li>
              ))}
            </ul>
          </div>
        </>
      )}

      {ledger.openQuestions.length > 0 && (
        <>
          <h2>Open questions</h2>
          <div className="card">
            <ul className="tight">
              {ledger.openQuestions.map((q, i) => (
                <li key={i}>
                  {q.question} <span className="muted">({q.why})</span>
                </li>
              ))}
            </ul>
          </div>
        </>
      )}
    </>
  )
}
