import React from 'react'
import type { DesktopId, ExecutorCapability } from '../../shared/types'

interface Props {
  desktop: DesktopId
  setDesktop: (value: DesktopId) => void
  capability: ExecutorCapability | null
  onRecheck: () => void
  /** True while a run is going: the picker is locked. */
  running?: boolean
  /** Opens the macOS privacy panes — present when the window can open them. */
  onOpenPrivacy?: (kind: 'accessibility' | 'screen-recording') => void
}

const DESKTOPS: { id: DesktopId; label: string }[] = [
  { id: 'fixture', label: 'Fixture desktop' },
  { id: 'x11', label: 'Linux X11 desktop' },
  { id: 'wayland', label: 'Wayland desktop (portal)' },
  { id: 'windows', label: 'Windows desktop' },
  { id: 'macos', label: 'macOS desktop' }
]

/** The desktop's name in a sentence: "the X11 backend", "the macOS backend". */
export function desktopShort(desktop: DesktopId): string {
  if (desktop === 'fixture') return 'fixture'
  if (desktop === 'wayland') return 'Wayland'
  if (desktop === 'windows') return 'Windows'
  if (desktop === 'macos') return 'macOS'
  return 'X11'
}

/** The desktop's name in the sidebar: "X11 desktop", "Windows desktop". */
export function desktopLabel(desktop: DesktopId): string {
  if (desktop === 'fixture') return 'fixture desktop'
  if (desktop === 'wayland') return 'Wayland desktop'
  if (desktop === 'windows') return 'Windows desktop'
  if (desktop === 'macos') return 'macOS desktop'
  return 'X11 desktop'
}

/**
 * The Desktop card: which desktop drives the suite, and what it needs.
 *
 * Shared by the Run tab and the first-run screen so the two cannot drift
 * apart. A real desktop shows its capability report before it will start —
 * capture tool, input tool, display or session, and the macOS permissions —
 * and refuses with a plain-language reason when a prerequisite is missing.
 */
export function DesktopPicker({
  desktop,
  setDesktop,
  capability,
  onRecheck,
  running = false,
  onOpenPrivacy
}: Props): React.ReactElement {
  const name = desktopShort(desktop)
  const missing = (label: string): boolean =>
    desktop === 'macos' && capability !== null && capability.checks.some((c) => c.label === label && !c.ok)

  return (
    <>
      <h2>Desktop</h2>
      <div className="card">
        <div className="row" style={{ marginBottom: 12 }}>
          {DESKTOPS.map((entry) => (
            <button
              key={entry.id}
              className={desktop === entry.id ? 'primary' : 'ghost'}
              disabled={running}
              onClick={() => setDesktop(entry.id)}
            >
              {entry.label}
            </button>
          ))}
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
            Checking the {name} backend…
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

            {onOpenPrivacy &&
              desktop === 'macos' &&
              (missing('Accessibility') || missing('Screen Recording')) && (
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
      </div>
    </>
  )
}
