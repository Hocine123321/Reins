import type { Rect } from '../../../shared/types'

export interface FormField {
  id: string
  label: string
  value: string
  required: boolean
}

export interface FormState {
  fields: FormField[]
  focusedId: string | null
  submitted: boolean
  errors: string[]
}

export const FORM = { x: 96, y: 128, labelW: 220, fieldW: 420, rowH: 62 } as const

export function createForm(): FormState {
  return {
    fields: [
      { id: 'field-0', label: 'Claimant', value: '', required: true },
      { id: 'field-1', label: 'Amount', value: '', required: true },
      { id: 'field-2', label: 'Cost centre', value: '', required: true },
      { id: 'field-3', label: 'Period', value: '', required: true },
      { id: 'field-4', label: 'Receipt reference', value: '', required: true }
    ],
    focusedId: null,
    submitted: false,
    errors: []
  }
}

export function fieldRect(index: number): Rect {
  return {
    x: FORM.x + FORM.labelW,
    y: FORM.y + index * FORM.rowH,
    w: FORM.fieldW,
    h: 36
  }
}

export function submitRect(): Rect {
  return { x: FORM.x + FORM.labelW, y: FORM.y + 5 * FORM.rowH + 12, w: 132, h: 34 }
}

export function toolbarRects(): Record<string, Rect> {
  return {}
}

export function hitField(x: number, y: number): number | null {
  for (let i = 0; i < 5; i += 1) {
    const r = fieldRect(i)
    if (x >= r.x && x < r.x + r.w && y >= r.y && y < r.y + r.h) return i
  }
  return null
}

export function hitSubmit(x: number, y: number): boolean {
  const r = submitRect()
  return x >= r.x && x < r.x + r.w && y >= r.y && y < r.y + r.h
}

export function setField(state: FormState, index: number, value: string): FormState {
  const fields = state.fields.map((f, i) => (i === index ? { ...f, value } : f))
  return { ...state, fields, focusedId: fields[index]?.id ?? null, submitted: false, errors: [] }
}

export function submit(state: FormState): FormState {
  const missing = state.fields.filter((f) => f.required && f.value.trim() === '')
  if (missing.length > 0) {
    return {
      ...state,
      submitted: false,
      errors: missing.map((f) => `${f.label} is required`)
    }
  }
  return { ...state, submitted: true, errors: [] }
}
