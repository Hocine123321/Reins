import React from 'react'
import type { DesktopId, ExecutorCapability, PlannerChoice, SubscriptionInfo } from '../../shared/types'
import type { BrainChoice } from '../../product/brain'
import { BrainCard, RoutingCard } from '../product/BrainControls'
import { DesktopPicker, desktopShort } from '../product/DesktopPicker'

interface Props {
  engine: 'mock' | 'openrouter' | 'local'
  setEngine: (value: 'mock' | 'openrouter' | 'local') => void
  choice: BrainChoice
  setChoice: (value: BrainChoice) => void
  /** Why the chosen brain cannot start a run, or null when it can. */
  brainProblem: string | null
  desktop: DesktopId
  setDesktop: (value: DesktopId) => void
  capability: ExecutorCapability | null
  onRecheck: () => void
  /** Opens the macOS privacy panes — present when the window can open them. */
  onOpenPrivacy?: (kind: 'accessibility' | 'screen-recording') => void
  planBrain: PlannerChoice
  setPlanBrain: (value: PlannerChoice) => void
  subscriptions: SubscriptionInfo[]
  running: boolean
  progress: { done: number; total: number; label: string }
  onStart: () => void
  taskCount: number
  /** The model ids the configured providers can reach; empty when none could be listed. */
  availableModels: string[]
}

/**
 * Run: choose what drives the desktop and what thinks, then start the suite.
 *
 * The mock engine is the default so the app is useful with no key. The real
 * engines are OpenRouter, the local endpoint, or OpenRouter failing over to
 * the local endpoint. A real desktop needs its prerequisites checked before
 * it can start, and says which one is missing when it cannot.
 */
export function RunView({
  engine,
  setEngine,
  choice,
  setChoice,
  brainProblem,
  desktop,
  setDesktop,
  capability,
  onRecheck,
  onOpenPrivacy,
  planBrain,
  setPlanBrain,
  subscriptions,
  running,
  progress,
  onStart,
  taskCount,
  availableModels
}: Props): React.ReactElement {
  const desktopReady = desktop === 'fixture' || (capability !== null && capability.problems.length === 0)
  const canStart = !running && desktopReady && (engine === 'mock' || brainProblem === null)
  const backendName = desktopShort(desktop)

  return (
    <>
      <h1>Run</h1>
      <p className="lede">
        Every task runs twice: once through the naive baseline (screenshot, ask, one action) and once through the
        harness (prompt bands, ledger, streaming executor, verifier). The score is the difference between them.
      </p>

      <DesktopPicker
        desktop={desktop}
        setDesktop={setDesktop}
        capability={capability}
        onRecheck={onRecheck}
        running={running}
        onOpenPrivacy={onOpenPrivacy}
      />

      <BrainCard engine={engine} setEngine={setEngine} choice={choice} setChoice={setChoice} />

      <h2>Planner</h2>
      <div className="card">
        <div className="row" style={{ marginBottom: 12 }}>
          <button
            className={planBrain === 'worker' ? 'primary' : 'ghost'}
            disabled={running}
            onClick={() => setPlanBrain('worker')}
          >
            Worker model · API key
          </button>
          {subscriptions.map((subscription) => (
            <button
              key={subscription.id}
              className={planBrain === subscription.id ? 'primary' : 'ghost'}
              disabled={running || !subscription.installed}
              onClick={() => setPlanBrain(subscription.id)}
            >
              {subscription.label}
            </button>
          ))}
        </div>

        {subscriptions.length === 0 ? (
          <p className="muted" style={{ margin: 0 }}>
            Checking for a subscription on this machine…
          </p>
        ) : (
          <table>
            <thead>
              <tr>
                <th>Subscription</th>
                <th>Command</th>
                <th>Found</th>
              </tr>
            </thead>
            <tbody>
              {subscriptions.map((subscription) => (
                <tr key={subscription.id}>
                  <td>{subscription.label}</td>
                  <td className="mono muted">{subscription.command}</td>
                  <td>
                    <span className={`pill ${subscription.installed ? 'ok' : ''}`}>
                      {subscription.installed ? 'found' : 'not on PATH'}
                    </span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}

        <div className="note">
          A subscription answers the planning call only — the one model call that writes the ledger items from the
          goal, with no API key. The per-step worker, the verifier and the decider still use the brain above.
          With the mock brain the planner is not called at all: the scripted oracle replays the task&apos;s own items.
        </div>
      </div>

      <RoutingCard engine={engine} choice={choice} setChoice={setChoice} availableModels={availableModels} />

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
        {engine !== 'mock' && brainProblem !== null && (
          <p className="muted" style={{ marginBottom: 0 }}>
            {brainProblem}
          </p>
        )}
        {desktop !== 'fixture' && capability !== null && capability.problems.length > 0 && (
          <p className="muted" style={{ marginBottom: 0 }}>
            Refused until the {backendName} prerequisites are met:{' '}
            {capability.problems[0]}
          </p>
        )}
        {desktop !== 'fixture' && capability === null && (
          <p className="muted" style={{ marginBottom: 0 }}>
            Waiting for the {backendName} capability check.
          </p>
        )}
      </div>
    </>
  )
}
