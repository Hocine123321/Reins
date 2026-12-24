import React, { useEffect, useState } from 'react'
import type { Ledger } from '../../shared/ledger'
import type { StepRecord } from '../../shared/types'
import type { Mission, MissionStatus } from '../../product/mission'
import { ReinsMark } from './ReinsMark'
import { Icon, type IconName } from '../ui/Icon'

interface Props {
  goal: string
  running: boolean
  paused: boolean
  guide: boolean
  stoppedByUser: boolean
  screen: string
  ledger: Ledger | null
  steps: StepRecord[]
  mission: Mission | null
  error: string | null
  confirming: { question: string; deadline: number; windowMs: number } | null
  onConfirm: (ok: boolean) => void
  onPause: () => void
  onStop: () => void
}

export function missionStatusLabel(status: MissionStatus): string {
  if (status === 'done') return 'Done'
  if (status === 'failed') return 'Needs attention'
  if (status === 'unverified') return 'Unverified'
  return 'Working…'
}

export function missionStatusTone(status: MissionStatus): '' | 'ok' | 'bad' | 'warn' {
  if (status === 'done') return 'ok'
  if (status === 'failed') return 'bad'
  if (status === 'unverified') return 'warn'
  return ''
}

function formatDuration(ms: number): string {
  const total = Math.max(0, Math.round(ms / 1000))
  if (total < 60) return `${total}s`
  const minutes = Math.floor(total / 60)
  const seconds = total % 60
  return `${minutes}m ${seconds}s`
}

function describeResult(
  mission: Mission,
  guide: boolean,
  stoppedByUser: boolean
): { label: string; tone: '' | 'ok' | 'bad' | 'warn'; icon: IconName; text: string } {
  if (mission.status === 'done') {
    return { label: 'Done', tone: 'ok', icon: 'check_circle', text: 'The verifier confirmed the goal was met.' }
  }
  if (mission.status === 'failed') {
    const checks = mission.verdict?.checks ?? []
    const failed = checks.filter((check) => !check.passed).length
    return {
      label: 'Needs attention',
      tone: 'bad',
      icon: 'error',
      text:
        failed > 0
          ? `The verifier found ${failed} thing${failed === 1 ? '' : 's'} not right yet — open Details to see what.`
          : 'The verifier found the goal wasn’t met yet.'
    }
  }
  if (stoppedByUser) {
    return {
      label: 'Stopped',
      tone: 'warn',
      icon: 'stop',
      text: 'You stopped Reins before it finished — the result wasn’t verified.'
    }
  }
  if (guide) {
    return {
      label: 'Guide finished',
      tone: '',
      icon: 'science',
      text: 'Reins pointed things out on your screen without clicking or typing.'
    }
  }
  return {
    label: 'Unverified',
    tone: 'warn',
    icon: 'warning',
    text: 'No verifier ran, so this result isn’t confirmed.'
  }
}

