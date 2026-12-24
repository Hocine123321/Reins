/**
 * The shared log core: a bounded in-memory ring of structured entries plus
 * sinks for whoever wants to stream them (the file writer and the windows).
 *
 * It imports nothing from Node, Electron or the DOM so the runtime, the
 * providers, the executors and the main process all write to the same bus.
 * Anything that looks like a secret (an API key, a password, an auth header)
 * is masked before it reaches a sink or the ring.
 */

export type LogLevel = 'debug' | 'info' | 'warn' | 'error'

export interface LogEntry {
  at: number
  level: LogLevel
  /** Which part of the app wrote the line: runtime, router, mission, realtests… */
  scope: string
  message: string
  data?: Record<string, unknown>
}

export type LogSink = (entry: LogEntry) => void

const MAX_ENTRIES = 2000
const MAX_STRING = 2000
const MAX_ARRAY = 50
const MAX_DEPTH = 4
const SECRET_KEY =
  /^(api[_-]?key|openrouter[_-]?key|local[_-]?key|key|secret|password|token|access[_-]?token|refresh[_-]?token|authorization|cookie)$/i

const entries: LogEntry[] = []
const sinks = new Set<LogSink>()

function sanitize(value: unknown, depth: number): unknown {
  if (value === null || value === undefined) return value
  if (typeof value === 'string') {
    return value.length > MAX_STRING ? `${value.slice(0, MAX_STRING)}…` : value
  }
  if (typeof value === 'number' || typeof value === 'boolean') return value
  if (typeof value !== 'object') return String(value)
  if (depth >= MAX_DEPTH) return '[deep]'
  if (Array.isArray(value)) return value.slice(0, MAX_ARRAY).map((item) => sanitize(item, depth + 1))
  const out: Record<string, unknown> = {}
  let count = 0
  for (const [key, item] of Object.entries(value as Record<string, unknown>)) {
    if (count >= 60) {
      out['…'] = '…'
      break
    }
    count += 1
    if (SECRET_KEY.test(key) && typeof item === 'string') {
      out[key] = item === '' ? '' : '***'
    } else {
      out[key] = sanitize(item, depth + 1)
    }
  }
  return out
}

/** Copy a data object with long strings cut and secret-looking fields masked. */
export function sanitizeData(data: Record<string, unknown> | undefined): Record<string, unknown> | undefined {
  if (data === undefined) return undefined
  return sanitize(data, 0) as Record<string, unknown>
}

/** Write one entry to the ring and every sink. Never throws. */
export function log(
  level: LogLevel,
  scope: string,
  message: string,
  data?: Record<string, unknown>
): void {
  const entry: LogEntry = {
    at: Date.now(),
    level,
    scope,
    message,
    ...(data !== undefined ? { data: sanitizeData(data) } : {})
  }
  entries.push(entry)
  if (entries.length > MAX_ENTRIES) entries.splice(0, entries.length - MAX_ENTRIES)
  for (const sink of [...sinks]) {
    try {
      sink(entry)
    } catch {
      // A broken sink must never break the app.
    }
  }
}

export const debug = (scope: string, message: string, data?: Record<string, unknown>): void =>
  log('debug', scope, message, data)
export const info = (scope: string, message: string, data?: Record<string, unknown>): void =>
  log('info', scope, message, data)
export const warn = (scope: string, message: string, data?: Record<string, unknown>): void =>
  log('warn', scope, message, data)
export const error = (scope: string, message: string, data?: Record<string, unknown>): void =>
  log('error', scope, message, data)

/** The newest entries, oldest first. */
export function recentLogs(limit = 500): LogEntry[] {
  const n = Math.max(0, Math.min(Math.floor(limit), MAX_ENTRIES))
  return entries.slice(Math.max(0, entries.length - n))
}

export function clearLogs(): void {
  entries.length = 0
}

/** Stream every new entry to a sink; returns the unsubscribe function. */
export function subscribeLogs(sink: LogSink): () => void {
  sinks.add(sink)
  return () => {
    sinks.delete(sink)
  }
}

/** One plain-text line for the log file. */
export function formatLogEntry(entry: LogEntry): string {
  const tail = entry.data !== undefined ? ` ${JSON.stringify(entry.data)}` : ''
  return `${new Date(entry.at).toISOString()} ${entry.level.toUpperCase().padEnd(5)} [${entry.scope}] ${entry.message}${tail}`
}
