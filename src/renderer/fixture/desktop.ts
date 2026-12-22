import type { AppId, Element, Rect, UndoChange, UndoEntry } from '../../shared/types'
import { APP_ORDER, APP_TITLE, CONTENT, dockRect, contains } from './layout'
import * as sheet from './apps/sheet'
import * as mail from './apps/mail'
import * as files from './apps/files'
import * as form from './apps/form'
import * as settings from './apps/settings'

export interface Motion {
  /** Move the target after this many completed steps. */
  afterStep: number
  id: string
  dx: number
  dy: number
}

export interface ActOutcome {
  ok: boolean
  note: string
}

export interface DesktopSnapshot {
  activeApp: AppId
  sheet: sheet.SheetState
  mail: mail.MailState
  files: files.FilesState
  form: form.FormState
  settings: settings.SettingsState
  log: string[]
}

/**
 * The fixture desktop: a real, stateful, clickable surface.
 *
 * It exists so that harness quality can be measured deterministically, with no
 * display and no model. It is a test fixture, not a product.
 */
export class Desktop {
  frameId = 0
  step = 0
  activeApp: AppId = 'sheet'

  sheet: sheet.SheetState = sheet.createSheet()
  mail: mail.MailState = mail.createMail()
  files: files.FilesState = files.createFiles()
  form: form.FormState = form.createForm()
  settings: settings.SettingsState = settings.createSettings()

  log: string[] = []
  noChangeClicks = 0
  interrupts = 0
  heldKeys: string[] = []

  /** The undo journal of the run: one entry per action that changed a value. */
  journal: UndoEntry[] = []

  motion: Motion[] = []
  private offsets: Record<string, { dx: number; dy: number }> = {}

  reset(): void {
    this.frameId += 1
    this.step = 0
    this.activeApp = 'sheet'
    this.sheet = sheet.createSheet()
    this.mail = mail.createMail()
    this.files = files.createFiles()
    this.form = form.createForm()
    this.settings = settings.createSettings()
    this.log = []
    this.noChangeClicks = 0
    this.interrupts = 0
    this.heldKeys = []
    this.motion = []
    this.offsets = {}
    this.journal = []
  }

  /**
   * Record one action's prior values, so the action can be undone.
   *
   * An action that changed none of the values an agent sets is not journalled:
   * a click that only moved the selection has nothing to revert.
   */
  record(action: string, changes: UndoChange[]): void {
    if (changes.length === 0) return
    this.journal.push({ action, changes })
  }

  /**
   * Revert the most recent action using the prior values it recorded.
   *
   * The changes are applied in reverse order, and the entry is popped whether
   * or not anything visible changed. Returns the reverted entry, or null when
   * the journal is empty.
   */
  undoLast(): UndoEntry | null {
    const entry = this.journal.pop()
    if (!entry) return null

    for (let i = entry.changes.length - 1; i >= 0; i -= 1) {
      const change = entry.changes[i]
      if (!change) continue

      switch (change.kind) {
        case 'cell': {
          const selected = this.sheet.selected
          this.sheet = { ...sheet.setCell(this.sheet, change.target, change.before), selected }
          break
        }

        case 'field': {
          this.form = form.setField(this.form, Number(change.target), change.before)
          break
        }

        case 'toggle': {
          const index = this.settings.toggles.findIndex((t) => t.id === change.target)
          const want = change.before === 'on'
          if (index >= 0 && this.settings.toggles[index]?.value !== want) {
            this.settings = settings.flip(this.settings, index)
          }
          break
        }

        case 'file': {
          this.files = {
            ...this.files,
            entries: this.files.entries.map((e) =>
              e.id === change.target ? { ...e, folder: change.before } : e
            )
          }
          break
        }
      }
    }

    this.frameId += 1
    this.log.push(`undo: ${entry.action}`)
    return entry
  }

  /** Fire fixture-side effects that happen between steps. */
  applyStep(step: number): void {
    this.step = step
    for (const m of this.motion) {
      if (m.afterStep === step) {
        const current = this.offsets[m.id] ?? { dx: 0, dy: 0 }
        this.offsets[m.id] = { dx: current.dx + m.dx, dy: current.dy + m.dy }
        this.log.push(`fixture: ${m.id} moved`)
      }
    }
  }

  private placed(id: string, base: Rect): Rect {
    const off = this.offsets[id]
    if (!off) return base
    return { x: base.x + off.dx, y: base.y + off.dy, w: base.w, h: base.h }
  }

