import React, { useEffect } from 'react'
import type { BrainChoice } from '../../product/brain'
import type { DesktopId, ExecutorCapability } from '../../shared/types'
import type { UpdateDownload, UpdateProgress, UpdateState } from '../../main/updates'
import { BrainCard, RoutingCard } from './BrainControls'
import { DesktopAccess } from './DesktopAccess'
import { UpdateLine } from './UpdateNotice'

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
  download: UpdateDownload | null
  downloading: boolean
  progress: UpdateProgress | null
  onDownload: () => void
  onOpenRelease: () => void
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
  download,
  downloading,
  progress,
  onDownload,
  onOpenRelease,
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
          {update === null ? (
            <p className="muted" style={{ marginBottom: 0 }}>
              Checking for updates…
            </p>
          ) : (
            <p className="muted" style={{ marginBottom: 0 }}>
              <UpdateLine
                update={update}
                download={download}
                downloading={downloading}
                progress={progress}
                onDownload={onDownload}
                onOpenRelease={onOpenRelease}
              />
            </p>
          )}
        </div>
      </div>
    </div>
  )
}
