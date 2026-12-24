import React, { useEffect, useState } from 'react'
import { LogView } from '../product/LogView'

/**
 * The Logs tab: what the app is actually doing, live, and where the file is.
 */
export function LogsView(): React.ReactElement {
  const [path, setPath] = useState('')
  const [note, setNote] = useState<string | null>(null)

  useEffect(() => {
    void window.reins
      .logsPath()
      .then((value) => setPath(value))
      .catch(() => undefined)
  }, [])

  const openFolder = async (): Promise<void> => {
    try {
      const ok = await window.reins.openLogsFolder()
      setNote(ok ? null : 'The system could not open the log folder.')
    } catch (err) {
      setNote(err instanceof Error ? err.message : String(err))
    }
  }

  return (
    <>
      <h1>Logs</h1>
      <p className="lede">
        What the app is actually doing: every mission, model call, step, verification, helper process and error. Each
        line is also written to a plain-text file as it happens; keys and passwords are masked.
      </p>
      <div className="card">
        <div className="row" style={{ marginBottom: 12 }}>
          <button className="ghost" onClick={() => void openFolder()}>
            Open log folder
          </button>
          {path !== '' && <span className="mono muted">{path}</span>}
        </div>
        {note !== null && <p className="muted">{note}</p>}
        <LogView height={520} />
      </div>
    </>
  )
}
