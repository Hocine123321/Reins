import React from 'react'
import type { DesktopId, ExecutorCapability } from '../../shared/types'
import { desktopLabel } from './DesktopPicker'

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
      <h2>Desktop access</h2>
      <div className="card">
        <div className="row" style={{ marginBottom: 12 }}>
          <span className="pill">{name}</span>
          <button className="ghost" onClick={onRecheck}>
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
            )}

            {capability.problems.length > 0 ? (
              <div className="note">
                Reins can&apos;t control this desktop yet:
                <ul className="tight">
                  {capability.problems.map((problem) => (
                    <li key={problem}>{problem}</li>
                  ))}
                </ul>
              </div>
            ) : (
              <p className="muted" style={{ marginBottom: 0 }}>
                {hint}
              </p>
            )}

            {desktop === 'macos' && (missing('Accessibility') || missing('Screen Recording')) && (
              <div className="row" style={{ marginTop: 10 }}>
                {missing('Accessibility') && (
                  <button className="ghost" onClick={() => onOpenPrivacy('accessibility')}>
                    Open Accessibility settings
                  </button>
                )}
                {missing('Screen Recording') && (
                  <button className="ghost" onClick={() => onOpenPrivacy('screen-recording')}>
                    Open Screen Recording settings
                  </button>
                )}
              </div>
            )}
          </>
        )}

        {capability !== null && ready && (
          <p className="muted" style={{ marginBottom: 0, fontSize: 12 }}>
            Reins is ready to use this desktop.
          </p>
        )}
      </div>
    </>
  )
}