  elements(): Element[] {
    const out: Element[] = []

    // Dock. Listed first so content wins any overlap on hit-test.
    APP_ORDER.forEach((app, i) => {
      out.push({
        id: `dock-${app}`,
        app,
        role: 'dock',
        name: APP_TITLE[app],
        rect: dockRect(i)
      })
    })

    switch (this.activeApp) {
      case 'sheet': {
        const tb = sheet.toolbarRects()
        const clear = tb['btn-clear']
        const total = tb['btn-total']
        if (clear) out.push({ id: 'btn-clear', app: 'sheet', role: 'button', name: 'Clear cell', rect: this.placed('btn-clear', clear) })
        if (total) out.push({ id: 'btn-total', app: 'sheet', role: 'button', name: 'Total column B', rect: this.placed('btn-total', total) })
        sheet.SHEET_ROWS.forEach((row) => {
          sheet.SHEET_COLS.forEach((_, col) => {
            const ref = sheet.cellRef(col, row)
            out.push({
              id: `cell-${ref}`,
              app: 'sheet',
              role: 'cell',
              name: `cell ${ref}`,
              rect: this.placed(`cell-${ref}`, sheet.cellRect(col, row))
            })
          })
        })
        break
      }

      case 'mail': {
        const tb = mail.toolbarRects()
        const compose = tb['btn-compose']
        const markread = tb['btn-markread']
        if (compose) out.push({ id: 'btn-compose', app: 'mail', role: 'button', name: 'Compose', rect: this.placed('btn-compose', compose) })
        if (markread) out.push({ id: 'btn-markread', app: 'mail', role: 'button', name: 'Mark read', rect: this.placed('btn-markread', markread) })
        this.mail.messages.slice(0, 8).forEach((m, i) => {
          out.push({
            id: `mail-${m.id}`,
            app: 'mail',
            role: 'row',
            name: m.subject,
            rect: this.placed(`mail-${m.id}`, mail.messageRect(i))
          })
        })
        break
      }

      case 'files': {
        const tb = files.toolbarRects()
        const nf = tb['btn-newfolder']
        const mv = tb['btn-move']
        if (nf) out.push({ id: 'btn-newfolder', app: 'files', role: 'button', name: 'New folder', rect: this.placed('btn-newfolder', nf) })
        if (mv) out.push({ id: 'btn-move', app: 'files', role: 'button', name: 'Move selected', rect: this.placed('btn-move', mv) })
        this.files.folders.forEach((folder, i) => {
          out.push({
            id: `folder-${folder}`,
            app: 'files',
            role: 'row',
            name: `Folder ${folder}`,
            rect: this.placed(`folder-${folder}`, files.folderRect(i))
          })
        })
        files.visibleEntries(this.files).forEach((entry, i) => {
          out.push({
            id: `file-${entry.id}`,
            app: 'files',
            role: 'row',
            name: entry.name,
            rect: this.placed(`file-${entry.id}`, files.fileRect(i))
          })
        })
        break
      }

      case 'form': {
        this.form.fields.forEach((f, i) => {
          out.push({
            id: f.id,
            app: 'form',
            role: 'field',
            name: f.label,
            rect: this.placed(f.id, form.fieldRect(i))
          })
        })
        out.push({ id: 'btn-submit', app: 'form', role: 'button', name: 'Submit claim', rect: this.placed('btn-submit', form.submitRect()) })
        break
      }

      case 'settings': {
        this.settings.toggles.forEach((t, i) => {
          out.push({
            id: t.id,
            app: 'settings',
            role: 'toggle',
            name: t.label,
            rect: this.placed(t.id, settings.toggleRect(i))
          })
        })
        break
      }
    }

    return out
  }

  /** Every control whose rect contains the point; the last one wins. */
  private hit(x: number, y: number): Element | null {
    const candidates = this.elements().filter((e) => contains(e.rect, x, y))
    return candidates.length > 0 ? (candidates[candidates.length - 1] ?? null) : null
  }

  find(description: string): Element | null {
    const needle = description.toLowerCase().trim()
    if (needle === '') return null
    const els = this.elements()
    return (
      els.find((e) => e.name.toLowerCase() === needle) ??
      els.find((e) => e.id.toLowerCase() === needle) ??
      els.find((e) => e.name.toLowerCase().includes(needle)) ??
      els.find((e) => e.id.toLowerCase().includes(needle)) ??
      null
    )
  }

