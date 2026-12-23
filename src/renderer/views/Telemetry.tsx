import React from 'react'
import type { SuiteResult } from '../../eval/runner'
import { formatUsd } from '../../shared/cost'
import type { StepRecord } from '../../shared/types'

interface Props {
  result: SuiteResult | null
  steps: StepRecord[]
}

/**
 * Telemetry: the five stages OpenAI instruments, plus the cache check.
 *
 * The cache check is the important one. A prefix hash that changes between two
 * steps without a state change means something volatile leaked into the cached
 * bands, and every step after it costs a full prefill.
 */
export function Telemetry({ result, steps }: Props): React.ReactElement {
  const harnessSteps = steps.filter((s) => s.prefixHash !== 'naive')
  const stable = harnessSteps.filter((s) => s.prefixStable).length
  const stability = harnessSteps.length === 0 ? null : stable / harnessSteps.length

  return (
    <>
      <h1>Telemetry</h1>
      <p className="lede">
        Stage timings and the cache check. The timing fields are the ones OpenAI ships in its own client:{' '}
        <span className="mono">captureToReady</span>, <span className="mono">sendToFirstToken</span>,{' '}
        <span className="mono">submitToAccepted</span>, <span className="mono">videoQueueToSend</span>,{' '}
        <span className="mono">display_to_reply_ms</span>.
      </p>

      <h2>Cache check</h2>
      <div className="card">
        {stability === null ? (
          <p className="muted" style={{ margin: 0 }}>
            No harness steps recorded yet.
          </p>
        ) : (
          <div className="row">
            <span className={`pill ${stability >= 0.9 ? 'ok' : 'bad'}`}>
              {stability >= 0.9 ? 'pass' : 'fail'}
            </span>
            <span>
              {(stability * 100).toFixed(0)}% of harness steps reused the previous prefix ({stable}/{harnessSteps.length})
            </span>
          </div>
        )}
        <p className="muted" style={{ marginBottom: 0 }}>
          Bands 1–3 must be byte-identical between steps. When they are not, the provider re-reads everything and the
          step costs about a second more than it should.
        </p>
      </div>

      <h2>Steps of the last run</h2>
      <div className="card">
        {steps.length === 0 ? (
          <p className="muted" style={{ margin: 0 }}>
            Nothing yet.
          </p>
        ) : (
          <table>
            <thead>
              <tr>
                <th>#</th>
                <th>Commands</th>
                <th>Latency</th>
                <th>Tokens out</th>
                <th>Cached</th>
                <th>Retried</th>
                <th>Prefix</th>
              </tr>
            </thead>
            <tbody>
              {steps.map((step) => (
                <tr key={step.index}>
                  <td className="num">{step.index}</td>
                  <td className="mono" style={{ maxWidth: 420, overflowWrap: 'anywhere' }}>
                    {step.commands.join(' · ') || <span className="muted">(no command)</span>}
                  </td>
                  <td className="num">{step.latencyMs} ms</td>
                  <td className="num">{step.usage.output}</td>
                  <td className="num">{step.usage.cached}</td>
                  <td>
                    {step.retried ? (
                      <span className="pill warn">retried</span>
                    ) : (
                      <span className="muted">—</span>
                    )}
                  </td>
                  <td>
                    <span className={`pill ${step.prefixStable ? 'ok' : 'warn'}`}>
                      {step.prefixStable ? 'stable' : 'changed'}
                    </span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>

      {result && (
        <>
          <h2>Suite</h2>
          <div className="card">
            <table>
              <tbody>
                <tr>
                  <td>Executor</td>
                  <td className="mono">{result.executor}</td>
                </tr>
                <tr>
                  <td>Provider</td>
                  <td className="mono">{result.provider}</td>
                </tr>
                <tr>
                  <td>Duration</td>
                  <td className="num">{(result.durationMs / 1000).toFixed(1)} s</td>
                </tr>
                <tr>
                  <td>Misclicks</td>
                  <td className="num">{result.summary.harness?.misclicks ?? 0}</td>
                </tr>
                <tr>
                  <td>Retried steps</td>
                  <td className="num">{result.summary.harness?.retries ?? 0}</td>
                </tr>
                <tr>
                  <td>Median task time</td>
                  <td className="num">
                    {result.summary.harness
                      ? `${(result.summary.harness.medianDurationMs / 1000).toFixed(1)} s`
                      : '—'}
                  </td>
                </tr>
                <tr>
                  <td>Gate skips</td>
                  <td className="num">{result.summary.harness?.gateSkips ?? 0}</td>
                </tr>
                <tr>
                  <td>Cost</td>
                  <td className="num">{formatUsd(result.summary.harness?.totalCost ?? 0)}</td>
                </tr>
                <tr>
                  <td>Cached share</td>
                  <td className="num">
                    {result.summary.harness && result.summary.harness.totalInput > 0
                      ? `${((result.summary.harness.totalCached / result.summary.harness.totalInput) * 100).toFixed(0)}%`
                      : '—'}
                  </td>
                </tr>
                <tr>
                  <td>Digest</td>
                  <td className="mono">{result.digest}</td>
                </tr>
              </tbody>
            </table>
          </div>
        </>
      )}
    </>
  )
}
