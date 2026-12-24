import { useCallback, useEffect, useState } from 'react'
import type { ThemeSource } from '../../product/settings'

export interface ThemeState {
  source: ThemeSource
  dark: boolean
  setSource: (source: ThemeSource) => Promise<void>
}

/**
 * The theme state shared by both modes: follows the OS by default, with a
 * remembered System / Light / Dark override. The actual colours live in CSS
 * (`prefers-color-scheme`), which Chromium keeps in step with Electron's
 * nativeTheme when the main process changes it.
 */
export function useTheme(): ThemeState {
  const [source, setSourceState] = useState<ThemeSource>('system')
  const [dark, setDark] = useState<boolean>(() => {
    try {
      return window.matchMedia('(prefers-color-scheme: dark)').matches
    } catch {
      return false
    }
  })

  useEffect(() => {
    let alive = true
    void window.reins
      .getTheme()
      .then((theme) => {
        if (!alive) return
        setSourceState(theme.source)
        setDark(theme.dark)
      })
      .catch(() => undefined)
    let media: MediaQueryList | null = null
    try {
      media = window.matchMedia('(prefers-color-scheme: dark)')
      const onChange = (event: MediaQueryListEvent): void => setDark(event.matches)
      media.addEventListener('change', onChange)
      return () => {
        alive = false
        media?.removeEventListener('change', onChange)
      }
    } catch {
      return () => {
        alive = false
      }
    }
  }, [])

  const setSource = useCallback(async (next: ThemeSource): Promise<void> => {
    const result = await window.reins.setTheme(next)
    setSourceState(result.source)
    setDark(result.dark)
  }, [])

  return { source, dark, setSource }
}
