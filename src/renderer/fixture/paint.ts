import type { Element } from '../../shared/types'
import type { Desktop } from './desktop'
import { ellipsize, type Ctx2D } from './ctx'
import { APP_ORDER, APP_TITLE, COLORS, DOCK, HEADER, WINDOW, dockRect } from './layout'
import { SHEET_COLS, SHEET_GRID, SHEET_ROWS, cellRect, cellRef } from './apps/sheet'
import { MAIL_LIST, messageRect } from './apps/mail'
import { FILE_LIST, FOLDER_LIST, fileRect, folderRect, visibleEntries } from './apps/files'
import { FORM, fieldRect, submitRect } from './apps/form'
import { SETTINGS, toggleRect } from './apps/settings'

function text(
  ctx: Ctx2D,
  value: string,
  x: number,
  y: number,
  // `COLORS` is `as const`, so without an explicit `string` here the parameter
  // is inferred as the literal type of `COLORS.text` and every other colour is
  // rejected.
  colour: string = COLORS.text,
  font = '13px sans-serif'
): void {
  ctx.fillStyle = colour
  ctx.font = font
  ctx.fillText(value, x, y)
}

function button(ctx: Ctx2D, el: Element): void {
  ctx.fillStyle = COLORS.panelAlt
  ctx.fillRect(el.rect.x, el.rect.y, el.rect.w, el.rect.h)
  ctx.strokeStyle = COLORS.border
  ctx.lineWidth = 1
  ctx.strokeRect(el.rect.x + 0.5, el.rect.y + 0.5, el.rect.w - 1, el.rect.h - 1)
  text(ctx, ellipsize(ctx, el.name, el.rect.w - 16), el.rect.x + 8, el.rect.y + el.rect.h / 2 + 4)
}

function dock(ctx: Ctx2D, desktop: Desktop): void {
  ctx.fillStyle = COLORS.panel
  ctx.fillRect(DOCK.x, DOCK.y, DOCK.w, DOCK.h)
  ctx.strokeStyle = COLORS.border
  ctx.beginPath()
  ctx.moveTo(DOCK.x + DOCK.w + 0.5, DOCK.y)
  ctx.lineTo(DOCK.x + DOCK.w + 0.5, DOCK.y + DOCK.h)
  ctx.stroke()

  APP_ORDER.forEach((app, i) => {
    const r = dockRect(i)
    const active = desktop.activeApp === app
    ctx.fillStyle = active ? COLORS.selection : COLORS.panel
    ctx.fillRect(r.x, r.y, r.w, r.h)
    if (active) {
      ctx.fillStyle = COLORS.accent
      ctx.fillRect(r.x, r.y, 3, r.h)
    }
    const initials = APP_TITLE[app].slice(0, 2)
    text(ctx, initials, r.x + r.w / 2 - 8, r.y + r.h / 2 + 5, active ? COLORS.white : COLORS.muted, '600 15px sans-serif')
  })
}

function header(ctx: Ctx2D, desktop: Desktop): void {
  ctx.fillStyle = COLORS.header
  ctx.fillRect(HEADER.x, HEADER.y, HEADER.w, HEADER.h)
  ctx.strokeStyle = COLORS.border
  ctx.beginPath()
  ctx.moveTo(0, HEADER.h + 0.5)
  ctx.lineTo(WINDOW.w, HEADER.h + 0.5)
  ctx.stroke()

  text(ctx, APP_TITLE[desktop.activeApp], 92, 26, COLORS.white, '600 14px sans-serif')
  text(ctx, 'fixture desktop · deterministic', 1180, 26, COLORS.muted, '12px sans-serif')
}

