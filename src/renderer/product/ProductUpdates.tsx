import React, { useEffect } from 'react'
import type { ReleaseList, UpdateDownload, UpdateProgress, UpdateState } from '../../main/updates'
import { formatBytes } from '../../main/updates'
import { compareVersions } from '../../shared/version'

interface Props {
  version: string
  update: UpdateState | null
  releases: ReleaseList | null
  checking: boolean
  onCheck: () => void
  download: UpdateDownload | null
  downloading: boolean
  progress: UpdateProgress | null
  onDownload: () => void
  onOpenRelease: (url?: string) => void
  onClose: () => void
}

function formatDate(iso: string): string {
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) return ''
  try {
    return date.toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' })
  } catch {
    return ''
  }
}

function cleanNotes(body: string): string {
  return body
    .split('\n')
    .map((line) =>
      line
        .replace(/`/g, '')
        .replace(/\*\*/g, '')
        .replace(/^#+\s*/, '')
        .trimEnd()
    )
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
}

function statusOf(update: UpdateState | null, checking: boolean): { label: string; tone: '' | 'ok' | 'warn' } {
  if (update === null) return { label: checking ? 'Checking…' : 'Not checked', tone: '' }
  if (update.state === 'available') return { label: 'Update available', tone: 'ok' }
  if (update.state === 'current') return { label: 'Up to date', tone: 'ok' }
  if (update.state === 'dev') return { label: 'Development build', tone: '' }
  return { label: 'Check failed', tone: 'warn' }
}

function releaseStatus(version: string, currentVersion: string): { newer: boolean; current: boolean } {
  const comparison = currentVersion === '' ? null : compareVersions(version, currentVersion)
  return { newer: comparison !== null && comparison > 0, current: version === currentVersion }
}

/**
 * Product mode's Updates panel: your version, the newest release and one-click
 * installer, and the release history with notes so old and new builds are
 * distinguishable. The installer still does the replacing.
 */
export function ProductUpdates({
  version,
  update,
  releases,
  checking,
  onCheck,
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

  const status = statusOf(update, checking)
  const currentVersion = version || update?.current || releases?.current || ''
  const history = releases?.releases ?? []
  const newest = history[0]

  const statusText =
    update === null
      ? checking
        ? 'Checking GitHub for the newest release…'
        : 'Updates have not been checked yet.'
      : update.state === 'available'
        ? `Version ${update.latest} is available — you have ${update.current}.`
        : update.state === 'current'
          ? `You’re on the latest version (${update.latest ?? update.current}).`
          : update.state === 'dev'
            ? 'Built from source — the update check and installer download run on packaged builds.'
            : `Couldn’t check for updates: ${update.detail ?? 'unknown reason'}.`

  const percent =
    progress !== null && progress.total > 0
      ? Math.min(100, Math.max(0, Math.round((progress.received / progress.total) * 100)))
      : 0

  return (
    <div
      className="modal-backdrop"
      role="presentation"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose()
      }}
    >
      <div className="settings-panel updates-panel" role="dialog" aria-modal="true" aria-labelledby="product-updates-title">
        <div className="settings-head">
          <h1 id="product-updates-title">Updates</h1>
          <button className="ghost" onClick={onClose}>
            Done
          </button>
        </div>

        <div className="card updates-status-card">
          <div className="updates-status-row">
            <span className={`pill ${status.tone}`}>{status.label}</span>
            <span className="muted">
              You have Reins <span className="mono">{currentVersion || '—'}</span>
            </span>
            <button
              className="ghost updates-check-btn"
              disabled={checking || downloading}
              onClick={onCheck}
            >
              {checking ? 'Checking…' : 'Check for updates'}
            </button>
          </div>

          <p className="muted updates-status-text">{statusText}</p>

          {downloading && (
            <div className="update-progress">
              <div className="update-progress-head">
                <span>Downloading {progress?.name ?? 'the installer'}</span>
                <span className="mono">
                  {formatBytes(progress?.received ?? 0)}
                  {progress !== null && progress.total > 0 ? ` of ${formatBytes(progress.total)}` : ''}
                </span>
              </div>
              {progress !== null && progress.total > 0 && (
                <div
                  className="progress-track"
                  role="progressbar"
                  aria-valuemin={0}
                  aria-valuemax={100}
                  aria-valuenow={percent}
                >
                  <div className="progress-fill" style={{ width: `${percent}%` }} />
                </div>
              )}
            </div>
          )}

          {!downloading && download !== null && (
            <div className="note" style={{ marginTop: 14 }}>
              {download.ok
                ? download.detail
                  ? `Downloaded ${download.name ?? 'the installer'} — ${download.detail}.`
                  : `Downloaded ${download.name ?? 'the installer'} and opened it — the installer still does the replacing.`
                : `The update download failed: ${download.detail ?? 'unknown reason'}.`}
            </div>
          )}

          <div className="row" style={{ marginTop: 14 }}>
            {update?.state === 'available' && !downloading && download === null && (
              <button className="primary" onClick={onDownload}>
                Download and open installer
              </button>
            )}
            {update?.state === 'available' && !downloading && download !== null && !download.ok && (
              <button className="primary" onClick={onDownload}>
                Try again
              </button>
            )}
            <button className="ghost" onClick={() => onOpenRelease(update?.url ?? newest?.url)}>
              Open release on GitHub
            </button>
          </div>

          <p className="muted updates-footnote">
            The installer still does the replacing — Reins never overwrites itself. Unsigned builds may show
            SmartScreen or Gatekeeper warnings.
          </p>
        </div>

        <h2>Release history</h2>
        {releases === null ? (
          <p className="muted">Loading releases…</p>
        ) : history.length === 0 ? (
          <p className="muted">
            {releases.detail ? `Couldn’t load release history: ${releases.detail}.` : 'No releases listed yet.'}
          </p>
        ) : (
          <>
            {newest !== undefined && (
              <section className="update-release-card" aria-label={`Newest release ${newest.version}`}>
                <div className="update-release-head">
                  <span className="update-release-version">Reins v{newest.version}</span>
                  {newest.publishedAt !== '' && (
                    <span className="update-release-date">{formatDate(newest.publishedAt)}</span>
                  )}
                  {releaseStatus(newest.version, currentVersion).newer && (
                    <span className="pill ok">new</span>
                  )}
                  {releaseStatus(newest.version, currentVersion).current && (
                    <span className="pill">you have this</span>
                  )}
                </div>
                {cleanNotes(newest.notes) !== '' ? (
                  <div className="update-release-notes">{cleanNotes(newest.notes)}</div>
                ) : (
                  <p className="muted" style={{ marginBottom: 0 }}>
                    No release notes.
                  </p>
                )}
                <div className="row" style={{ marginTop: 12 }}>
                  {releaseStatus(newest.version, currentVersion).newer &&
                    update?.state === 'available' &&
                    !downloading &&
                    download === null && (
                      <button className="ghost" onClick={onDownload}>
                        Download and open
                      </button>
                    )}
                  <button className="ghost" onClick={() => onOpenRelease(newest.url)}>
                    Open on GitHub
                  </button>
                </div>
              </section>
            )}

            {history.length > 1 && (
              <div className="updates-list">
                {history.slice(1).map((release) => {
                  const state = releaseStatus(release.version, currentVersion)
                  const notes = cleanNotes(release.notes)
                  return (
                    <details key={release.version} className="product-details update-release">
                      <summary>
                        <span className="mono">v{release.version}</span>
                        {release.publishedAt !== '' && (
                          <span className="muted"> · {formatDate(release.publishedAt)}</span>
                        )}
                        {state.newer && (
                          <>
                            {' '}
                            <span className="pill ok">new</span>
                          </>
                        )}
                        {state.current && (
                          <>
                            {' '}
                            <span className="pill">you have this</span>
                          </>
                        )}
                      </summary>
                      <div className="details-body">
                        {notes !== '' ? (
                          <div className="update-release-notes">{notes}</div>
                        ) : (
                          <p className="muted">No release notes.</p>
                        )}
                        <div className="row" style={{ marginTop: 10 }}>
                          <button className="ghost" onClick={() => onOpenRelease(release.url)}>
                            Open on GitHub
                          </button>
                        </div>
                      </div>
                    </details>
                  )
                })}
              </div>
            )}
          </>
        )}
      </div>
    </div>
  )
}
