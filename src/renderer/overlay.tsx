import React, { useEffect, useState } from 'react'
import { createRoot } from 'react-dom/client'
import type { Annotation, OverlayState } from '../shared/types'

/**
 * The overlay canvas: annotations drawn in the frame's own pixel space over a
 * transparent, click-through window. The SVG's viewBox is the frame size, so
 * the model's coordinates land where it saw the control whatever the window's
 * scale.
 */
function Overlay(): React.ReactElement | null {
  const [state, setState] = useState<OverlayState>({ annotations: [], width: 1280, height: 800 })

  useEffect(() => {
    return window.harnessLab.onOverlayState((next: OverlayState) => setState(next))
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
          <path d="M0,0 L8,4 L0,8 Z" fill="#ff4d4f" />
        </marker>
      </defs>
      {annotations.map((cmd, index) => (
        <AnnotationMark key={index} cmd={cmd} width={width} height={height} unit={unit} />
      ))}
    </svg>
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
          <circle cx={cmd.x} cy={cmd.y} r={unit * 0.6} fill="#ff4d4f" stroke="#ffffff" strokeWidth={unit * 0.15} />
          <circle
            cx={cmd.x}
            cy={cmd.y}
            r={unit * 1.4}
            fill="none"
            stroke="#ff4d4f"
            strokeWidth={unit * 0.2}
            opacity={0.75}
          />
        </g>
      )
    case 'circle':
      return (
        <circle
          cx={cmd.x}
          cy={cmd.y}
          r={cmd.r}
          fill="none"
          stroke="#ff4d4f"
          strokeWidth={unit * 0.25}
        />
      )
    case 'arrow':
      return (
        <line
          x1={cmd.x1}
          y1={cmd.y1}
          x2={cmd.x2}
          y2={cmd.y2}
          stroke="#ff4d4f"
          strokeWidth={unit * 0.25}
          strokeLinecap="round"
          markerEnd="url(#arrow-head)"
        />
      )
    case 'label':
      return (
        <text
          x={cmd.x}
          y={cmd.y}
          fill="#ffffff"
          stroke="#111111"
          strokeWidth={unit * 0.12}
          paintOrder="stroke"
          fontSize={unit * 1.1}
          fontFamily="system-ui, sans-serif"
          fontWeight={600}
        >
          {cmd.text}
        </text>
      )
    case 'text': {
      const boxHeight = unit * 2
      return (
        <g>
          <rect
            x={width * 0.1}
            y={height - boxHeight - unit}
            width={width * 0.8}
            height={boxHeight}
            rx={unit * 0.4}
            fill="rgba(13, 17, 23, 0.86)"
            stroke="#ff4d4f"
            strokeWidth={unit * 0.1}
          />
          <text
            x={width * 0.5}
            y={height - unit - boxHeight * 0.3}
            fill="#ffffff"
            fontSize={unit}
            fontFamily="system-ui, sans-serif"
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
