import React, { useState } from 'react'
import type { BrainChoice } from '../../product/brain'
import type { Models } from '../../shared/routing'
import { sameVendor, vendorOf } from '../../shared/routing'
import { Icon } from '../ui/Icon'

interface BrainProps {
  engine: 'mock' | 'openrouter' | 'local'
  setEngine: (value: 'mock' | 'openrouter' | 'local') => void
  choice: BrainChoice
  setChoice: (value: BrainChoice) => void
  /** False in Product mode, where a goal never runs on the scripted mock. */
  allowMock?: boolean
  /** How Product mode stores the key; the Lab keeps it in memory only. */
  keyStorage?: 'memory' | 'encrypted'
}

interface RoutingProps {
  engine: 'mock' | 'openrouter' | 'local'
  choice: BrainChoice
  setChoice: (value: BrainChoice) => void
  /** The model ids the configured providers can reach — empty when none could be listed. */
  availableModels: string[]
}

const TIERS: { tier: keyof Models; label: string; why: string }[] = [
  { tier: 'worker', label: 'Worker', why: 'Emits the DSL lines. Small output, cheap, streamed.' },
  {
    tier: 'verifier',
    label: 'Verifier',
    why: 'A different vendor on purpose: a confident error survives checking by the model that made it.'
  },
  {
    tier: 'decider',
    label: 'Decider',
    why: 'Bounded questions — “is this done?”, “is this risky?”. Never a generation.'
  }
]

function withModel(models: Models, tier: keyof Models, value: string): Models {
  switch (tier) {
    case 'worker':
      return { ...models, worker: value }
    case 'verifier':
      return { ...models, verifier: value }
    case 'decider':
      return { ...models, decider: value }
  }
}

/**
 * The Brain card: where the calls go.
 *
 * Shared by Product mode and Lab mode so the two cannot drift apart. The mock
 * is the Lab's scripted oracle; a Product task always runs on a real provider,
 * so Product leaves that button out.
 */
export function BrainCard({
  engine,
  setEngine,
  choice,
  setChoice,
  allowMock = true,
  keyStorage = 'memory'
}: BrainProps): React.ReactElement {
  const [showKey, setShowKey] = useState(false)
  const showLocal = engine === 'local' || (engine === 'openrouter' && choice.fallback)
  const keyNote =
    keyStorage === 'encrypted' ? (
      <>
        The key is stored encrypted on this device with your system keychain when available, and kept for this
        session only otherwise. It is sent only to <span className="mono">openrouter.ai</span> and never logged.
      </>
    ) : (
      <>
        The key is kept in memory for this session and sent only to{' '}
        <span className="mono">openrouter.ai</span>. It is never written to disk and never logged.
      </>
    )

  return (
    <>
      <h2 className="settings-section-title">
        <Icon name="key" size={18} />
        Brain
      </h2>
      <div className="card">
        <div className="segmented" role="group" aria-label="Brain engine" style={{ marginBottom: 14 }}>
          {allowMock && (
            <button
              className={engine === 'mock' ? 'active' : ''}
              aria-pressed={engine === 'mock'}
              onClick={() => setEngine('mock')}
            >
              Mock · no key
            </button>
          )}
          <button
            className={engine === 'openrouter' ? 'active' : ''}
            aria-pressed={engine === 'openrouter'}
            onClick={() => setEngine('openrouter')}
          >
            OpenRouter
          </button>
          <button
            className={engine === 'local' ? 'active' : ''}
            aria-pressed={engine === 'local'}
            onClick={() => setEngine('local')}
          >
            Local endpoint
          </button>
        </div>

        {engine === 'mock' && (
          <p className="muted" style={{ margin: 0 }}>
            Replays a scripted sequence per task. Deterministic, offline, and honest about what it can prove: the
            plumbing and the scoring, not the thesis.
          </p>
        )}

        {engine === 'openrouter' && (
          <>
            <label className="field">
              OpenRouter API key
              <span className="input-wrap">
                <input
                  type={showKey ? 'text' : 'password'}
                  value={choice.apiKey}
                  placeholder="sk-or-v1-…"
                  onChange={(e) => setChoice({ ...choice, apiKey: e.target.value })}
                  spellCheck={false}
                  autoComplete="off"
                />
                <button
                  type="button"
                  className="icon-btn"
                  aria-label={showKey ? 'Hide key' : 'Show key'}
                  title={showKey ? 'Hide key' : 'Show key'}
                  onClick={() => setShowKey((value) => !value)}
                >
                  <Icon name={showKey ? 'visibility_off' : 'visibility'} size={20} />
                </button>
              </span>
            </label>
            <label className="switch-row">
              <span>Fall over to the local endpoint when a call fails</span>
              <input
                type="checkbox"
                checked={choice.fallback}
                onChange={(e) => setChoice({ ...choice, fallback: e.target.checked })}
              />
            </label>
          </>
        )}

        {showLocal && (
          <>
            <label className="field" style={{ marginTop: 12 }}>
              Local endpoint · OpenAI-compatible
              <input
                type="text"
                value={choice.localUrl}
                placeholder="http://localhost:11434/v1"
                onChange={(e) => setChoice({ ...choice, localUrl: e.target.value })}
                spellCheck={false}
              />
            </label>
            <label className="switch-row">
              <span>The local models can read a screenshot</span>
              <input
                type="checkbox"
                checked={choice.localVision}
                onChange={(e) => setChoice({ ...choice, localVision: e.target.checked })}
              />
            </label>
            <p className="muted">
              Ollama serves <span className="mono">http://localhost:11434/v1</span>; vLLM serves{' '}
              <span className="mono">http://localhost:8000/v1</span>. The screen — and the key, if one is set — goes
              only to this address. Loopback may be plain http; a remote endpoint must be https, and redirects are
              refused.
            </p>
          </>
        )}

        <div className="note">
          {engine === 'local' ? (
            <>
              Every call goes to the local endpoint — the worker, the planner, the verifier and the decider. No
              OpenRouter request is made.
            </>
          ) : engine === 'mock' ? (
            <>
              The mock replays a scripted sequence: the routing is not used and no request is sent anywhere.
            </>
          ) : choice.fallback ? (
            <>
              OpenRouter answers first; a call that fails — a revoked key, a rate limit — is retried on the local
              endpoint with that endpoint&apos;s own model for the tier. The ledger belongs to the runtime and is not
              touched by a failover. {keyNote}
            </>
          ) : (
            keyNote
          )}
        </div>
      </div>
    </>
  )
}

