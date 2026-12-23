import React from 'react'
import type { ExecutorCapability, PlannerChoice, SubscriptionInfo } from '../../shared/types'
import type { BrainChoice } from '../../product/brain'
import { BrainCard, RoutingCard } from '../product/BrainControls'

interface Props {
  engine: 'mock' | 'openrouter' | 'local'
  setEngine: (value: 'mock' | 'openrouter' | 'local') => void
  choice: BrainChoice
  setChoice: (value: BrainChoice) => void
  /** Why the chosen brain cannot start a run, or null when it can. */
  brainProblem: string | null
  desktop: 'fixture' | 'x11' | 'wayland' | 'windows' | 'macos'
  setDesktop: (value: 'fixture' | 'x11' | 'wayland' | 'windows' | 'macos') => void
  capability: ExecutorCapability | null
  onRecheck: () => void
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
 * the local endpoint. The X11 desktop needs its prerequisites checked before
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
  const backendName =
    desktop === 'wayland'
      ? 'Wayland'
      : desktop === 'windows'
        ? 'Windows'
        : desktop === 'macos'
          ? 'macOS'
          : 'X11'

  return (
    <>
      <h1>Run</h1>
      <p className="lede">
        Every task runs twice: once through the naive baseline (screenshot, ask, one action) and once through the
        harness (prompt bands, ledger, streaming executor, verifier). The score is the difference between them.
      </p>

      <h2>Desktop</h2>
      <div className="card">
        <div className="row" style={{ marginBottom: 12 }}>
          <button
            className={desktop === 'fixture' ? 'primary' : 'ghost'}
            disabled={running}
            onClick={() => setDesktop('fixture')}
          >
            Fixture desktop
          </button>
          <button
            className={desktop === 'x11' ? 'primary' : 'ghost'}
            disabled={running}
            onClick={() => setDesktop('x11')}
          >
            Linux X11 desktop
          </button>
          <button
            className={desktop === 'wayland' ? 'primary' : 'ghost'}
            disabled={running}
            onClick={() => setDesktop('wayland')}
          >
            Wayland desktop (portal)
          </button>
          <button
            className={desktop === 'windows' ? 'primary' : 'ghost'}
            disabled={running}
            onClick={() => setDesktop('windows')}
          >
            Windows desktop
          </button>
          <button
            className={desktop === 'macos' ? 'primary' : 'ghost'}
            disabled={running}
            onClick={() => setDesktop('macos')}
          >
            macOS desktop
          </button>
          {desktop !== 'fixture' && (
            <button className="ghost" disabled={running} onClick={onRecheck}>
              Check again
            </button>
          )}
        </div>

        {desktop === 'fixture' ? (
          <p className="muted" style={{ margin: 0 }}>
            The in-app desktop: a stateful spreadsheet, mail inbox, file manager, expense form and settings
            panel, drawn in-process. Deterministic, and the only desktop the task predicates can score.
          </p>
        ) : capability === null ? (
          <p className="muted" style={{ margin: 0 }}>
            Checking the {backendName} backend…
          </p>
        ) : (
          <>
            <table>
              <thead>
                <tr>
                  <th>Check</th>
                  <th>Result</th>
                </tr>
              </thead>
              <tbody>
                {capability.checks.map((check) => (
                  <tr key={check.label}>
                    <td>{check.label}</td>
                    <td>
                      <span className={`pill ${check.ok ? 'ok' : 'bad'}`}>{check.ok ? 'ok' : 'missing'}</span>{' '}
                      <span className="muted">{check.detail}</span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            {capability.problems.length > 0 ? (
              <div className="note">
                The run will not start on this desktop:
                <ul className="tight">
                  {capability.problems.map((problem) => (
                    <li key={problem}>{problem}</li>
                  ))}
                </ul>
              </div>
            ) : (
              <p className="muted" style={{ marginBottom: 0 }}>
                {desktop === 'wayland'
                  ? 'Frames come from the portal’s screen cast, so the first one shows its share dialog — accept it to start. Input stays on the X11 backend: clicks and keys reach XWayland windows only. '
                  : desktop === 'windows'
                    ? 'Every step captures this machine’s virtual screen through GDI CopyFromScreen — the process is per-monitor DPI aware, so the frame and SendInput share one coordinate space in physical pixels. Input goes through SendInput and reaches the signed-in session’s desktop; a UAC prompt or an elevated window ignores it. '
                    : desktop === 'macos'
                      ? 'Every step captures this machine’s main display with screencapture, in pixels — twice the points on a Retina display — and each coordinate is divided by the measured scale before CGEvent posts it, so a click lands where the model saw the control. Typed text goes through System Events. Accessibility and Screen Recording must be granted to the app that runs osascript — Harness Lab, or the terminal in the console. '
                      : 'Every step captures this machine’s screen, and clicks and keys go to whatever window is on top. '}
                The task predicates read the fixture&apos;s state, so a run here records telemetry and evidence,
                and the outcome reads “not scored”.
              </p>
            )}
          </>
        )}
      </div>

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

      <RoutingCard
        engine={engine}
        choice={choice}
        setChoice={setChoice}
        availableModels={availableModels}
      />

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
