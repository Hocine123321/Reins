import type { Element, ElementRole, Rect } from '../../shared/types'

/** One control as a platform helper reports it, before ids and coordinates are settled. */
export interface RawElement {
  role: string
  name: string
  x: number
  y: number
  w: number
  h: number
}

/** Read the raw list a helper returned, dropping anything malformed. */
export function parseRawElements(value: unknown): RawElement[] {
  if (!Array.isArray(value)) return []
  const out: RawElement[] = []
  for (const item of value) {
    if (item === null || typeof item !== 'object') continue
    const raw = item as Record<string, unknown>
    const x = raw['x']
    const y = raw['y']
    const w = raw['w']
    const h = raw['h']
    if (
      typeof x !== 'number' ||
      typeof y !== 'number' ||
      typeof w !== 'number' ||
      typeof h !== 'number' ||
      !Number.isFinite(x) ||
      !Number.isFinite(y) ||
      !Number.isFinite(w) ||
      !Number.isFinite(h)
    ) {
      continue
    }
    out.push({
      role: typeof raw['role'] === 'string' ? raw['role'] : 'label',
      name: typeof raw['name'] === 'string' ? raw['name'].trim() : '',
      x,
      y,
      w,
      h
    })
  }
  return out
}

const ROLES: ReadonlySet<string> = new Set([
  'button',
  'field',
  'cell',
  'row',
  'toggle',
  'tab',
  'label',
  'dock'
])

/** Fold a platform's role name (AXButton, Button, push button…) into the DSL's role set. */
export function mapRole(raw: string): ElementRole {
  const lower = raw.trim().toLowerCase()
  if (ROLES.has(lower)) return lower as ElementRole
  if (lower.includes('button')) return 'button'
  if (lower.includes('textfield') || lower.includes('textarea') || lower.includes('edit') || lower.includes('document')) {
    return 'field'
  }
  if (lower.includes('checkbox') || lower.includes('radiobutton') || lower.includes('check box')) return 'toggle'
  if (lower.includes('tab')) return 'tab'
  if (lower.includes('cell') || lower.includes('dataitem')) return 'cell'
  if (lower.includes('row') || lower.includes('listitem') || lower.includes('menuitem') || lower.includes('treeitem')) {
    return 'row'
  }
  if (lower.includes('dock')) return 'dock'
  if (lower.includes('menu')) return 'row'
  return 'label'
}

/**
 * Turn raw controls into the run's element list: ids are e1, e2… in the order
 * reported, coordinates go through `place` (pixels from points, virtual-screen
 * origin removed), and a control with no name or no visible area is dropped.
 */
export function desktopElements(raws: RawElement[], place: (raw: RawElement) => Rect): Element[] {
  const out: Element[] = []
  for (const raw of raws) {
    if (raw.name === '') continue
    const rect = place(raw)
    if (!Number.isFinite(rect.x) || !Number.isFinite(rect.y)) continue
    if (rect.w < 2 || rect.h < 2) continue
    out.push({
      id: `e${out.length + 1}`,
      app: 'desktop',
      role: mapRole(raw.role),
      name: raw.name.slice(0, 80),
      rect: { x: Math.round(rect.x), y: Math.round(rect.y), w: Math.round(rect.w), h: Math.round(rect.h) }
    })
    if (out.length >= 70) break
  }
  return out
}
