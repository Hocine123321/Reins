import type { Rect } from '../../../shared/types'

export interface FileEntry {
  id: string
  name: string
  folder: string
}

export interface FilesState {
  entries: FileEntry[]
  folders: string[]
  currentFolder: string
  selectedId: string | null
}

export const FOLDER_LIST = { x: 96, y: 128, w: 200, rowH: 34 } as const
export const FILE_LIST = { x: 320, y: 128, w: 900, rowH: 34 } as const

export function createFiles(): FilesState {
  return {
    folders: ['Inbox', 'Archive', 'Region Q1'],
    currentFolder: 'Inbox',
    selectedId: null,
    entries: [
      { id: 'f1', name: 'north-q1.csv', folder: 'Inbox' },
      { id: 'f2', name: 'south-q1.csv', folder: 'Inbox' },
      { id: 'f3', name: 'east-q1.csv', folder: 'Inbox' },
      { id: 'f4', name: 'west-q1.csv', folder: 'Inbox' },
      { id: 'f5', name: 'notes.txt', folder: 'Inbox' }
    ]
  }
}

export function folderRect(index: number): Rect {
  return {
    x: FOLDER_LIST.x,
    y: FOLDER_LIST.y + index * FOLDER_LIST.rowH,
    w: FOLDER_LIST.w,
    h: FOLDER_LIST.rowH
  }
}

export function fileRect(index: number): Rect {
  return {
    x: FILE_LIST.x,
    y: FILE_LIST.y + index * FILE_LIST.rowH,
    w: FILE_LIST.w,
    h: FILE_LIST.rowH
  }
}

export function toolbarRects(): Record<string, Rect> {
  return {
    'btn-newfolder': { x: 320, y: 88, w: 120, h: 28 },
    'btn-move': { x: 448, y: 88, w: 104, h: 28 }
  }
}

export function visibleEntries(state: FilesState): FileEntry[] {
  return state.entries.filter((e) => e.folder === state.currentFolder)
}

export function hitFolder(x: number, y: number): number | null {
  for (let i = 0; i < 3; i += 1) {
    const r = folderRect(i)
    if (x >= r.x && x < r.x + r.w && y >= r.y && y < r.y + r.h) return i
  }
  return null
}

export function hitFile(x: number, y: number): number | null {
  const count = 8
  for (let i = 0; i < count; i += 1) {
    const r = fileRect(i)
    if (x >= r.x && x < r.x + r.w && y >= r.y && y < r.y + r.h) return i
  }
  return null
}

export function moveSelected(state: FilesState, toFolder: string): FilesState {
  const selected = state.selectedId
  if (!selected) return state
  return {
    ...state,
    entries: state.entries.map((e) => (e.id === selected ? { ...e, folder: toFolder } : e)),
    selectedId: null
  }
}

export function filesIn(state: FilesState, folder: string): FileEntry[] {
  return state.entries.filter((e) => e.folder === folder)
}