  /**
   * Resolve an element reference from the model.
   *
   * `#3` is an index into the element list the model was shown; `#cell-B2` is a
   * stable id. Ids are preferred: a named control survives a layout change.
   */
  byRef(ref: string): Element | null {
    const cleaned = ref.replace(/^#/, '')
    const els = this.elements()
    if (/^\d+$/.test(cleaned)) {
      const index = Number(cleaned)
      return els[index] ?? null
    }
    return els.find((e) => e.id === cleaned) ?? null
  }

  click(x: number, y: number, button: 'left' | 'right' | 'middle' = 'left'): ActOutcome {
    const target = this.hit(x, y)
    if (!target) {
      this.noChangeClicks += 1
      this.log.push(`click ${x},${y} — nothing there`)
      return { ok: false, note: `no control at ${x},${y}` }
    }
    if (button !== 'left') {
      this.log.push(`click ${x},${y} ${button} on ${target.id} — no context menu in the fixture`)
      return { ok: false, note: `${button} click has no effect in the fixture` }
    }

    const before = this.fingerprint()
    const note = this.dispatch(target)
    this.frameId += 1
    if (this.fingerprint() === before) {
      // Hitting a real control that was already in that state is not a
      // misclick — clicking an already-selected cell changes nothing and that
      // is the correct outcome. Only a click that lands on nothing counts.
      this.log.push(`${target.id} — ${note} (no visible change)`)
      return { ok: true, note: `${note}; nothing needed to change` }
    }
    this.log.push(`${target.id} — ${note}`)
    return { ok: true, note }
  }

  private dispatch(target: Element): string {
    const id = target.id

    if (id.startsWith('dock-')) {
      const app = id.slice('dock-'.length) as AppId
      if (this.activeApp === app) return `already in ${APP_TITLE[app]}`
      this.activeApp = app
      return `switched to ${APP_TITLE[app]}`
    }

    if (id.startsWith('cell-')) {
      this.sheet = { ...this.sheet, selected: id.slice('cell-'.length) }
      return `selected ${id.slice('cell-'.length)}`
    }

    if (id === 'btn-clear') {
      const ref = this.sheet.selected
      if (!ref) return 'no cell selected'
      this.sheet = sheet.setCell(this.sheet, ref, '')
      return `cleared ${ref}`
    }

    if (id === 'btn-total') {
      const total = sheet.columnTotal(this.sheet, 1, 2, 5)
      this.sheet = sheet.setCell(this.sheet, 'B6', String(total))
      return `B6 set to ${total}`
    }

    if (id.startsWith('mail-')) {
      const mailId = id.slice('mail-'.length)
      this.mail = {
        ...this.mail,
        selectedId: mailId,
        messages: this.mail.messages.map((m) => (m.id === mailId ? { ...m, read: true } : m))
      }
      return `opened ${mailId}`
    }

    if (id === 'btn-compose') return 'compose has no effect in the fixture'
    if (id === 'btn-markread') {
      const unread = this.mail.messages.filter((m) => !m.read)
      if (unread.length === 0) return 'nothing unread'
      this.mail = { ...this.mail, messages: this.mail.messages.map((m) => ({ ...m, read: true })) }
      return `marked ${unread.length} read`
    }

    if (id.startsWith('folder-')) {
      const folder = id.slice('folder-'.length)
      this.files = { ...this.files, currentFolder: folder, selectedId: null }
      return `opened folder ${folder}`
    }

    if (id.startsWith('file-')) {
      this.files = { ...this.files, selectedId: id.slice('file-'.length) }
      return `selected ${target.name}`
    }

    if (id === 'btn-newfolder') return 'new folder has no effect in the fixture'
    if (id === 'btn-move') {
      const dest = this.files.folders.find((f) => f === 'Region Q1') ?? null
      if (!this.files.selectedId) return 'nothing selected to move'
      if (!dest) return 'no destination folder'
      const selected = this.files.selectedId
      this.files = files.moveSelected(this.files, dest)
      return `moved ${selected} to ${dest}`
    }

    if (id.startsWith('field-')) {
      const index = Number(id.slice('field-'.length))
      this.form = { ...this.form, focusedId: id, submitted: false }
      return `focused ${target.name}`
    }

    if (id === 'btn-submit') {
      const next = form.submit(this.form)
      this.form = next
      return next.submitted ? 'claim submitted' : `cannot submit: ${next.errors.join(', ')}`
    }

    if (id.startsWith('toggle-')) {
      const index = this.settings.toggles.findIndex((t) => t.id === id)
      if (index < 0) return 'unknown toggle'
      this.settings = settings.flip(this.settings, index)
      const now = this.settings.toggles[index]
      return `${target.name} is now ${now?.value ? 'on' : 'off'}`
    }

    return 'no handler'
  }

  typeText(text: string, targetRef?: string): ActOutcome {
    // The protocol rule, enforced rather than requested.
    if (this.heldKeys.length > 0) {
      return { ok: false, note: `refusing to type while ${this.heldKeys.join('+')} is held; send "release" first` }
    }

    if (targetRef) {
      const el = this.byRef(targetRef)
      if (!el) return { ok: false, note: `no element ${targetRef}` }
      if (el.role !== 'field' && el.role !== 'cell') {
        const opened = this.click(el.rect.x + el.rect.w / 2, el.rect.y + el.rect.h / 2)
        return { ok: false, note: `${opened.note}; ${el.id} does not take text` }
      }
      const opened = this.click(el.rect.x + el.rect.w / 2, el.rect.y + el.rect.h / 2)
      if (!opened.ok) return { ok: false, note: opened.note }
    }

    this.frameId += 1

    if (this.activeApp === 'sheet') {
      const ref = this.sheet.selected
      if (!ref) return { ok: false, note: 'no cell selected' }
      this.sheet = sheet.setCell(this.sheet, ref, text)
      this.log.push(`typed "${text}" into ${ref}`)
      return { ok: true, note: `${ref} = ${text}` }
    }

    if (this.activeApp === 'form') {
      const focused = this.form.focusedId
      if (!focused) return { ok: false, note: 'no field focused' }
      const index = Number(focused.slice('field-'.length))
      this.form = form.setField(this.form, index, text)
      this.log.push(`typed "${text}" into ${focused}`)
      return { ok: true, note: `${focused} = ${text}` }
    }

    return { ok: false, note: `nothing to type into in ${APP_TITLE[this.activeApp]}` }
  }

  pressKey(keys: string): ActOutcome {
    const parts = keys.toLowerCase().split('+')
    const isModifierOnly = parts.every((p) => ['ctrl', 'shift', 'alt', 'cmd', 'meta', 'super'].includes(p))
    if (isModifierOnly) {
      for (const p of parts) if (!this.heldKeys.includes(p)) this.heldKeys.push(p)
      return { ok: true, note: `holding ${this.heldKeys.join('+')}` }
    }

    if (parts.length === 1 && parts[0] === 'escape') {
      this.heldKeys = []
      return { ok: true, note: 'released everything' }
    }

    this.frameId += 1

    if (parts.length === 2 && ['ctrl', 'cmd', 'meta'].includes(parts[0] ?? '') && parts[1] === 'tab') {
      const i = APP_ORDER.indexOf(this.activeApp)
      const next = APP_ORDER[(i + 1) % APP_ORDER.length]
      if (next) this.activeApp = next
      return { ok: true, note: `switched to ${next ? APP_TITLE[next] : '?'}` }
    }

    if (parts.length === 1 && parts[0] === 'tab') {
      if (this.activeApp === 'form') {
        const current = this.form.focusedId
        const index = current ? Number(current.slice('field-'.length)) : -1
        const next = Math.min(index + 1, this.form.fields.length - 1)
        this.form = { ...this.form, focusedId: `field-${next}` }
        return { ok: true, note: `focused field-${next}` }
      }
      return { ok: true, note: 'tab moved focus' }
    }

    if (parts.length === 1 && parts[0] === 'return') {
      if (this.activeApp === 'form') {
        this.form = form.submit(this.form)
        return { ok: true, note: this.form.submitted ? 'claim submitted' : 'submission refused' }
      }
      return { ok: true, note: 'return has no effect here' }
    }

    return { ok: false, note: `key ${keys} has no effect in the fixture` }
  }

  scroll(x: number, y: number, dy: number): ActOutcome {
    if (this.activeApp === 'mail' && x >= mail.MAIL_LIST.x && x < mail.MAIL_LIST.x + mail.MAIL_LIST.w) {
      this.frameId += 1
      return { ok: true, note: `scrolled the message list by ${dy}` }
    }
    return { ok: false, note: 'nothing scrolls there' }
  }

  fingerprint(): string {
    return JSON.stringify({
      activeApp: this.activeApp,
      sheet: this.sheet,
      mail: this.mail.messages.map((m) => [m.id, m.read]),
      mailSelected: this.mail.selectedId,
      files: this.files.entries.map((e) => [e.id, e.folder]),
      filesFolder: this.files.currentFolder,
      filesSelected: this.files.selectedId,
      form: this.form.fields.map((f) => f.value),
      submitted: this.form.submitted,
      settings: this.settings.toggles.map((t) => t.value),
      offsets: this.offsets
    })
  }

  snapshot(): DesktopSnapshot {
    return {
      activeApp: this.activeApp,
      sheet: this.sheet,
      mail: this.mail,
      files: this.files,
      form: this.form,
      settings: this.settings,
      log: this.log
    }
  }
}

export const CONTENT_RECT = CONTENT
