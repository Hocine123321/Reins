import React from 'react'
import type { Ledger } from '../../shared/ledger'
import type { RunResult } from '../../shared/types'
import { taskById } from '../../tasks/tasks'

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

  const plan = lastRun?.plan
  const declared = lastRun ? (taskById(lastRun.taskId)?.items ?? []) : []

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

      {plan && (
        <>
          <h2>Planner</h2>
          <div className="card">
            <div className="row" style={{ marginBottom: 10 }}>
              <span className={`pill ${plan.source === 'planner' ? 'ok' : 'warn'}`}>
                {plan.source === 'planner' ? 'planner items' : 'task items'}
              </span>
              <span className="muted">
                {plan.source === 'planner'
                  ? `${plan.produced.length} item${plan.produced.length === 1 ? '' : 's'} written by a model from the goal`
                  : 'the ledger used the items the task declares'}
              </span>
            </div>
            {plan.note && (
              <p className="muted" style={{ marginTop: 0 }}>
                {plan.note}
              </p>
            )}
            {plan.produced.length > 0 && (
              <table>
                <thead>
                  <tr>
                    <th>Produced item</th>
                    <th>What must become true</th>
                  </tr>
                </thead>
                <tbody>
                  {plan.produced.map((item) => (
                    <tr key={item.id}>
                      <td className="mono">{item.id}</td>
                      <td>{item.label}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
            {plan.source === 'planner' && declared.length > 0 && (
              <>
                <p className="muted" style={{ margin: '12px 0 0' }}>
                  Against the task’s own list — matched by id:
                </p>
                <table>
                  <thead>
                    <tr>
                      <th>Task item</th>
                      <th>Task’s wording</th>
                      <th>Planner</th>
                    </tr>
                  </thead>
                  <tbody>
                    {declared.map((item) => {
                      const missed = plan.missed.includes(item.id)
                      return (
                        <tr key={item.id}>
                          <td className="mono">{item.id}</td>
                          <td>{item.label}</td>
                          <td>
                            <span className={`pill ${missed ? 'bad' : 'ok'}`}>
                              {missed ? 'not produced' : 'produced'}
                            </span>
                          </td>
                        </tr>
                      )
                    })}
                  </tbody>
                </table>
                {plan.extra.length > 0 && (
                  <p className="muted" style={{ marginBottom: 0 }}>
                    Planner ids the task does not declare:{' '}
                    <span className="mono">{plan.extra.join(', ')}</span>
                  </p>
                )}
                {plan.missed.length > 0 && (
                  <div className="note">
                    The planner produced no item with these ids. Compare the wording above before treating it as a
                    missed requirement — an id the planner renamed is not a requirement it missed.
                  </div>
                )}
              </>
            )}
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