function sheetApp(ctx: Ctx2D, desktop: Desktop): void {
  // Column headers
  SHEET_COLS.forEach((letter, col) => {
    const r = cellRect(col, 1)
    ctx.fillStyle = COLORS.panelAlt
    ctx.fillRect(r.x, SHEET_GRID.y, r.w, SHEET_GRID.headerH)
    text(ctx, letter, r.x + r.w / 2 - 4, SHEET_GRID.y + 19, COLORS.muted, '600 12px sans-serif')
  })
  // Row numbers
  SHEET_ROWS.forEach((row) => {
    const r = cellRect(0, row)
    ctx.fillStyle = COLORS.panelAlt
    ctx.fillRect(SHEET_GRID.x, r.y, SHEET_GRID.headerW, r.h)
    text(ctx, String(row), SHEET_GRID.x + 16, r.y + 23, COLORS.muted, '12px sans-serif')
  })

  SHEET_ROWS.forEach((row) => {
    SHEET_COLS.forEach((_, col) => {
      const r = cellRect(col, row)
      const ref = cellRef(col, row)
      const selected = desktop.sheet.selected === ref
      ctx.fillStyle = selected ? COLORS.selection : COLORS.panel
      ctx.fillRect(r.x, r.y, r.w, r.h)
      ctx.strokeStyle = COLORS.border
      ctx.lineWidth = 1
      ctx.strokeRect(r.x + 0.5, r.y + 0.5, r.w - 1, r.h - 1)

      const value = desktop.sheet.cells[ref] ?? ''
      const isHeader = row === 1
      text(
        ctx,
        ellipsize(ctx, value, r.w - 14),
        r.x + 8,
        r.y + 23,
        isHeader ? COLORS.muted : COLORS.text,
        isHeader ? '600 12px sans-serif' : '13px sans-serif'
      )
    })
  })

  const sel = desktop.sheet.selected ?? '—'
  text(ctx, `selected: ${sel}`, 96, 800 - 24, COLORS.muted, '12px sans-serif')
}

function mailApp(ctx: Ctx2D, desktop: Desktop): void {
  desktop.mail.messages.slice(0, 8).forEach((m, i) => {
    const r = messageRect(i)
    const selected = desktop.mail.selectedId === m.id
    ctx.fillStyle = selected ? COLORS.selection : COLORS.panel
    ctx.fillRect(r.x, r.y, r.w, r.h)
    ctx.strokeStyle = COLORS.border
    ctx.lineWidth = 1
    ctx.strokeRect(r.x + 0.5, r.y + 0.5, r.w - 1, r.h - 1)
    if (!m.read) {
      ctx.fillStyle = COLORS.accent
      ctx.beginPath()
      ctx.arc(r.x + 14, r.y + 20, 4, 0, Math.PI * 2)
      ctx.fill()
    }
      text(
        ctx,
        ellipsize(ctx, m.subject, r.w - 40),
        r.x + 28,
        r.y + 22,
        m.read ? COLORS.text : COLORS.white,
        m.read ? '13px sans-serif' : '600 13px sans-serif'
      )
    text(ctx, ellipsize(ctx, m.from, r.w - 40), r.x + 28, r.y + 44, COLORS.muted, '12px sans-serif')
  })

  const detailX = MAIL_LIST.x + MAIL_LIST.w + 24
  const detailW = 1240 - detailX
  ctx.fillStyle = COLORS.panel
  ctx.fillRect(detailX, 128, detailW, 600)
  ctx.strokeStyle = COLORS.border
  ctx.strokeRect(detailX + 0.5, 128.5, detailW - 1, 599)

  const current = desktop.mail.messages.find((m) => m.id === desktop.mail.selectedId)
  if (current) {
    text(ctx, ellipsize(ctx, current.subject, detailW - 32), detailX + 16, 160, COLORS.white, '600 15px sans-serif')
    text(ctx, `from ${current.from}`, detailX + 16, 182, COLORS.muted, '12px sans-serif')
    const words = current.body.split(' ')
    let line = ''
    let y = 214
    for (const word of words) {
      const candidate = line === '' ? word : `${line} ${word}`
      if (ctx.measureText(candidate).width > detailW - 32) {
        text(ctx, line, detailX + 16, y, COLORS.text)
        y += 20
        line = word
      } else {
        line = candidate
      }
    }
    if (line) text(ctx, line, detailX + 16, y, COLORS.text)
  }
}

function filesApp(ctx: Ctx2D, desktop: Desktop): void {
  ctx.fillStyle = COLORS.panel
  ctx.fillRect(FOLDER_LIST.x, FOLDER_LIST.y, FOLDER_LIST.w, 300)
  text(ctx, 'FOLDERS', FOLDER_LIST.x + 12, FOLDER_LIST.y - 10, COLORS.muted, '600 11px sans-serif')

  desktop.files.folders.forEach((folder, i) => {
    const r = folderRect(i)
    const active = desktop.files.currentFolder === folder
    ctx.fillStyle = active ? COLORS.selection : COLORS.panel
    ctx.fillRect(r.x, r.y, r.w, r.h)
    ctx.strokeStyle = COLORS.border
    ctx.strokeRect(r.x + 0.5, r.y + 0.5, r.w - 1, r.h - 1)
    text(ctx, ellipsize(ctx, folder, r.w - 20), r.x + 10, r.y + 22, active ? COLORS.white : COLORS.text)
  })

  const entries = visibleEntries(desktop.files)
  text(ctx, `FILES IN ${desktop.files.currentFolder.toUpperCase()}`, FILE_LIST.x + 12, FILE_LIST.y - 10, COLORS.muted, '600 11px sans-serif')
  entries.forEach((entry, i) => {
    const r = fileRect(i)
    const selected = desktop.files.selectedId === entry.id
    ctx.fillStyle = selected ? COLORS.selection : COLORS.panel
    ctx.fillRect(r.x, r.y, r.w, r.h)
    ctx.strokeStyle = COLORS.border
    ctx.strokeRect(r.x + 0.5, r.y + 0.5, r.w - 1, r.h - 1)
    text(ctx, ellipsize(ctx, entry.name, r.w - 20), r.x + 10, r.y + 22, selected ? COLORS.white : COLORS.text)
  })
  if (entries.length === 0) {
    text(ctx, '(this folder is empty)', FILE_LIST.x + 12, FILE_LIST.y + 22, COLORS.muted, '13px sans-serif')
  }

  text(ctx, `${desktop.files.entries.length} files in total`, FILE_LIST.x, FILE_LIST.y + 340, COLORS.muted, '12px sans-serif')
}

