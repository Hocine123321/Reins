import React from 'react'
import type { UpdateDownload, UpdateProgress, UpdateState } from '../../main/updates'
import { formatBytes } from '../../main/updates'

interface Props {
  update: UpdateState
  download: UpdateDownload | null
  downloading: boolean
  progress: UpdateProgress | null
  /** Ask the release for its assets, download this platform's installer, open it. */
  onDownload: () => void
  onOpenRelease: () => void
}

/**
 * The update notice, in one line: where the build stands, and one click to
 * download the installer for this platform and open it. While it downloads
 * the line shows the bytes that have arrived; a failed download says why in
 * the same line and leaves the release page one click away. The installer
 * still does the replacing.
 */
export function UpdateLine({
  update,
  download,
  downloading,
  progress,
  onDownload,
  onOpenRelease
}: Props): React.ReactElement {
  if (downloading) {
    const name = progress?.name ?? 'the installer'
    const arrived = formatBytes(progress?.received ?? 0)
    const total = progress !== null && progress.total > 0 ? ` of ${formatBytes(progress.total)}` : ''
    return (
      <>
        Downloading {name} — {arrived}
        {total} received
      </>
    )
  }
  if (download !== null) {
    if (download.ok) {
      return (
        <>
          {download.detail
            ? `Downloaded ${download.name ?? 'the installer'} — ${download.detail}.`
            : `Downloaded ${download.name ?? 'the installer'} and opened it — the installer still does the replacing.`}{' '}
          <button className="ghost" onClick={onOpenRelease}>
            release page
          </button>
        </>
      )
    }
    return (
      <>
        The update download failed: {download.detail ?? 'unknown reason'} —{' '}
        <button className="ghost" onClick={onDownload}>
          try again
        </button>{' '}
        or{' '}
        <button className="ghost" onClick={onOpenRelease}>
          open the release page
        </button>
      </>
    )
  }
  if (update.state === 'available') {
    return (
      <>
        A newer build is on the release page (<span className="mono">{update.latest?.slice(0, 7)}</span>) —{' '}
        <button className="ghost" onClick={onDownload}>
          download and open
        </button>{' '}
        or{' '}
        <button className="ghost" onClick={onOpenRelease}>
          open the release page
        </button>
      </>
    )
  }
  if (update.state === 'dev') {
    return <>Built from source — the update check runs on packaged builds.</>
  }
  if (update.state === 'unknown') {
    return <>The update check did not answer: {update.detail ?? 'unknown reason'}.</>
  }
  return <>This is the latest build ({update.current.slice(0, 7)}).</>
}
