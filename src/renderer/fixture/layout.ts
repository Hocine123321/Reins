import type { AppId, Rect } from '../../shared/types'

/** Fixed geometry. Determinism is the point: a coordinate must mean the same thing twice. */
export const WINDOW = { w: 1280, h: 800 } as const

export const DOCK = { x: 0, y: 40, w: 72, h: 760 } as const
export const HEADER = { x: 0, y: 0, w: WINDOW.w, h: 40 } as const
export const CONTENT: Rect = { x: 72, y: 40, w: 1208, h: 760 }

export const APP_ORDER: AppId[] = ['sheet', 'mail', 'files', 'form', 'settings']

export const APP_TITLE: Record<AppId, string> = {
  sheet: 'Sheet',
  mail: 'Mail',
  files: 'Files',
  form: 'Expense Form',
  settings: 'Settings',
  desktop: 'Desktop'
}

export const DOCK_ITEM = { h: 52, gap: 6, first: 52 } as const

export function dockRect(index: number): Rect {
  return {
    x: 8,
    y: DOCK_ITEM.first + index * (DOCK_ITEM.h + DOCK_ITEM.gap),
    w: 56,
    h: DOCK_ITEM.h
  }
}

export const COLORS = {
  window: '#11151c',
  header: '#1a2029',
  panel: '#151b23',
  panelAlt: '#1b222c',
  border: '#2a3441',
  text: '#d6dee8',
  muted: '#8b98a8',
  accent: '#4c9eff',
  selection: '#1f3a5c',
  danger: '#ff6b6b',
  ok: '#46c78a',
  warn: '#e0a34a',
  white: '#f2f6fb'
} as const

export function contains(rect: Rect, x: number, y: number): boolean {
  return x >= rect.x && x < rect.x + rect.w && y >= rect.y && y < rect.y + rect.h
}
