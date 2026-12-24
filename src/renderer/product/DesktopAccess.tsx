import React from 'react'
import type { DesktopId, ExecutorCapability } from '../../shared/types'
import { desktopLabel } from './DesktopPicker'
import { Icon } from '../ui/Icon'

interface Props {
  desktop: DesktopId
  capability: ExecutorCapability | null
  onRecheck: () => void
  onOpenPrivacy: (kind: 'accessibility' | 'screen-recording') => void
}

/**
 * Product mode's desktop access check: the native desktop this machine has,
 * its capability report in plain words, and the macOS permission buttons.
 */
export function DesktopAccess({ desktop, capability, onRecheck, onOpenPrivacy }: Props): React.ReactElement {
  const name = desktopLabel(desktop)
  const missing = (label: string): boolean =>
    capability !== null && capability.checks.some((check) => check.label === label && !check.ok)
  const ready = capability !== null && capability.kind !== 'unavailable' && capability.problems.length === 0

  const hint =
    desktop === 'wayland'
      ? 'Frames come from the system screen-share dialog — accept it when Reins starts a task. Clicks and keys reach XWayland windows only.'
      : desktop === 'windows'
        ? 'Reins captures every monitor and sends clicks and keys to the signed-in desktop. A UAC prompt or an elevated window may ignore it.'
        : desktop === 'macos'
          ? 'Reins captures the main display and sends clicks and keys. Grant Accessibility and Screen Recording to Reins; you may need to reopen the app after granting.'
          : 'Reins captures this screen and clicks and types wherever focus is. Keep the target window in front.'

  return (
    <>
      <h2 className="settings-section-title">
        <Icon name="monitor" size={18} />
        Desktop access
      </h2>
      <div className="card">
        <div className="row" style={{ marginBottom: 12 }}>
          <span className="pill">{name}</span>
          <button className="outlined-button" onClick={onRecheck}>
            <Icon name="refresh" size={18} />
            Check again
          </button>
        </div>

        {capability === null ? (
          <p className="muted" style={{ margin: 0 }}>
            Checking access to your desktop…
          </p>
        ) : (
          <>
            {capability.checks.length > 0 && (
              <div>
                {capability.checks.map((check) => (
                  <div key={check.label} className={`details-check-row ${check.ok ? 'pass' : 'fail'}`}>
                    <Icon name={check.ok ? 'check_circle' : 'error'} size={18} />
                    <span>
                      <strong>{check.label}</strong>{' '}
                      <span className="muted">{check.detail}</span>
                    </span>
                  </div>
                ))}
              </div>
            )}

            {capability.problems.length > 0 ? (
              <div className="banner warn">
                <Icon name="warning" size={20} />
                <div>
                  Reins can&apos;t control this desktop yet:
                  <ul className="tight">
                    {capability.problems.map((problem) => (
                      <li key={problem}>{problem}</li>
                    ))}
                  </ul>
                </div>
              </div>
            ) : (
              <p className="muted" style={{ marginBottom: 0 }}>
                {hint}
              </p>
            )}

            {desktop === 'macos' && (missing('Accessibility') || missing('Screen Recording')) && (
              <div className="row" style={{ marginTop: 12 }}>
                {missing('Accessibility') && (
                  <button className="outlined-button" onClick={() => onOpenPrivacy('accessibility')}>
                    <Icon name="open_in_new" size={18} />
                    Accessibility settings
                  </button>
                )}
                {missing('Screen Recording') && (
                  <button className="outlined-button" onClick={() => onOpenPrivacy('screen-recording')}>
                    <Icon name="open_in_new" size={18} />
                    Screen Recording settings
                  </button>
                )}
              </div>
            )}
          </>
        )}

        {capability !== null && ready && (
          <p className="muted" style={{ marginBottom: 0, marginTop: 12, fontSize: 12 }}>
            Reins is ready to use this desktop.
          </p>
        )}
      </div>
    </>
  )
}
