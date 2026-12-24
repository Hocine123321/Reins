import React, { useEffect } from 'react'
import type { BrainChoice } from '../../product/brain'
import type { DesktopId, ExecutorCapability } from '../../shared/types'
import type { UpdateState } from '../../main/updates'
import { BrainCard, RoutingCard } from './BrainControls'
import { DesktopAccess } from './DesktopAccess'

interface Props {
  choice: BrainChoice
  setChoice: (value: BrainChoice) => void
  availableModels: string[]
  keyStored: boolean
  desktop: DesktopId
  capability: ExecutorCapability | null
  onRecheck: () => void
  onOpenPrivacy: (kind: 'accessibility' | 'screen-recording') => void
  version: string
  update: UpdateState | null
  onOpenUpdates: () => void
  onClose: () => void
}

/** Product mode's settings panel: brain, models, desktop access, updates. */
export function ProductSettingsPanel({
  choice,
  setChoice,
  availableModels,
  keyStored,
  desktop,
  capability,
  onRecheck,
  onOpenPrivacy,
  version,
  update,
  onOpenUpdates,
  onClose
}: Props): React.ReactElement {
  useEffect(() => {
    const onKey = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])

  return (
    <div
      className="modal-backdrop"
      role="presentation"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose()
      }}
    >
      <div className="settings-panel" role="dialog" aria-modal="true" aria-labelledby="product-settings-title">
        <div className="settings-head">
          <h1 id="product-settings-title">Settings</h1>
          <button className="ghost" onClick={onClose}>
            Done
          </button>
        </div>

        <BrainCard
          engine={choice.engine}
          setEngine={(value) => {
            if (value !== 'mock') setChoice({ ...choice, engine: value })
          }}
          choice={choice}
          setChoice={setChoice}
          allowMock={false}
          keyStorage="encrypted"
        />
        {choice.engine === 'openrouter' && (
          <p className="muted settings-key-note">
            {choice.apiKey.trim() === ''
              ? 'No OpenRouter key set yet.'
              : keyStored
                ? 'Your key is stored encrypted on this device.'
                : 'Your key is kept for this session only — the system keychain is unavailable.'}
          </p>
        )}

        <details className="product-details">
          <summary>Models &amp; routing</summary>
          <div className="details-body">
            <RoutingCard
              engine={choice.engine}
              choice={choice}
              setChoice={setChoice}
              availableModels={availableModels}
            />
          </div>
        </details>

        <DesktopAccess
          desktop={desktop}
          capability={capability}
          onRecheck={onRecheck}
          onOpenPrivacy={onOpenPrivacy}
        />

        <h2>About &amp; updates</h2>
        <div className="card">
          <p className="muted" style={{ marginTop: 0 }}>
            Reins version <span className="mono">{version || '—'}</span>
          </p>
          <p className="muted">
            {update === null
              ? 'Checking for updates…'
              : update.state === 'available'
                ? `Version ${update.latest} is available — you have ${update.current}.`
                : update.state === 'current'
                  ? `You’re on the latest version (${update.latest ?? update.current}).`
                  : update.state === 'dev'
                    ? 'Built from source — update checks run on packaged builds.'
                    : `Couldn’t check for updates: ${update.detail ?? 'unknown reason'}.`}
          </p>
          <button className="ghost" onClick={onOpenUpdates}>
            Open updates
          </button>
        </div>
      </div>
    </div>
  )
}
