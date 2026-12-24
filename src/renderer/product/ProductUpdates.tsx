import React from 'react'
import type { ReleaseList, UpdateDownload, UpdateProgress, UpdateState } from '../../main/updates'
import { formatBytes } from '../../main/updates'
import { compareVersions } from '../../shared/version'
import { Dialog } from '../ui/Dialog'
import { Icon, type IconName } from '../ui/Icon'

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

function statusOf(
  update: UpdateState | null,
  checking: boolean
): { label: string; tone: '' | 'ok' | 'warn'; icon: IconName } {
  if (update === null) return { label: checking ? 'Checking…' : 'Not checked', tone: '', icon: 'refresh' }
  if (update.state === 'available') return { label: 'Update available', tone: 'ok', icon: 'updates' }
  if (update.state === 'current') return { label: 'Up to date', tone: 'ok', icon: 'check_circle' }
  if (update.state === 'dev') return { label: 'Development build', tone: '', icon: 'science' }
  return { label: 'Check failed', tone: 'warn', icon: 'error' }
}

function releaseStatus(version: string, currentVersion: string): { newer: boolean; current: boolean } {
  const comparison = currentVersion === '' ? null : compareVersions(version, currentVersion)
  return { newer: comparison !== null && comparison > 0, current: version === currentVersion }
}

/**
 * Product mode's Updates dialog: your version, the newest release and one-click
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
    <Dialog title="Updates" icon="updates" onClose={onClose} className="updates-dialog">
      <div className="card updates-status-card">
        <div className="updates-status-row">
          <span className={`pill ${status.tone}`}>
            <Icon name={status.icon} size={16} />
            {status.label}
          </span>
          <span className="muted">
            You have Reins <span className="mono">{currentVersion || '—'}</span>
          </span>
          <button
            className="tonal-button updates-check-btn"
            disabled={checking || downloading}
            onClick={onCheck}
          >
            <Icon name="refresh" size={18} />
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
          <div className={`banner ${download.ok ? 'success' : 'error'}`} style={{ marginTop: 14 }}>
            <Icon name={download.ok ? 'check_circle' : 'error'} size={20} />
            <span>
              {download.ok
                ? download.detail
                  ? `Downloaded ${download.name ?? 'the installer'} — ${download.detail}.`
                  : `Downloaded ${download.name ?? 'the installer'} and opened it — the installer still does the replacing.`
                : `The update download failed: ${download.detail ?? 'unknown reason'}.`}
            </span>
          </div>
        )}

        <div className="row" style={{ marginTop: 14 }}>
          {update?.state === 'available' && !downloading && download === null && (
            <button className="filled-button" onClick={onDownload}>
              <Icon name="download" size={18} />
              Download and open installer
            </button>
          )}
          {update?.state === 'available' && !downloading && download !== null && !download.ok && (
            <button className="filled-button" onClick={onDownload}>
              <Icon name="refresh" size={18} />
              Try again
            </button>
          )}
          <button className="outlined-button" onClick={() => onOpenRelease(update?.url ?? newest?.url)}>
            <Icon name="open_in_new" size={18} />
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
                  <span className="pill ok">
                    <Icon name="updates" size={14} />
                    new
                  </span>
                )}
                {releaseStatus(newest.version, currentVersion).current && (
                  <span className="pill">
                    <Icon name="check_circle" size={14} />
                    you have this
                  </span>
                )}
              </div>
              {cleanNotes(newest.notes) !== '' ? (
                <div className="update-release-notes">{cleanNotes(newest.notes)}</div>
              ) : (
                <p className="muted">No release notes.</p>
              )}
              <div className="row" style={{ marginTop: 12 }}>
                {releaseStatus(newest.version, currentVersion).newer &&
                  update?.state === 'available' &&
                  !downloading &&
                  download === null && (
                    <button className="tonal-button" onClick={onDownload}>
                      <Icon name="download" size={18} />
                      Download and open
                    </button>
                  )}
                <button className="outlined-button" onClick={() => onOpenRelease(newest.url)}>
                  <Icon name="open_in_new" size={18} />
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
                        <span className="pill ok">
                          <Icon name="updates" size={14} />
                          new
                        </span>
                      )}
                      {state.current && (
                        <span className="pill">
                          <Icon name="check_circle" size={14} />
                          you have this
                        </span>
                      )}
                    </summary>
                    <div className="details-body">
                      {notes !== '' ? (
                        <div className="update-release-notes">{notes}</div>
                      ) : (
                        <p className="muted">No release notes.</p>
                      )}
                      <div className="row" style={{ marginTop: 10 }}>
                        <button className="outlined-button" onClick={() => onOpenRelease(release.url)}>
                          <Icon name="open_in_new" size={18} />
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
    </Dialog>
  )
}
