/**
 * A 32-bit FNV-1a hash, rendered as hex.
 *
 * Deliberately not a cryptographic digest: its only job is to detect that the
 * prompt prefix changed between two steps. It has to be synchronous and behave
 * identically in the Electron renderer and in plain Node, which rules out
 * `crypto.subtle` (async, DOM) and `node:crypto` (absent from the renderer).
 */
export function fnv1a(input: string): string {
  let hash = 0x811c9dc5
  for (let i = 0; i < input.length; i += 1) {
    hash ^= input.charCodeAt(i)
    // hash *= 16777619, kept in 32-bit range without overflowing the float.
    hash = (hash + ((hash << 1) + (hash << 4) + (hash << 7) + (hash << 8) + (hash << 24))) >>> 0
  }
  return hash.toString(16).padStart(8, '0')
}

/** Stable stringify: key order must not affect the hash. */
export function stableStringify(value: unknown): string {
  if (value === null || typeof value !== 'object') return JSON.stringify(value) ?? 'null'
  if (Array.isArray(value)) {
    return `[${value.map((v) => stableStringify(v)).join(',')}]`
  }
  const entries = Object.entries(value as Record<string, unknown>)
  entries.sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
  return `{${entries.map(([k, v]) => `${JSON.stringify(k)}:${stableStringify(v)}`).join(',')}}`
}
