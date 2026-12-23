/**
 * The update check.
 *
 * The rolling release holds the newest build under the tag `latest`, and its
 * notes say which commit it was built from. The app knows the commit it was
 * built from — the build stamps it in — so "is there an update" is a string
 * comparison: no version numbers to bump, no lockfile to keep in step.
 *
 * This is a check and a hand-off: the release page opens and the installer
 * is downloaded from it. Installing over the running app is the platform
 * installer's job; electron-updater is the upgrade if that should be one
 * click and a restart instead.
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
