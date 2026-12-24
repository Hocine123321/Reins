import React, { useId } from 'react'

/**
 * The Reins mark: a six-lobed cloud with a recessed rounded triangle (play /
 * pointer) inside. Its colours come from the Material theme tokens, so it
 * reads on both light and dark surfaces. `muted` draws the monochrome variant
 * without the glyph.
 */
export function ReinsMark({
  size = 28,
  muted = false
}: {
  size?: number
  muted?: boolean
}): React.ReactElement {
  const raw = useId().replace(/[^a-zA-Z0-9]/g, '')
  const blob = `reins-blob-${raw}`
  const glyph = `reins-glyph-${raw}`
  const lobes = [0, 60, 120, 180, 240, 300]
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 64 64"
      aria-hidden="true"
      style={{ display: 'block', flex: 'none' }}
    >
      <defs>
        <linearGradient id={blob} x1="8" y1="6" x2="56" y2="60" gradientUnits="userSpaceOnUse">
          <stop offset="0" style={{ stopColor: muted ? 'var(--surface-container-highest)' : 'var(--primary-container)' }} />
          <stop offset="0.55" style={{ stopColor: muted ? 'var(--outline)' : 'var(--primary)' }} />
          <stop offset="1" style={{ stopColor: muted ? 'var(--on-surface-variant)' : 'var(--primary)' }} />
        </linearGradient>
        <linearGradient id={glyph} x1="27" y1="22" x2="41" y2="42" gradientUnits="userSpaceOnUse">
          <stop offset="0" style={{ stopColor: muted ? 'var(--surface)' : 'var(--on-primary)' }} />
          <stop offset="1" style={{ stopColor: muted ? 'var(--surface)' : 'var(--on-primary)' }} />
        </linearGradient>
      </defs>
      <g fill={`url(#${blob})`}>
        {lobes.map((deg) => {
          const angle = (deg * Math.PI) / 180
          return (
            <circle
              key={deg}
              cx={32 + Math.cos(angle) * 10.5}
              cy={32 + Math.sin(angle) * 10.5}
              r={11.5}
            />
          )
        })}
        <circle cx="32" cy="32" r="16" />
      </g>
      {!muted && (
        <path
          d="M26.7 23.4 L40 32 L26.7 40.6 Z"
          fill={`url(#${glyph})`}
          stroke={`url(#${glyph})`}
          strokeWidth={5}
          strokeLinejoin="round"
        />
      )}
    </svg>
  )
}

/** The listening/working glyph: five thin rounded bars that pulse while active. */
export function Waveform({ active = false }: { active?: boolean }): React.ReactElement {
  const heights = [6, 12, 17, 10, 5]
  return (
    <span className={`waveform${active ? ' active' : ''}`} aria-hidden="true">
      {heights.map((height, index) => (
        <i key={index} style={{ height, animationDelay: `${index * 0.12}s` }} />
      ))}
    </span>
  )
}
