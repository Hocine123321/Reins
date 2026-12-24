/**
 * The update check.
 *
 * The rolling release holds the newest build under the tag `latest`, and its
 * notes say which commit it was built from. The app knows the commit it was
 * built from — the build stamps it in — so "is there an update" is a string
 * comparison: no version numbers to bump, no lockfile to keep in step.
 *
 * This is a check and a hand-off: one click asks the release for its assets,
 * downloads the installer for this platform and architecture into Downloads,
 * and opens it with the system when it arrives. Installing over the running
 * app is still the platform installer's job; electron-updater is the upgrade
 * if that should be one click and a restart instead.
 */
export interface UpdateState {
  /** 'dev' is a build without a commit (run from source); 'unknown' is a check that failed. */
  state: 'current' | 'available' | 'dev' | 'unknown'
  /** The commit this build was made from. */
  current: string
  /** The commit the release was built from, when the release named one. */
  latest?: string
  /** The release page, when the check reached it. */
  url?: string
  /** Why the check failed, when it did. */
  detail?: string
}

/** The commit a release's notes name: "Built from `<sha>` on `<branch>`." */
const BUILT_FROM = /Built from\s+`([0-9a-f]{7,40})`/i

export function parseReleaseSha(body: string): string | null {
  const match = BUILT_FROM.exec(body)
  return match?.[1] ?? null
}

/** Compare the commit a release was built from with the one this build was made from. */
export function updateState(current: string, latest: string | null): UpdateState {
  if (current === 'dev') return { state: 'dev', current }
  if (latest === null) return { state: 'unknown', current, detail: 'the release notes name no build' }
  if (latest === current || latest.startsWith(current) || current.startsWith(latest)) {
    return { state: 'current', current, latest }
  }
  return { state: 'available', current, latest }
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
  // The rolling release may still carry files from before the rename; the
  // Reins-named ones are the build this app is. Only if none exist do we fall
  // back to whatever installer the release has.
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
