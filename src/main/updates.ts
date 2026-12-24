import { compareVersions, formatVersion, parseVersion } from '../shared/version'

/**
 * The update check.
 *
 * Every release is versioned: its tag is `v<major>.<minor>.<patch>` and the
 * app knows the version it was built as (CI stamps it into package.json
 * before packaging). "Is there an update" compares the newest release's
 * version with this build's — no separate manifest and nothing to bump by
 * hand. Each release keeps its own tag and installer names, so an older
 * version stays distinguishable and downloadable.
 *
 * This is a check and a hand-off: one click asks the latest release for its
 * assets, downloads the installer for this platform and architecture into
 * Downloads, and opens it with the system when it arrives. Installing over the
 * running app is still the platform installer's job; electron-updater is the
 * upgrade if that should be one click and a restart instead.
 */
export interface UpdateState {
  /** 'dev' is a build from source; 'unknown' is a check that failed or could not be read. */
  state: 'current' | 'available' | 'dev' | 'unknown'
  /** The version this build is (from the packaged app). */
  current: string
  /** The newest release's version, when the release names one. */
  latest?: string
  /** The release page, when the check reached it. */
  url?: string
  /** Why the check failed, when it did. */
  detail?: string
}

/** The version a GitHub release names in its tag: `v0.1.63` → `0.1.63`. */
export function parseReleaseVersion(json: Record<string, unknown>): string | null {
  const tag = typeof json['tag_name'] === 'string' ? json['tag_name'] : ''
  const parsed = parseVersion(tag)
  return parsed === null ? null : formatVersion(parsed)
}

/** Compare the newest release's version with the one this build is. */
export function updateState(current: string, latest: string | null): UpdateState {
  if (current === 'dev') return { state: 'dev', current }
  if (latest === null) return { state: 'unknown', current, detail: 'the latest release names no version' }
  const comparison = compareVersions(latest, current)
  if (comparison === null) {
    return {
      state: 'unknown',
      current,
      detail: `could not compare this build (${current}) with the release (${latest})`
    }
  }
  if (comparison > 0) return { state: 'available', current, latest }
  return { state: 'current', current, latest }
}

/** One published release as the Updates panel lists it. */
export interface ReleaseNote {
  version: string
  name: string
  notes: string
  url: string
  publishedAt: string
}

/** The newest releases for the Updates panel, newest version first; detail explains a failed fetch. */
export interface ReleaseList {
  current: string
  releases: ReleaseNote[]
  detail?: string
}

/**
 * Read GitHub's releases list into the versioned releases the app shows.
 *
 * Drafts, prereleases and anything whose tag is not a semantic version (such
 * as the retired rolling `latest` release) are skipped; the rest are sorted by
 * version, newest first — never by the order GitHub happens to return.
 */
export function parseReleaseList(json: unknown, limit = 10): ReleaseNote[] {
  if (!Array.isArray(json)) return []
  const out: ReleaseNote[] = []
  for (const item of json) {
    if (item === null || typeof item !== 'object') continue
    const record = item as Record<string, unknown>
    if (record['draft'] === true || record['prerelease'] === true) continue
    const version = parseReleaseVersion(record)
    if (version === null) continue
    const url = typeof record['html_url'] === 'string' ? record['html_url'] : ''
    if (url === '') continue
    const name = typeof record['name'] === 'string' && record['name'].trim() !== '' ? record['name'].trim() : `Reins v${version}`
    out.push({
      version,
      name,
      notes: typeof record['body'] === 'string' ? record['body'] : '',
      url,
      publishedAt: typeof record['published_at'] === 'string' ? record['published_at'] : ''
    })
  }
  out.sort((a, b) => (compareVersions(b.version, a.version) ?? 0))
  return out.slice(0, Math.max(1, Math.trunc(limit)))
}

/** One downloadable file on a release: its name, its URL on GitHub, and its size when known. */
export interface ReleaseAsset {
  name: string
  url: string
  size?: number
}

/** A finished download: where the installer landed and whether the system opened it, or why not. */
export interface UpdateDownload {
  ok: boolean
  /** The installer's file name, when one was chosen and downloaded. */
  name?: string
  /** Where the installer was saved — in the Downloads folder. */
  path?: string
  /** Bytes received. */
  bytes?: number
  /** Why the download failed, or why the system did not open the file. */
  detail?: string
}

/** How far a download has got: the installer's name, the bytes received, and the total when known. */
export interface UpdateProgress {
  name: string
  received: number
  total: number
}

/** The assets a release lists: the files the release carries, as GitHub's release JSON names them. */
export function parseReleaseAssets(json: Record<string, unknown>): ReleaseAsset[] {
  const list = json['assets']
  if (!Array.isArray(list)) return []
  const assets: ReleaseAsset[] = []
  for (const item of list) {
    if (!item || typeof item !== 'object') continue
    const entry = item as Record<string, unknown>
    const name = typeof entry['name'] === 'string' ? entry['name'] : ''
    const url = typeof entry['browser_download_url'] === 'string' ? entry['browser_download_url'] : ''
    const size = typeof entry['size'] === 'number' ? entry['size'] : undefined
    if (name !== '' && url !== '') assets.push({ name, url, size })
  }
  return assets
}

/**
 * The installer to download for a platform and architecture: the `.exe` on
 * Windows, the `.dmg` built for this Mac's architecture on macOS, and the
 * `.AppImage` on Linux. Null when the release carries none of them.
 */
export function pickAsset(assets: ReleaseAsset[], platform: string, arch: string): ReleaseAsset | null {
  // A release may still carry files from before the rename; the Reins-named
  // ones are the build this app is. Only if none exist do we fall back to
  // whatever installer the release has.
  const renamed = assets.filter((asset) => asset.name.toLowerCase().startsWith('reins-'))
  const pool = renamed.length > 0 ? renamed : assets
  if (platform === 'win32') {
    return pool.find((asset) => asset.name.toLowerCase().endsWith('.exe')) ?? null
  }
  if (platform === 'darwin') {
    const want = arch === 'arm64' ? 'arm64' : 'x64'
    return (
      pool.find((asset) => {
        const name = asset.name.toLowerCase()
        return name.endsWith('.dmg') && name.includes(want)
      }) ?? null
    )
  }
  return pool.find((asset) => asset.name.toLowerCase().endsWith('.appimage')) ?? null
}

/** A byte count as a short line: "512 B", "431 KB", "45.2 MB", "1.20 GB". */
export function formatBytes(value: number): string {
  if (!Number.isFinite(value) || value < 0) return '0 B'
  if (value < 1024) return `${Math.round(value)} B`
  if (value < 1024 * 1024) return `${(value / 1024).toFixed(0)} KB`
  if (value < 1024 * 1024 * 1024) return `${(value / (1024 * 1024)).toFixed(1)} MB`
  return `${(value / (1024 * 1024 * 1024)).toFixed(2)} GB`
}
