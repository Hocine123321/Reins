import React, { useId } from 'react'

/**
 * The app mark, in the Skydive visual language: a six-lobed soft cloud in a
 * pale-blue gradient with a recessed rounded triangle (play / pointer) inside.
 * `muted` draws the monochrome sidebar version without the glyph.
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
          <stop offset="0" stopColor={muted ? '#bcbcc1' : '#d7efff'} />
          <stop offset="0.48" stopColor={muted ? '#9c9ca3' : '#8fcbff'} />
          <stop offset="1" stopColor={muted ? '#7f7f87' : '#5b93ff'} />
        </linearGradient>
        <linearGradient id={glyph} x1="27" y1="22" x2="41" y2="42" gradientUnits="userSpaceOnUse">
          <stop offset="0" stopColor={muted ? '#242428' : '#57b9e8'} />
          <stop offset="1" stopColor={muted ? '#101013' : '#2c63d8'} />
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
