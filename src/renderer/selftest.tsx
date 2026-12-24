import React, { useCallback, useEffect, useRef, useState } from 'react'
import { createRoot } from 'react-dom/client'
import type { PadState } from '../product/real-tests'
import './styles.css'

/**
 * The Reins test pad: the deterministic page the real-world tests operate on
 * with the real desktop executor. Nothing here depends on a model: the main
 * process resets it before a test and reads its state back after the mission
 * to decide pass or fail.
 */
declare global {
  interface Window {
    __padState?: () => PadState
    __padReset?: () => void
  }
}

const INITIAL: PadState = {
  notes: '',
  search: '',
  searchSubmitted: null,
  enterCount: 0,
  clicks: 0,
  transcript: false,
  priority: 'Low',
  timerStarted: false,
  timerFinished: false,
  finishVisible: false,
  name: '',
  submitted: null
}

const PRIORITIES: PadState['priority'][] = ['Low', 'Medium', 'High']

const buttonStyle: React.CSSProperties = {
  font: 'inherit',
  fontSize: 15,
  padding: '10px 18px',
  borderRadius: 12,
  border: '1px solid rgba(255,255,255,0.18)',
  background: '#2a2a2e',
  color: '#f4f4f7',
  cursor: 'pointer'
}

const activeButtonStyle: React.CSSProperties = {
  ...buttonStyle,
  background: '#5b9bf8',
  borderColor: '#5b9bf8',
  color: '#0b1220',
  fontWeight: 600
}

const inputStyle: React.CSSProperties = {
  font: 'inherit',
  fontSize: 15,
  padding: '9px 12px',
  borderRadius: 10,
  border: '1px solid rgba(255,255,255,0.16)',
  background: '#101012',
  color: '#f4f4f7',
  width: '100%'
}

const labelStyle: React.CSSProperties = {
  display: 'block',
  fontSize: 12,
  color: '#9a9aa2',
  marginBottom: 4
}