/**
 * The Routing card: the model each tier runs on, per provider.
 *
 * A model per tier, never one model per conversation. When the local endpoint
 * is part of the brain it gets its own column: its model ids are not
 * OpenRouter's, and a fallback must send the endpoint a model it has.
 */
export function RoutingCard({ engine, choice, setChoice, availableModels }: RoutingProps): React.ReactElement {
  const showOpenrouter = engine !== 'local'
  const showLocal = engine === 'local' || (engine === 'openrouter' && choice.fallback)
  const models = engine === 'local' ? choice.localModels : choice.models

  return (
    <>
      <h2 className="settings-section-title">
        <Icon name="settings" size={18} />
        Routing
      </h2>
      <div className="card">
        <table>
          <thead>
            <tr>
              <th>Tier</th>
              {showOpenrouter && <th>OpenRouter model</th>}
              {showLocal && <th>Local model</th>}
              <th>Why this tier exists</th>
            </tr>
          </thead>
          <tbody>
            {TIERS.map(({ tier, label, why }) => (
              <tr key={tier}>
                <td>{label}</td>
                {showOpenrouter && (
                  <td>
                    <input
                      type="text"
                      list="reins-models"
                      aria-label={`OpenRouter ${tier} model`}
                      value={choice.models[tier]}
                      spellCheck={false}
                      onChange={(e) =>
                        setChoice({ ...choice, models: withModel(choice.models, tier, e.target.value) })
                      }
                    />
                  </td>
                )}
                {showLocal && (
                  <td>
                    <input
                      type="text"
                      list="reins-models"
                      aria-label={`Local ${tier} model`}
                      value={choice.localModels[tier]}
                      placeholder="e.g. qwen3.5:9b"
                      spellCheck={false}
                      onChange={(e) =>
                        setChoice({ ...choice, localModels: withModel(choice.localModels, tier, e.target.value) })
                      }
                    />
                  </td>
                )}
                <td className="muted">{why}</td>
              </tr>
            ))}
          </tbody>
        </table>

        <datalist id="reins-models">
          {availableModels.map((model) => (
            <option key={model} value={model} />
          ))}
        </datalist>

        {engine !== 'mock' && sameVendor(models.worker, models.verifier) && (
          <div className="note">
            The verifier is the same vendor as the worker ({vendorOf(models.worker)}) — a confident error survives
            checking by the model that made it. Pick the verifier from another vendor.
          </div>
        )}

        <p className="muted" style={{ marginBottom: 0 }}>
          {availableModels.length > 0
            ? `${availableModels.length} models are reachable from the configured providers — pick one, or type an id.`
            : engine === 'local'
              ? 'No model list yet: the local endpoint did not answer its /models route. Type an id, or check the URL and that the server is running.'
              : choice.apiKey.trim() === ''
                ? 'No model list yet: add an OpenRouter key on the Brain card to pick from its models, or type an id.'
                : 'No model list yet: the configured providers did not answer their model list. Type an id.'}
        </p>
      </div>
    </>
  )
}
