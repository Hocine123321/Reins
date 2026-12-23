import type { ActResult, Command, Element, Executor, ExecutorCapability, Screenshot } from '../../shared/types'
import { formatCommand } from '../../shared/dsl'
import { Desktop } from '../../renderer/fixture/desktop'
import { changesBetween } from '../../renderer/fixture/undo'
import { taskById } from '../../tasks/tasks'
import type { Task } from '../../tasks/tasks'

export type Renderer = (desktop: Desktop) => string

/**
 * The fixture executor.
 *
 * Wraps the in-app desktop and exposes it through the same interface a real
 * machine would. The runtime cannot tell this apart from a Linux desktop, which
 * is what makes the harness portable: only this file knows the difference.
 */
export class FixtureExecutor implements Executor {
  readonly id = 'fixture'
  readonly label = 'Fixture desktop (deterministic)'

  readonly desktop = new Desktop()
  private task: Task | undefined
  private cached: { fingerprint: string; dataUrl: string } | null = null

  /** The task the fixture is currently set up for, so a scripted provider can follow it. */
  get currentTask(): Task | undefined {
    return this.task
  }

  constructor(private readonly render: Renderer) {}

  async capability(): Promise<ExecutorCapability> {
    return {
      kind: 'fixture',
      capture: 'in-process canvas (deterministic, no display needed)',
      input: 'direct state dispatch',
      checks: [
        { label: 'Capture tool', ok: true, detail: 'in-process canvas — deterministic, no display needed' },
        { label: 'Input tool', ok: true, detail: 'direct state dispatch on the fixture desktop' }
      ],
      problems: []
    }
  }

  async reset(taskId: string): Promise<void> {
    this.desktop.reset()
    this.cached = null
    this.task = taskById(taskId)
    this.task?.setup?.(this.desktop)
    if (this.task?.motion) this.desktop.motion = this.task.motion.map((m) => ({ ...m }))
  }

  async screenshot(): Promise<Screenshot> {
    // Rendering a 1280×800 PNG per step is the bulk of a suite's cost, and most
    // steps do not change the screen. Reuse the last frame when the desktop is
    // byte-identical — it genuinely is the same picture.
    const fingerprint = this.desktop.fingerprint()
    if (this.cached === null || this.cached.fingerprint !== fingerprint) {
      this.cached = { fingerprint, dataUrl: this.render(this.desktop) }
    }

    return {
      dataUrl: this.cached.dataUrl,
      width: 1280,
      height: 800,
      frameId: this.desktop.frameId,
      at: Date.now()
    }
  }

  async elements(): Promise<Element[]> {
    return this.desktop.elements()
  }

  async act(cmd: Command): Promise<ActResult> {
    const before = this.desktop.snapshot()
    const result = this.perform(cmd)
    // Record the prior value of every cell, field and toggle the action
    // changed, plus the folder of every file it moved.
    this.desktop.record(formatCommand(cmd), changesBetween(before, this.desktop.snapshot()))
    return result
  }

