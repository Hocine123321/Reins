import React, { useEffect, useMemo, useRef, useState } from 'react'
import type { LogEntry } from '../../shared/log'

const FILTERS = ['all', 'info', 'warn', 'error'] as const
type Filter = (typeof FILTERS)[number]

function formatTime(at: number): string {
  const d = new Date(at)
  const pad = (n: number, width = 2): string => String(n).padStart(width, '0')
  return `${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}.${pad(at % 1000, 3)}`
}

/**
 * The live log tail: the newest entries from the main process, filterable by
 * level and text, optionally following the end as new lines arrive.
 */
export function LogView({ height = 360 }: { height?: number }): React.ReactElement {
  const [entries, setEntries] = useState<LogEntry[]>([])
  const [level, setLevel] = useState<Filter>('all')
  const [query, setQuery] = useState('')
  const [follow, setFollow] = useState(true)
  const boxRef = useRef<HTMLDivElement | null>(null)

  useEffect(() => {
    let alive = true
    void window.reins
      .logsRecent(500)
      .then((recent) => {
        if (alive) setEntries(recent)
      })
      .catch(() => undefined)
    const off = window.reins.onLog((entry) => {
      setEntries((prev) => {
        const next = [...prev, entry]
        return next.length > 800 ? next.slice(next.length - 800) : next
      })
    })
    return () => {
      alive = false
      off()
    }
  }, [])

  const shown = useMemo(() => {
    const q = query.trim().toLowerCase()
    return entries.filter((entry) => {
      if (level === 'info' && entry.level === 'debug') return false
      if (level === 'warn' && entry.level !== 'warn' && entry.level !== 'error') return false
      if (level === 'error' && entry.level !== 'error') return false
      if (q !== '') {
        const hay = `${entry.scope} ${entry.message} ${JSON.stringify(entry.data ?? {})}`.toLowerCase()
        if (!hay.includes(q)) return false
      }
      return true
    })
  }, [entries, level, query])

  useEffect(() => {
    if (follow && boxRef.current !== null) boxRef.current.scrollTop = boxRef.current.scrollHeight
  }, [shown, follow])

  return (
    <div className="log-view">
      <div className="logs-toolbar">
        <select
          aria-label="Log level"
          value={level}
          onChange={(e) => setLevel(e.target.value as Filter)}
        >
          {FILTERS.map((value) => (
            <option key={value} value={value}>
              {value === 'all'
                ? 'All levels'
                : value === 'info'
                  ? 'Info and up'
                  : value === 'warn'
                    ? 'Warnings and errors'
                    : 'Errors only'}
            </option>
          ))}
        </select>
        <input
          type="text"
          placeholder="Filter logs…"
          aria-label="Filter logs"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          spellCheck={false}
        />
        <label
          className="row"
          style={{ gap: 6, cursor: 'pointer', fontSize: 12, color: 'var(--muted)' }}
        >
          <input type="checkbox" checked={follow} onChange={(e) => setFollow(e.target.checked)} />
          Follow
        </label>
        <span className="muted" style={{ marginLeft: 'auto', fontSize: 12 }}>
          {shown.length} of {entries.length}
        </span>
      </div>
      <div className="log-box" ref={boxRef} style={{ height }}>
        {shown.length === 0 ? (
          <div className="log-empty">No log entries yet.</div>
        ) : (
          shown.map((entry, index) => (
            <div key={`${entry.at}-${index}`} className={`log-line ${entry.level}`}>
              <span className="log-time">{formatTime(entry.at)}</span>
              <span
                className={`pill ${entry.level === 'error' ? 'bad' : entry.level === 'warn' ? 'warn' : ''}`}
              >
                {entry.level}
              </span>
              <span className="log-scope">{entry.scope}</span>
              <span className="log-msg">{entry.message}</span>
              {entry.data !== undefined && (
                <span className="log-data">{JSON.stringify(entry.data)}</span>
              )}
            </div>
          ))
        )}
      </div>
    </div>
  )
}
