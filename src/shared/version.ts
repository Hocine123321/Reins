/**
 * Release versions.
 *
 * A release is identified by a semantic version, major.minor.patch. The major
 * and minor come from package.json's `version`; CI fills the patch with the
 * workflow run number, so every published build has its own version and two
 * installers never share a file name. Comparisons are numeric per part —
 * 0.1.10 is newer than 0.1.9, which a string compare would get wrong.
 */
export interface Version {
  major: number
  minor: number
  patch: number
}

const VERSION_TEXT = /^v?(\d+)\.(\d+)\.(\d+)$/

/** Read a version, with or without a leading `v` (a release tag carries one). */
export function parseVersion(text: string): Version | null {
  const match = VERSION_TEXT.exec(text.trim())
  if (match === null) return null
  const major = Number(match[1])
  const minor = Number(match[2])
  const patch = Number(match[3])
  if (!Number.isSafeInteger(major) || !Number.isSafeInteger(minor) || !Number.isSafeInteger(patch)) {
    return null
  }
  return { major, minor, patch }
}

export function formatVersion(version: Version): string {
  return `${version.major}.${version.minor}.${version.patch}`
}

/**
 * Negative when `a` is older than `b`, zero when they are the same, positive
 * when `a` is newer. Null when either string is not a version.
 */
export function compareVersions(a: string, b: string): number | null {
  const left = parseVersion(a)
  const right = parseVersion(b)
  if (left === null || right === null) return null
  if (left.major !== right.major) return left.major - right.major
  if (left.minor !== right.minor) return left.minor - right.minor
  return left.patch - right.patch
}

/**
 * The version a CI build carries: the major and minor from the base version
 * in package.json, and the build number as the patch. A base patch above the
 * build number is kept, so a build's version never moves backwards.
 */
export function buildVersion(base: string, buildNumber: number): string {
  const parsed = parseVersion(base)
  if (parsed === null) throw new Error(`package.json version is not a version: ${base}`)
  if (!Number.isSafeInteger(buildNumber) || buildNumber < 0) {
    throw new Error(`build number is not a whole number: ${buildNumber}`)
  }
  return formatVersion({
    major: parsed.major,
    minor: parsed.minor,
    patch: Math.max(parsed.patch, buildNumber)
  })
}
