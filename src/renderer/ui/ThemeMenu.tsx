import React, { useEffect, useRef, useState } from 'react'
import type { ThemeSource } from '../../product/settings'
import { Icon, type IconName } from './Icon'
import { useTheme } from './theme'

const THEMES: { source: ThemeSource; label: string; icon: IconName }[] = [
  { source: 'system', label: 'System', icon: 'brightness_auto' },
  { source: 'light', label: 'Light', icon: 'light_mode' },
  { source: 'dark', label: 'Dark', icon: 'dark_mode' }
]

/** A top-bar icon button opening the Material menu for System / Light / Dark. */
export function ThemeMenu(): React.ReactElement {
  const { source, setSource } = useTheme()
  const [open, setOpen] = useState(false)
  const rootRef = useRef<HTMLDivElement | null>(null)
  const current = THEMES.find((theme) => theme.source === source) ?? THEMES[0]

  useEffect(() => {
    if (!open) return
    const onDown = (event: MouseEvent): void => {
      if (rootRef.current !== null && !rootRef.current.contains(event.target as Node)) setOpen(false)
    }
    const onKey = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') setOpen(false)
    }
    document.addEventListener('mousedown', onDown)
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('mousedown', onDown)
      document.removeEventListener('keydown', onKey)
    }
  }, [open])

  return (
    <div className="menu-anchor" ref={rootRef}>
      <button
        className="icon-btn"
        aria-label={`Theme: ${current?.label ?? 'System'}`}
        title={`Theme: ${current?.label ?? 'System'}`}
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => setOpen((value) => !value)}
      >
        <Icon name={current?.icon ?? 'brightness_auto'} />
      </button>
      {open && (
        <div className="menu" role="menu" aria-label="Theme">
          {THEMES.map((theme) => (
            <button
              key={theme.source}
              className="menu-item"
              role="menuitemradio"
              aria-checked={source === theme.source}
              onClick={() => {
                setOpen(false)
                void setSource(theme.source).catch(() => undefined)
              }}
            >
              <Icon name={theme.icon} size={20} />
              <span>{theme.label}</span>
              {source === theme.source && <Icon name="check" size={18} className="menu-check" />}
            </button>
          ))}
        </div>
      )}
    </div>
  )
}