function formApp(ctx: Ctx2D, desktop: Desktop): void {
  desktop.form.fields.forEach((f, i) => {
    const r = fieldRect(i)
    text(ctx, f.label, FORM.x, r.y + 23, COLORS.text)
    ctx.fillStyle = COLORS.panel
    ctx.fillRect(r.x, r.y, r.w, r.h)
    ctx.strokeStyle = desktop.form.focusedId === f.id ? COLORS.accent : COLORS.border
    ctx.lineWidth = desktop.form.focusedId === f.id ? 2 : 1
    ctx.strokeRect(r.x + 0.5, r.y + 0.5, r.w - 1, r.h - 1)
    ctx.lineWidth = 1
    text(ctx, ellipsize(ctx, f.value, r.w - 18), r.x + 9, r.y + 23, f.value ? COLORS.text : COLORS.muted)
  })

  const s = submitRect()
  ctx.fillStyle = desktop.form.submitted ? COLORS.ok : COLORS.accent
  ctx.fillRect(s.x, s.y, s.w, s.h)
  text(ctx, 'Submit claim', s.x + 18, s.y + 22, '#08131f', '600 13px sans-serif')

  if (desktop.form.submitted) {
    text(ctx, 'Claim submitted.', FORM.x, s.y + 70, COLORS.ok, '600 13px sans-serif')
  }
  desktop.form.errors.forEach((err, i) => {
    text(ctx, `! ${err}`, FORM.x, s.y + 70 + i * 18, COLORS.danger, '12px sans-serif')
  })
}

function settingsApp(ctx: Ctx2D, desktop: Desktop): void {
  desktop.settings.toggles.forEach((t, i) => {
    const r = toggleRect(i)
    text(ctx, t.label, SETTINGS.x, r.y + 19, COLORS.text)
    ctx.fillStyle = t.value ? COLORS.accent : COLORS.panelAlt
    ctx.fillRect(r.x, r.y, r.w, r.h)
    ctx.strokeStyle = COLORS.border
    ctx.strokeRect(r.x + 0.5, r.y + 0.5, r.w - 1, r.h - 1)
    const knobX = t.value ? r.x + r.w - 24 : r.x + 4
    ctx.fillStyle = COLORS.white
    ctx.fillRect(knobX, r.y + 4, 20, r.h - 8)
    text(ctx, t.value ? 'on' : 'off', r.x + r.w + 14, r.y + 19, t.value ? COLORS.ok : COLORS.muted, '12px sans-serif')
  })
}

/** Draw the whole desktop. Used by the Electron window and by the CI scorer alike. */
export function paint(ctx: Ctx2D, desktop: Desktop): void {
  ctx.fillStyle = COLORS.window
  ctx.fillRect(0, 0, WINDOW.w, WINDOW.h)

  header(ctx, desktop)
  dock(ctx, desktop)

  switch (desktop.activeApp) {
    case 'sheet':
      sheetApp(ctx, desktop)
      break
    case 'mail':
      mailApp(ctx, desktop)
      break
    case 'files':
      filesApp(ctx, desktop)
      break
    case 'form':
      formApp(ctx, desktop)
      break
    case 'settings':
      settingsApp(ctx, desktop)
      break
  }

  // Toolbar buttons sit above app chrome.
  for (const el of desktop.elements()) {
    if (el.role === 'button') button(ctx, el)
  }

  // A faint cursor marker so a human watcher can see where the agent last acted.
  const last = desktop.log[desktop.log.length - 1]
  if (last) {
    text(ctx, `last: ${last}`, 92, WINDOW.h - 8, COLORS.muted, '11px monospace')
  }
}