function Pad(): React.ReactElement {
  const [pad, setPad] = useState<PadState>(INITIAL)
  const stateRef = useRef<PadState>(INITIAL)
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  stateRef.current = pad

  const reset = useCallback(() => {
    if (timerRef.current !== null) {
      clearTimeout(timerRef.current)
      timerRef.current = null
    }
    setPad({ ...INITIAL })
  }, [])

  useEffect(() => {
    window.__padState = () => stateRef.current
    window.__padReset = reset
    return () => {
      delete window.__padState
      delete window.__padReset
      if (timerRef.current !== null) clearTimeout(timerRef.current)
    }
  }, [reset])

  const startTimer = (): void => {
    if (timerRef.current !== null) clearTimeout(timerRef.current)
    setPad((prev) => ({ ...prev, timerStarted: true, timerFinished: false, finishVisible: false }))
    timerRef.current = setTimeout(() => {
      timerRef.current = null
      setPad((prev) => ({ ...prev, finishVisible: true }))
    }, 700)
  }

  return (
    <div style={{ padding: '20px 22px', minHeight: '100vh', background: '#000000' }}>
      <div style={{ display: 'flex', alignItems: 'baseline', gap: 10, marginBottom: 14 }}>
        <span style={{ fontSize: 20, fontWeight: 600, letterSpacing: '-0.02em' }}>Reins test pad</span>
        <span style={{ fontSize: 12, color: '#8e8e93' }}>deterministic target for the real-world tests</span>
      </div>

      <div className="card" style={{ padding: '16px 18px', marginBottom: 12 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 14, flexWrap: 'wrap' }}>
          <button
            type="button"
            style={buttonStyle}
            onClick={() => setPad((prev) => ({ ...prev, clicks: prev.clicks + 1 }))}
          >
            Run check
          </button>
          <span style={{ fontSize: 14, color: '#c9c9d1' }}>Clicks: {pad.clicks}</span>
          <label
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: 8,
              fontSize: 14,
              color: '#e6e6ea',
              cursor: 'pointer',
              marginLeft: 'auto'
            }}
          >
            <input
              type="checkbox"
              checked={pad.transcript}
              onChange={(e) => setPad((prev) => ({ ...prev, transcript: e.target.checked }))}
              style={{ width: 18, height: 18, accentColor: '#5b9bf8' }}
            />
            Enable transcript
          </label>
        </div>
      </div>

      <div className="card" style={{ padding: '16px 18px', marginBottom: 12 }}>
        <label htmlFor="pad-notes" style={labelStyle}>
          Notes
        </label>
        <input
          id="pad-notes"
          type="text"
          value={pad.notes}
          onChange={(e) => setPad((prev) => ({ ...prev, notes: e.target.value }))}
          style={inputStyle}
          spellCheck={false}
          autoComplete="off"
        />
        <div style={{ marginTop: 12 }}>
          <label htmlFor="pad-search" style={labelStyle}>
            Search
          </label>
          <input
            id="pad-search"
            type="text"
            value={pad.search}
            onChange={(e) => setPad((prev) => ({ ...prev, search: e.target.value }))}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault()
                setPad((prev) => ({
                  ...prev,
                  searchSubmitted: prev.search.trim(),
                  enterCount: prev.enterCount + 1
                }))
              }
            }}
            style={inputStyle}
            spellCheck={false}
            autoComplete="off"
          />
          <div style={{ marginTop: 6, fontSize: 12, color: '#8e8e93' }}>
            {pad.searchSubmitted === null ? 'Not submitted' : `Submitted: ${pad.searchSubmitted}`}
          </div>
        </div>
      </div>

      <div className="card" style={{ padding: '16px 18px', marginBottom: 12 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 12, flexWrap: 'wrap' }}>
          <span style={{ fontSize: 13, color: '#c9c9d1' }}>Priority</span>
          {PRIORITIES.map((value) => (
            <button
              key={value}
              type="button"
              aria-pressed={pad.priority === value}
              style={pad.priority === value ? activeButtonStyle : buttonStyle}
              onClick={() => setPad((prev) => ({ ...prev, priority: value }))}
            >
              {value}
            </button>
          ))}
          <span style={{ fontSize: 13, color: '#8e8e93', marginLeft: 6 }}>Now: {pad.priority}</span>
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
          <button type="button" style={buttonStyle} onClick={startTimer}>
            Start timer
          </button>
          {pad.timerStarted && !pad.timerFinished && (
            <span style={{ fontSize: 13, color: '#c9c9d1' }}>
              {pad.finishVisible ? 'Timer elapsed' : 'Timer running…'}
            </span>
          )}
          {pad.finishVisible && !pad.timerFinished && (
            <button
              type="button"
              style={activeButtonStyle}
              onClick={() => setPad((prev) => ({ ...prev, timerFinished: true }))}
            >
              Finish
            </button>
          )}
          {pad.timerFinished && <span style={{ fontSize: 13, color: '#52d39a' }}>Timer finished</span>}
        </div>
      </div>

      <div className="card" style={{ padding: '16px 18px', marginBottom: 0 }}>
        <label htmlFor="pad-name" style={labelStyle}>
          Name
        </label>
        <div style={{ display: 'flex', gap: 10, alignItems: 'center' }}>
          <input
            id="pad-name"
            type="text"
            value={pad.name}
            onChange={(e) => setPad((prev) => ({ ...prev, name: e.target.value }))}
            style={{ ...inputStyle, flex: 1 }}
            spellCheck={false}
            autoComplete="off"
          />
          <button
            type="button"
            style={buttonStyle}
            onClick={() => setPad((prev) => ({ ...prev, submitted: { name: prev.name } }))}
          >
            Submit
          </button>
        </div>
        <div style={{ marginTop: 6, fontSize: 12, color: pad.submitted ? '#52d39a' : '#8e8e93' }}>
          {pad.submitted ? `Submitted: ${pad.submitted.name}` : 'Not submitted'}
        </div>
      </div>
    </div>
  )
}

const container = document.getElementById('root')
if (!container) throw new Error('root missing')
createRoot(container).render(<Pad />)
