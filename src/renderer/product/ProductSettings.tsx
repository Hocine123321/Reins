import React from 'react'
import type { BrainChoice } from '../../product/brain'
import type { ThemeSource } from '../../product/settings'
import type { DesktopId, ExecutorCapability } from '../../shared/types'
import type { UpdateState } from '../../main/updates'
import { BrainCard, RoutingCard } from './BrainControls'
import { DesktopAccess } from './DesktopAccess'
import { Dialog } from '../ui/Dialog'
import { Icon, type IconName } from '../ui/Icon'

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
  theme: ThemeSource
  onThemeChange: (source: ThemeSource) => void
  onOpenUpdates: () => void
  onClose: () => void
}

const THEMES: { source: ThemeSource; label: string; icon: IconName }[] = [
  { source: 'system', label: 'System', icon: 'brightness_auto' },
  { source: 'light', label: 'Light', icon: 'light_mode' },
  { source: 'dark', label: 'Dark', icon: 'dark_mode' }
]

/** Product mode's settings dialog: appearance, brain, models, desktop access, about. */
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
  theme,
  onThemeChange,
  onOpenUpdates,
  onClose
}: Props): React.ReactElement {
  return (
    <Dialog title="Settings" icon="settings" onClose={onClose} className="settings-dialog">
      <h2 className="settings-section-title">
        <Icon name="brightness_auto" size={18} />
        Appearance
      </h2>
      <div className="card settings-card">
        <div className="segmented" role="group" aria-label="Theme">
          {THEMES.map((option) => (
            <button
              key={option.source}
              className={theme === option.source ? 'active' : ''}
              aria-pressed={theme === option.source}
              onClick={() => onThemeChange(option.source)}
            >
              <Icon name={option.icon} size={18} />
              {option.label}
            </button>
          ))}
        </div>
        <p className="muted" style={{ margin: '12px 0 0', fontSize: 12.5 }}>
          Follow your system, or keep Reins light or dark. Your choice is remembered.
        </p>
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

      <details className="accordion">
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

      <h2>About</h2>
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
        <button className="tonal-button" onClick={onOpenUpdates}>
          <Icon name="updates" size={18} />
          Open updates
        </button>
      </div>
    </Dialog>
  )
}
