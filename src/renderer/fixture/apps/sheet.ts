import type { Rect } from '../../../shared/types'

export const SHEET_COLS = ['A', 'B', 'C', 'D'] as const
export const SHEET_ROWS = [1, 2, 3, 4, 5, 6] as const

export interface SheetState {
  /** `B3` → text. Empty cells are simply absent. */
  cells: Record<string, string>
  selected: string | null
}

export const SHEET_GRID = {
  x: 96,
  y: 128,
  headerW: 44,
  headerH: 28,
  cellW: 180,
  cellH: 36
} as const

export function createSheet(): SheetState {
  return {
    cells: {
      A1: 'Region',
      B1: 'Q1',
      C1: 'Q2',
      A2: 'North',
      A3: 'South',
      A4: 'East',
      A5: 'West',
      A6: 'Total'
    },
    selected: 'B2'
  }
}

export function cellRef(col: number, row: number): string {
  const letter = SHEET_COLS[col]
  if (letter === undefined) throw new Error(`no column ${col}`)
  return `${letter}${row}`
}

export function cellRect(col: number, row: number): Rect {
  return {
    x: SHEET_GRID.x + SHEET_GRID.headerW + col * SHEET_GRID.cellW,
    y: SHEET_GRID.y + SHEET_GRID.headerH + (row - 1) * SHEET_GRID.cellH,
    w: SHEET_GRID.cellW,
    h: SHEET_GRID.cellH
  }
}

export function toolbarRects(): Record<string, Rect> {
  return {
    'btn-clear': { x: 96, y: 88, w: 96, h: 28 },
    'btn-total': { x: 200, y: 88, w: 120, h: 28 }
  }
}

export interface CellHit {
  col: number
  row: number
  ref: string
}

/** Which cell, if any, a point lands on. */
export function hitCell(x: number, y: number): CellHit | null {
  for (let row = 1; row <= SHEET_ROWS.length; row += 1) {
    for (let col = 0; col < SHEET_COLS.length; col += 1) {
      const r = cellRect(col, row)
      if (x >= r.x && x < r.x + r.w && y >= r.y && y < r.y + r.h) {
        return { col, row, ref: cellRef(col, row) }
      }
    }
  }
  return null
}

export function setCell(state: SheetState, ref: string, value: string): SheetState {
  const cells = { ...state.cells }
  if (value === '') delete cells[ref]
  else cells[ref] = value
  return { ...state, cells, selected: ref }
}

/** Sum of a numeric column, used by tasks that require a derived total. */
export function columnTotal(state: SheetState, col: number, fromRow: number, toRow: number): number {
  let total = 0
  for (let row = fromRow; row <= toRow; row += 1) {
    const raw = state.cells[cellRef(col, row)]
    if (raw === undefined) continue
    const n = Number(raw.replace(/[^0-9.-]/g, ''))
    if (Number.isFinite(n)) total += n
  }
  return total
}