  private perform(cmd: Command): ActResult {
    const frameId = this.desktop.frameId
    const fail = (note: string): ActResult => ({ ok: false, note, frameId })

    switch (cmd.verb) {
      case 'click': {
        const times = cmd.times ?? 1
        let outcome = this.desktop.click(cmd.x, cmd.y, cmd.button ?? 'left')
        for (let i = 1; i < times && outcome.ok; i += 1) {
          outcome = this.desktop.click(cmd.x, cmd.y, cmd.button ?? 'left')
        }
        return { ok: outcome.ok, note: outcome.note, frameId: this.desktop.frameId }
      }

      case 'double':
        return this.wrap(this.desktop.click(cmd.x, cmd.y))

      case 'move':
        return { ok: true, note: `moved to ${cmd.x},${cmd.y}`, frameId }

      case 'drag':
        return fail('drag is not modelled by the fixture')

      case 'scroll': {
        const outcome = this.desktop.scroll(cmd.x, cmd.y, cmd.dy)
        return { ok: outcome.ok, note: outcome.note, frameId: this.desktop.frameId }
      }

      case 'type': {
        const outcome = this.desktop.typeText(cmd.text, cmd.target)
        return { ok: outcome.ok, note: outcome.note, frameId: this.desktop.frameId }
      }

      case 'key': {
        const outcome = this.desktop.pressKey(cmd.keys)
        return { ok: outcome.ok, note: outcome.note, frameId: this.desktop.frameId }
      }

      case 'release': {
        const held = this.desktop.heldKeys.length
        this.desktop.heldKeys = []
        return { ok: true, note: held > 0 ? `released ${held} key(s)` : 'nothing was held', frameId }
      }

      case 'wait':
        return { ok: true, note: `waited ${cmd.ms}ms`, frameId }

      case 'find': {
        const found = this.desktop.find(cmd.description)
        return found
          ? { ok: true, note: `found #${found.id} "${found.name}"`, frameId }
          : fail(`no control matching "${cmd.description}"`)
      }

      case 'press': {
        const el = this.desktop.byRef(cmd.target)
        if (!el) return fail(`no element ${cmd.target}`)
        const outcome = this.desktop.click(el.rect.x + el.rect.w / 2, el.rect.y + el.rect.h / 2)
        return { ok: outcome.ok, note: outcome.note, frameId: this.desktop.frameId }
      }

      case 'focus': {
        const el = this.desktop.byRef(cmd.target)
        if (!el) return fail(`no element ${cmd.target}`)
        const outcome = this.desktop.click(el.rect.x + el.rect.w / 2, el.rect.y + el.rect.h / 2)
        return { ok: outcome.ok, note: `focused ${el.id}: ${outcome.note}`, frameId: this.desktop.frameId }
      }

      case 'done':
        return { ok: true, note: `done: ${cmd.summary}`, frameId }

      case 'abort':
        return { ok: true, note: `aborted: ${cmd.reason}`, frameId }

      default:
        // Annotation verbs draw on the overlay, not on the fixture desktop.
        return { ok: true, note: `no fixture effect: ${formatCommand(cmd)}`, frameId }
    }
  }

  private wrap(outcome: { ok: boolean; note: string }): ActResult {
    return { ok: outcome.ok, note: outcome.note, frameId: this.desktop.frameId }
  }

  async snapshot(): Promise<unknown> {
    return this.desktop.snapshot()
  }

  async describe(): Promise<string> {
    const d = this.desktop
    const lines: string[] = []
    lines.push(`app: ${d.activeApp}`)
    for (const el of d.elements()) {
      if (el.role === 'dock') continue
      const value = valueFor(d, el.id)
      lines.push(`#${el.id} ${el.role} "${el.name}"${value === null ? '' : ` = ${value}`}`)
    }
    lines.push('files:')
    for (const e of d.files.entries) lines.push(`  ${e.name} (${e.folder})`)
    lines.push(`form submitted: ${d.form.submitted}`)
    return lines.join('\n')
  }

  async stats(): Promise<{ noChangeClicks: number; interrupts: number }> {
    return { noChangeClicks: this.desktop.noChangeClicks, interrupts: this.desktop.interrupts }
  }

  async tick(step: number): Promise<void> {
    this.desktop.applyStep(step)
    this.task?.onStep?.(step, this.desktop)
  }
}

function valueFor(d: Desktop, id: string): string | null {
  if (id.startsWith('cell-')) {
    const ref = id.slice('cell-'.length)
    return d.sheet.cells[ref] ?? '(empty)'
  }
  if (id.startsWith('field-')) {
    const index = Number(id.slice('field-'.length))
    return d.form.fields[index]?.value || '(empty)'
  }
  if (id.startsWith('toggle-')) {
    const t = d.settings.toggles.find((x) => x.id === id)
    return t ? (t.value ? 'on' : 'off') : null
  }
  if (id.startsWith('folder-')) {
    const folder = id.slice('folder-'.length)
    return folder === d.files.currentFolder ? 'current' : null
  }
  if (id.startsWith('file-')) {
    const fileId = id.slice('file-'.length)
    const entry = d.files.entries.find((e) => e.id === fileId)
    if (!entry) return null
    return entry.folder === d.files.currentFolder ? (d.files.selectedId === fileId ? 'selected' : 'visible') : `in ${entry.folder}`
  }
  if (id.startsWith('mail-')) {
    const mailId = id.slice('mail-'.length)
    const m = d.mail.messages.find((x) => x.id === mailId)
    return m ? (m.read ? 'read' : 'unread') : null
  }
  return null
}