/** Product mode's mission view: live screen, plan checklist, plain result, details disclosure. */
export function ProductMissionView({
  goal,
  running,
  paused,
  guide,
  stoppedByUser,
  screen,
  ledger,
  steps,
  mission,
  error,
  confirming,
  onConfirm,
  onPause,
  onStop
}: Props): React.ReactElement {
  const [now, setNow] = useState(() => Date.now())

  useEffect(() => {
    if (confirming === null) return
    setNow(Date.now())
    const timer = setInterval(() => setNow(Date.now()), 250)
    return () => clearInterval(timer)
  }, [confirming])

  const remainingMs = confirming === null ? 0 : Math.max(0, confirming.deadline - now)
  const remaining = confirming === null ? 0 : Math.max(0, Math.ceil(remainingMs / 1000))
  const remainingPercent =
    confirming === null ? 0 : Math.max(0, Math.min(100, (remainingMs / Math.max(1, confirming.windowMs)) * 100))
  const result = mission === null ? null : describeResult(mission, guide, stoppedByUser)
  const verdict = mission?.verdict ?? null

  const status = running
    ? {
        label: paused ? 'Paused' : guide ? 'Working in Guide mode…' : 'Working…',
        tone: paused ? ('warn' as const) : ('' as const),
        icon: (paused ? 'pause' : 'play') as IconName
      }
    : result !== null
      ? { label: result.label, tone: result.tone, icon: result.icon }
      : error !== null
        ? { label: 'Stopped', tone: 'bad' as const, icon: 'error' as IconName }
        : null

  const items = ledger?.items ?? []
  const hasDetails = ledger !== null || steps.length > 0 || mission !== null

  return (
    <div className="product-mission">
      <header className="mission-header">
        <h1 className="goal-title">{goal || mission?.goal || 'Task'}</h1>
        <div className="mission-meta">
          {status !== null && (
            <span className={`pill ${status.tone}`}>
              <Icon name={status.icon} size={16} />
              {status.label}
            </span>
          )}
          {running && (
            <>
              <button className="tonal-button" onClick={onPause}>
                <Icon name={paused ? 'play' : 'pause'} size={18} />
                {paused ? 'Resume' : 'Pause'}
              </button>
              <button className="danger-button" onClick={onStop}>
                <Icon name="stop" size={18} />
                Stop
              </button>
            </>
          )}
          <span className="muted mission-mode-note">
            {guide ? 'Guide mode — points without clicking' : 'Act mode'} · Esc stops
          </span>
        </div>
        {running && <div className="linear-progress indeterminate" role="progressbar" aria-label="Working" />}
      </header>

      {confirming !== null && (
        <div className="review-card" role="alertdialog" aria-live="assertive" aria-label="Needs your OK">
          <div className="row">
            <span className="pill warn">
              <Icon name="warning" size={16} />
              Needs your OK
            </span>
            <span>{confirming.question}</span>
            <span className="review-count">{remaining}s</span>
          </div>
          <div className="progress-track review-progress" aria-hidden="true">
            <div className="progress-fill" style={{ width: `${remainingPercent}%` }} />
          </div>
          <div className="row" style={{ marginTop: 12 }}>
            <button className="primary" onClick={() => onConfirm(true)}>
              Now
            </button>
            <button className="ghost" onClick={() => onConfirm(false)}>
              Cancel
            </button>
          </div>
          <p className="muted" style={{ marginBottom: 0, marginTop: 10, fontSize: 12 }}>
            It goes ahead when the countdown ends unless you cancel.
          </p>
        </div>
      )}

      <section aria-label="Screen">
        <div className="card product-screen-card">
          {screen ? (
            <div className="screen">
              <img src={screen} alt="Live view of the screen Reins is working on" />
            </div>
          ) : (
            <div className="screen-empty">
              <ReinsMark size={44} />
              <span>
                {running
                  ? 'Waiting for the first frame…'
                  : mission
                    ? 'This task has no saved screenshot.'
                    : 'The screen appears here while Reins works.'}
              </span>
            </div>
          )}
        </div>
      </section>

      {items.length > 0 ? (
        <section aria-label="Plan">
          <h2>Plan</h2>
          <div className="card">
            <ul className="checklist">
              {items.map((item) => {
                const icon: IconName =
                  item.status === 'done'
                    ? 'check_circle'
                    : item.status === 'failed'
                      ? 'error'
                      : 'radio_button_unchecked'
                return (
                  <li key={item.id} className={`check-item ${item.status}`}>
                    <span className={`check-icon ${item.status}`}>
                      <Icon name={icon} size={22} />
                    </span>
                    <span className="check-label">{item.label}</span>
                    <span className="check-chip muted">
                      {item.status === 'done' ? 'Done' : item.status === 'failed' ? 'Failed' : 'Pending'}
                    </span>
                  </li>
                )
              })}
            </ul>
            {running && (
              <p className="muted mission-working">
                {paused ? 'Paused — Reins will continue when you resume.' : `Working — step ${steps.length}…`}
              </p>
            )}
          </div>
        </section>
      ) : (
        running && (
          <div className="card product-thinking">
            <ReinsMark size={26} />
            <span>Working out the steps…</span>
          </div>
        )
      )}

      {!running && result !== null && mission !== null && (
        <section aria-label="Result">
          <div className={`card result-banner ${result.tone}`}>
            <div className="result-head">
              <span className={`pill ${result.tone}`}>
                <Icon name={result.icon} size={16} />
                {result.label}
              </span>
              <span className="muted">
                {formatDuration(mission.durationMs)} · {mission.steps.length} step
                {mission.steps.length === 1 ? '' : 's'}
              </span>
            </div>
            <p className="result-text">{result.text}</p>
          </div>
        </section>
      )}

      {hasDetails && (
        <details className="product-details">
          <summary>Details</summary>
          <div className="details-body">
            {ledger !== null && (
              <section>
                <h2>Plan &amp; progress</h2>
                {ledger.items.length === 0 ? (
                  <p className="muted">No plan items were recorded.</p>
                ) : (
                  <ul className="detail-list">
                    {ledger.items.map((item) => (
                      <li key={item.id}>
                        <span
                          className={`pill ${item.status === 'done' ? 'ok' : item.status === 'failed' ? 'bad' : ''}`}
                        >
                          {item.status}
                        </span>{' '}
                        {item.label}
                        {item.evidence.length > 0 && (
                          <div className="muted mono">{item.evidence.join(' · ')}</div>
                        )}
                      </li>
                    ))}
                  </ul>
                )}
                {ledger.constraints.length > 0 && (
                  <>
                    <h3>Constraints</h3>
                    <ul className="tight">
                      {ledger.constraints.map((constraint, index) => (
                        <li key={index}>
                          {constraint.text} <span className="muted">({constraint.source})</span>
                        </li>
                      ))}
                    </ul>
                  </>
                )}
                {ledger.openQuestions.length > 0 && (
                  <>
                    <h3>Open questions</h3>
                    <ul className="tight">
                      {ledger.openQuestions.map((question, index) => (
                        <li key={index}>
                          {question.question} <span className="muted">— {question.why}</span>
                        </li>
                      ))}
                    </ul>
                  </>
                )}
              </section>
            )}

            <section>
              <h2>Verifier checks</h2>
              {verdict ? (
                <>
                  {verdict.checks.length === 0 ? (
                    <p className="muted">The verifier returned no checks.</p>
                  ) : (
                    verdict.checks.map((check, index) => (
                      <div key={index} className={`details-check-row ${check.passed ? 'pass' : 'fail'}`}>
                        <Icon name={check.passed ? 'check_circle' : 'error'} size={18} />
                        <span>
                          <span className="mono">{check.criterion}:</span> {check.evidence}
                        </span>
                      </div>
                    ))
                  )}
                  {verdict.missing.length > 0 && (
                    <p className="muted">Still missing: {verdict.missing.join('; ')}</p>
                  )}
                </>
              ) : (
                <p className="muted">No verifier ran for this task.</p>
              )}
            </section>

            {steps.length > 0 && (
              <section>
                <h2>Steps</h2>
                <div className="table-scroll">
                  <table>
                    <thead>
                      <tr>
                        <th>#</th>
                        <th>What Reins did</th>
                        <th>Result</th>
                      </tr>
                    </thead>
                    <tbody>
                      {steps.map((step) => (
                        <tr key={step.index}>
                          <td className="num">{step.index + 1}</td>
                          <td className="mono">
                            {step.commands.join(' · ') || '(no command)'}
                            {step.retried && (
                              <>
                                {' '}
                                <span className="pill warn">retried</span>
                              </>
                            )}
                          </td>
                          <td className="mono muted">
                            {step.results.map((item) => (item.ok ? item.note : `failed: ${item.note}`)).join(' · ') ||
                              '—'}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </section>
            )}

            {mission !== null && (
              <section>
                <h2>Run details</h2>
                <p className="muted">
                  Models — worker <span className="mono">{mission.models.worker}</span> · verifier{' '}
                  <span className="mono">{mission.models.verifier}</span> · decider{' '}
                  <span className="mono">{mission.models.decider}</span>
                </p>
                {mission.answeredBy && mission.answeredBy.length > 1 && (
                  <p className="muted">
                    Failover: {mission.answeredBy.join(' → ')}. The plan was kept.
                  </p>
                )}
                {mission.cost !== undefined && (
                  <p className="muted">
                    Cost: <span className="mono">${mission.cost.toFixed(4)}</span>
                  </p>
                )}
                {mission.screenSummary && <pre className="log">{mission.screenSummary}</pre>}
              </section>
            )}
          </div>
        </details>
      )}
    </div>
  )
}
