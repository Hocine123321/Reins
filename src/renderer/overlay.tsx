import React, { useEffect, useState } from 'react'
import { createRoot } from 'react-dom/client'
import type { Annotation, OverlayState } from '../shared/types'

/**
 * The overlay canvas: annotations drawn in the frame's own pixel space over a
 * transparent, click-through window. The SVG's viewBox is the frame size, so
 * the model's coordinates land where it saw the control whatever the window's
 * scale.
 *
 * Styled after Skydive's annotations: a pale sky-blue hand-drawn stroke with a
 * soft glow (#BFD9FF), a white arrow cursor at a point, and dark glass labels
 * and captions with a thin white rim.
 */
const STROKE = '#BFD9FF'
const GLOW = 'drop-shadow(0 0 6px rgba(191, 217, 255, 0.55))'

function Overlay(): React.ReactElement | null {
  const [state, setState] = useState<OverlayState>({ annotations: [], width: 1280, height: 800 })

  useEffect(() => {
    return window.reins.onOverlayState((next: OverlayState) => setState(next))
  }, [])

  const { annotations, width, height } = state
  if (annotations.length === 0) return null

  const unit = Math.max(14, Math.round(Math.min(width, height) / 36))
  return (
    <svg
      viewBox={`0 0 ${width} ${height}`}
      preserveAspectRatio="none"
      width="100%"
      height="100%"
      style={{ position: 'fixed', inset: 0, background: 'transparent' }}
    >
      <defs>
        <marker id="arrow-head" markerWidth="8" markerHeight="8" refX="7" refY="4" orient="auto">
          <path d="M0,0 L8,4 L0,8 Z" fill={STROKE} />
        </marker>
      </defs>
      {annotations.map((cmd, index) => (
        <AnnotationMark key={index} cmd={cmd} width={width} height={height} unit={unit} />
      ))}
    </svg>
  )
}

/** A white macOS-style arrow cursor, drawn at the point's coordinates. */
function Cursor({ x, y, unit }: { x: number; y: number; unit: number }): React.ReactElement {
  const scale = unit / 28
  return (
    <path
      d="M0 0 L0 19 L5.4 14.6 L8.9 22.2 L12.3 20.6 L8.9 13.6 L15.6 13.6 Z"
      transform={`translate(${x - 2 * scale} ${y - 2 * scale}) scale(${scale})`}
      fill="#FFFFFF"
      stroke="#111113"
      strokeWidth={1.5 / scale}
      strokeLinejoin="round"
    />
  )
}

function AnnotationMark({
  cmd,
  width,
  height,
  unit
}: {
  cmd: Annotation
  width: number
  height: number
  unit: number
}): React.ReactElement | null {
  switch (cmd.verb) {
    case 'point':
      return (
        <g>
          <circle
            cx={cmd.x}
            cy={cmd.y}
            r={unit * 1.5}
            fill="none"
            stroke={STROKE}
            strokeWidth={unit * 0.24}
            style={{ filter: GLOW }}
          />
          <Cursor x={cmd.x} y={cmd.y} unit={unit} />
        </g>
      )
    case 'circle':
      return (
        <circle
          cx={cmd.x}
          cy={cmd.y}
          r={cmd.r}
          fill="none"
          stroke={STROKE}
          strokeWidth={unit * 0.28}
          strokeLinecap="round"
          style={{ filter: GLOW }}
        />
      )
    case 'arrow':
      return (
        <line
          x1={cmd.x1}
          y1={cmd.y1}
          x2={cmd.x2}
          y2={cmd.y2}
          stroke={STROKE}
          strokeWidth={unit * 0.28}
          strokeLinecap="round"
          markerEnd="url(#arrow-head)"
          style={{ filter: GLOW }}
        />
      )
    case 'label': {
      // A dark glass chip with a thin white rim, the way Skydive names a control.
      const fontSize = unit * 1.05
      const chipW = cmd.text.length * fontSize * 0.58 + unit * 1.1
      const chipH = fontSize * 1.7
      const chipX = cmd.x
      const chipY = cmd.y - chipH
      return (
        <g style={{ filter: 'drop-shadow(0 4px 12px rgba(0,0,0,0.45))' }}>
          <rect
            x={chipX}
            y={chipY}
            width={chipW}
            height={chipH}
            rx={chipH / 2}
            fill="rgba(13, 13, 15, 0.86)"
            stroke="rgba(255, 255, 255, 0.16)"
            strokeWidth={Math.max(1, unit * 0.06)}
          />
          <text
            x={chipX + chipW / 2}
            y={chipY + chipH * 0.68}
            fill="#F4F4F7"
            fontSize={fontSize}
            fontFamily="-apple-system, system-ui, sans-serif"
            fontWeight={600}
            textAnchor="middle"
          >
            {cmd.text}
          </text>
        </g>
      )
    }
    case 'text': {
      const boxHeight = unit * 2.1
      const boxX = width * 0.1
      const boxW = width * 0.8
      const boxY = height - boxHeight - unit
      return (
        <g style={{ filter: 'drop-shadow(0 10px 26px rgba(0,0,0,0.45))' }}>
          <rect
            x={boxX}
            y={boxY}
            width={boxW}
            height={boxHeight}
            rx={unit * 0.9}
            fill="rgba(28, 28, 30, 0.8)"
            stroke="rgba(255, 255, 255, 0.16)"
            strokeWidth={Math.max(1, unit * 0.06)}
          />
          <text
            x={width * 0.5}
            y={boxY + boxHeight * 0.63}
            fill="#F4F4F7"
            fontSize={unit}
            fontFamily="-apple-system, system-ui, sans-serif"
            fontWeight={500}
            textAnchor="middle"
          >
            {cmd.text}
          </text>
        </g>
      )
    }
    case 'clear':
      return null
  }
}

const container = document.getElementById('root')
if (!container) throw new Error('root missing')
createRoot(container).render(<Overlay />)
