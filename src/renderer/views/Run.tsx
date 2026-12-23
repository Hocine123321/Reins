import React from 'react'
import type { ExecutorCapability, PlannerChoice, SubscriptionInfo } from '../../shared/types'
import type { Models } from '../../agent/runtime'
import { sameVendor, vendorOf } from '../../shared/routing'

interface Props {
  apiKey: string
  setApiKey: (value: string) => void
  engine: 'mock' | 'openrouter'
  setEngine: (value: 'mock' | 'openrouter') => void
  desktop: 'fixture' | 'x11' | 'wayland'
  setDesktop: (value: 'fixture' | 'x11' | 'wayland') => void
  capability: ExecutorCapability | null
  onRecheck: () => void
  planBrain: PlannerChoice
  setPlanBrain: (value: PlannerChoice) => void
  subscriptions: SubscriptionInfo[]
  running: boolean
  progress: { done: number; total: number; label: string }
  onStart: () => void
  taskCount: number
  models: Models
  setModels: (value: Models) => void
  /** The model ids the key can reach; empty when there is no key or no list. */
  availableModels: string[]
}

/**
 * Run: choose what drives the desktop and what thinks, then start the suite.
 *
 * The mock engine is the default so the app is useful with no key. The real
 * engine needs an OpenRouter key, which is held in memory and sent only to
 * openrouter.ai. The X11 desktop needs its prerequisites checked before it can
 * start, and says which one is missing when it cannot.
 */
export function RunView({
  apiKey,
  setApiKey,
  engine,
  setEngine,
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
  models,
  setModels,
  availableModels
}: Props): React.ReactElement {
  const desktopReady = desktop === 'fixture' || (capability !== null && capability.problems.length === 0)
  const canStart = !running && (engine === 'mock' || apiKey.trim() !== '') && desktopReady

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
            Checking the {desktop === 'wayland' ? 'Wayland' : 'X11'} backend…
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
                  : 'Every step captures this machine’s screen, and clicks and keys go to whatever window is on top. '}
                The task predicates read the fixture&apos;s state, so a run here records telemetry and evidence,
                and the outcome reads “not scored”.
              </p>
            )}
          </>
        )}
      </div>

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
          goal, with no API key. The per-step worker, the verifier and the decider still use the OpenRouter key.
          With the mock brain the planner is not called at all: the scripted oracle replays the task&apos;s own items.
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
              <td>
                <input
                  type="text"
                  list="harness-lab-models"
                  aria-label="Worker model"
                  value={models.worker}
                  spellCheck={false}
                  onChange={(e) => setModels({ ...models, worker: e.target.value })}
                />
              </td>
              <td className="muted">Emits the DSL lines. Small output, cheap, streamed.</td>
            </tr>
            <tr>
              <td>Verifier</td>
              <td>
                <input
                  type="text"
                  list="harness-lab-models"
                  aria-label="Verifier model"
                  value={models.verifier}
                  spellCheck={false}
                  onChange={(e) => setModels({ ...models, verifier: e.target.value })}
                />
              </td>
              <td className="muted">
                A different vendor on purpose: a confident error survives checking by the model that made it.
              </td>
            </tr>
            <tr>
              <td>Decider</td>
              <td>
                <input
                  type="text"
                  list="harness-lab-models"
                  aria-label="Decider model"
                  value={models.decider}
                  spellCheck={false}
                  onChange={(e) => setModels({ ...models, decider: e.target.value })}
                />
              </td>
              <td className="muted">Bounded questions — “is this done?”, “is this risky?”. Never a generation.</td>
            </tr>
          </tbody>
        </table>

        <datalist id="harness-lab-models">
          {availableModels.map((model) => (
            <option key={model} value={model} />
          ))}
        </datalist>

        {sameVendor(models.worker, models.verifier) && (
          <div className="note">
            The verifier is the same vendor as the worker ({vendorOf(models.worker)}) — a confident error survives
            checking by the model that made it. Pick the verifier from another vendor.
          </div>
        )}

        <p className="muted" style={{ marginBottom: 0 }}>
          {availableModels.length > 0
            ? `${availableModels.length} models are reachable with the key — pick one, or type an id.`
            : 'No model list yet: add an OpenRouter key on the Brain card to pick from its models, or type an id.'}
        </p>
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
        {desktop !== 'fixture' && capability !== null && capability.problems.length > 0 && (
          <p className="muted" style={{ marginBottom: 0 }}>
            Refused until the {desktop === 'wayland' ? 'Wayland' : 'X11'} prerequisites are met:{' '}
            {capability.problems[0]}
          </p>
        )}
        {desktop !== 'fixture' && capability === null && (
          <p className="muted" style={{ marginBottom: 0 }}>
            Waiting for the {desktop === 'wayland' ? 'Wayland' : 'X11'} capability check.
          </p>
        )}
      </div>
    </>
  )
}
