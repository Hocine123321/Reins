import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import {
  clearLogs,
  formatLogEntry,
  log,
  recentLogs,
  sanitizeData,
  subscribeLogs,
  type LogEntry
} from '../src/shared/log'
import { installFileLog, logDir, logFileFor } from '../src/main/log'

describe('the shared log', () => {
  it('keeps entries in the ring in order and honours the limit', () => {
    clearLogs()
    log('info', 'test', 'first')
    log('warn', 'test', 'second', { n: 2 })
    log('error', 'test', 'third')

    const all = recentLogs(10)
    expect(all.map((entry) => entry.message)).toEqual(['first', 'second', 'third'])
    expect(all[1]?.level).toBe('warn')
    expect(all[1]?.data).toEqual({ n: 2 })
    expect(recentLogs(2).map((entry) => entry.message)).toEqual(['second', 'third'])
    expect(recentLogs(0)).toEqual([])
    clearLogs()
    expect(recentLogs(10)).toEqual([])
  })

  it('streams entries to subscribers until they unsubscribe', () => {
    clearLogs()
    const seen: LogEntry[] = []
    const off = subscribeLogs((entry) => seen.push(entry))
    log('info', 'test', 'streamed')
    off()
    log('info', 'test', 'after unsubscribe')
    expect(seen.map((entry) => entry.message)).toEqual(['streamed'])
    clearLogs()
  })

  it('masks secret-looking fields, truncates long strings and survives bad data', () => {
    const clean = sanitizeData({
      apiKey: 'sk-or-secret',
      password: 'hunter2',
      token: 'abc',
      name: 'visible',
      usage: { input: 10, output: 20 },
      long: 'x'.repeat(5000),
      nested: { authorization: 'Bearer y', ok: true },
      list: Array.from({ length: 80 }, (_, i) => i)
    })
    expect(clean?.['apiKey']).toBe('***')
    expect(clean?.['password']).toBe('***')
    expect(clean?.['token']).toBe('***')
    expect(clean?.['name']).toBe('visible')
    expect(clean?.['usage']).toEqual({ input: 10, output: 20 })
    expect(String(clean?.['long']).length).toBeLessThanOrEqual(2001)
    expect((clean?.['nested'] as Record<string, unknown>)['authorization']).toBe('***')
    expect((clean?.['nested'] as Record<string, unknown>)['ok']).toBe(true)
    expect((clean?.['list'] as unknown[]).length).toBe(50)
  })

  it('formats one plain line per entry', () => {
    const entry: LogEntry = {
      at: Date.UTC(2027, 0, 2, 3, 4, 5),
      level: 'warn',
      scope: 'runtime',
      message: 'screen unchanged',
      data: { index: 1 }
    }
    const line = formatLogEntry(entry)
    expect(line).toContain('2027-01-02T03:04:05.000Z')
    expect(line).toContain('WARN')
    expect(line).toContain('[runtime]')
    expect(line).toContain('screen unchanged')
    expect(line).toContain('{"index":1}')
  })
})

describe('the log file', () => {
  it('writes entries as plain lines under the log directory', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'reins-logs-'))
    const saved = process.env['REINS_LOG_DIR']
    process.env['REINS_LOG_DIR'] = dir
    const off = installFileLog()
    try {
      expect(logDir()).toBe(dir)
      const path = logFileFor(Date.UTC(2027, 0, 2, 3, 4, 5))
      expect(path.startsWith(dir)).toBe(true)
      expect(path).toContain('reins-2027-01-02.log')

      const at = Date.now()
      log('info', 'test', 'file sink works', { apiKey: 'sk-or-secret', ok: true })

      let text = ''
      for (let attempt = 0; attempt < 40; attempt += 1) {
        try {
          text = await readFile(logFileFor(at), 'utf8')
        } catch {
          text = ''
        }
        if (text.includes('file sink works')) break
        await new Promise((resolve) => setTimeout(resolve, 25))
      }
      expect(text).toContain('[test] file sink works')
      expect(text).toContain('"apiKey":"***"')
      expect(text).not.toContain('sk-or-secret')
    } finally {
      off()
      clearLogs()
      if (saved === undefined) delete process.env['REINS_LOG_DIR']
      else process.env['REINS_LOG_DIR'] = saved
      await rm(dir, { recursive: true, force: true })
    }
  })
})
