import { appendFile, mkdir } from 'node:fs/promises'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { formatLogEntry, subscribeLogs } from '../shared/log'

/**
 * The log file: one plain-text line per event, one file per day, under
 * `~/.reins/logs` (or `REINS_LOG_DIR`). Everything the shared logger receives
 * is appended in order; a failure to write never breaks the app.
 */
export function logDir(): string {
  return (process.env['REINS_LOG_DIR'] ?? '').trim() || join(homedir(), '.reins', 'logs')
}

function pad2(value: number): string {
  return String(value).padStart(2, '0')
}

export function logFileFor(at = Date.now()): string {
  const d = new Date(at)
  return join(logDir(), `reins-${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}.log`)
}

/** Attach the file sink to the shared logger. Returns the unsubscribe function. */
export function installFileLog(): () => void {
  let chain: Promise<void> = Promise.resolve()
  const madeDirs = new Set<string>()

  const write = async (path: string, line: string): Promise<void> => {
    const dir = logDir()
    if (!madeDirs.has(dir)) {
      await mkdir(dir, { recursive: true })
      madeDirs.add(dir)
    }
    await appendFile(path, line, 'utf8')
  }

  return subscribeLogs((entry) => {
    const line = `${formatLogEntry(entry)}\n`
    const path = logFileFor(entry.at)
    chain = chain.then(() => write(path, line)).catch(() => undefined)
  })
}
