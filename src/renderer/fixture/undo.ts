import type { DesktopSnapshot } from './desktop'
import type { UndoChange } from '../../shared/types'

/**
 * The prior values an action changed.
 *
 * Only the values an agent sets are recorded: cells, form fields, settings
 * toggles, and the folder of every file it moves. Selection and the active
 * app change constantly and are not values the agent set, so an action that
 * changed none of these is not journalled.
 */
export function changesBetween(before: DesktopSnapshot, after: DesktopSnapshot): UndoChange[] {
  const changes: UndoChange[] = []

  // Cells.
  const refs = new Set([...Object.keys(before.sheet.cells), ...Object.keys(after.sheet.cells)])
  for (const ref of [...refs].sort()) {
    const was = before.sheet.cells[ref] ?? ''
    const now = after.sheet.cells[ref] ?? ''
    if (was !== now) {
      changes.push({ kind: 'cell', target: ref, what: `cell ${ref}`, before: was, after: now })
    }
  }

  // Form fields.
  const fieldCount = Math.max(before.form.fields.length, after.form.fields.length)
  for (let i = 0; i < fieldCount; i += 1) {
    const was = before.form.fields[i]?.value ?? ''
    const now = after.form.fields[i]?.value ?? ''
    if (was !== now) {
      const label = before.form.fields[i]?.label ?? after.form.fields[i]?.label ?? `field ${i}`
      changes.push({ kind: 'field', target: String(i), what: `field ${label}`, before: was, after: now })
    }
  }

  // Settings toggles.
  const toggleCount = Math.max(before.settings.toggles.length, after.settings.toggles.length)
  for (let i = 0; i < toggleCount; i += 1) {
    const was = before.settings.toggles[i]
    const now = after.settings.toggles[i]
    if (was && now && was.value !== now.value) {
      changes.push({
        kind: 'toggle',
        target: was.id,
        what: `toggle ${was.label}`,
        before: was.value ? 'on' : 'off',
        after: now.value ? 'on' : 'off'
      })
    }
  }

  // The folder of every file before a move.
  for (const was of before.files.entries) {
    const now = after.files.entries.find((e) => e.id === was.id)
    if (now && now.folder !== was.folder) {
      changes.push({
        kind: 'file',
        target: was.id,
        what: `file ${was.name}`,
        before: was.folder,
        after: now.folder
      })
    }
  }

  return changes
}
