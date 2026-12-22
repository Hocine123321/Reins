import type { Rect } from '../../../shared/types'

export interface Toggle {
  id: string
  label: string
  value: boolean
}

export interface SettingsState {
  toggles: Toggle[]
}

export const SETTINGS = { x: 96, y: 128, labelW: 320, rowH: 62, toggleW: 56, toggleH: 28 } as const

export function createSettings(): SettingsState {
  return {
    toggles: [
      { id: 'toggle-dark', label: 'Dark mode', value: true },
      { id: 'toggle-notifications', label: 'Notifications', value: false },
      { id: 'toggle-autoupdate', label: 'Auto-update', value: true },
      { id: 'toggle-telemetry', label: 'Share usage counts', value: true },
      { id: 'toggle-beta', label: 'Beta features', value: false }
    ]
  }
}

export function toggleRect(index: number): Rect {
  return {
    x: SETTINGS.x + SETTINGS.labelW,
    y: SETTINGS.y + index * SETTINGS.rowH,
    w: SETTINGS.toggleW,
    h: SETTINGS.toggleH
  }
}

export function toolbarRects(): Record<string, Rect> {
  return {}
}

export function hitToggle(x: number, y: number): number | null {
  for (let i = 0; i < 5; i += 1) {
    // A generous hit area: the row, not just the 56px switch.
    const r = toggleRect(i)
    if (x >= r.x - 8 && x < r.x + r.w + 8 && y >= r.y - 12 && y < r.y + r.h + 12) return i
  }
  return null
}

export function flip(state: SettingsState, index: number): SettingsState {
  return {
    toggles: state.toggles.map((t, i) => (i === index ? { ...t, value: !t.value } : t))
  }
}

export function valueOf(state: SettingsState, id: string): boolean | null {
  const found = state.toggles.find((t) => t.id === id)
  return found ? found.value : null
}
