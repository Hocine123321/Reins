import { describe, expect, it } from 'vitest'
import { Desktop } from '../src/renderer/fixture/desktop'
import { TASKS } from '../src/tasks/tasks'
import { MockProvider } from '../src/providers/mock'
import { renderToDataUrl } from '../src/renderer/fixture/renderNode'

describe('the fixture desktop', () => {
  it('renders a real PNG', () => {
    const desktop = new Desktop()
    const dataUrl = renderToDataUrl(desktop)
    expect(dataUrl.startsWith('data:image/png;base64,')).toBe(true)
    // A blank canvas compresses to almost nothing; a drawn desktop does not.
    expect(dataUrl.length).toBeGreaterThan(5000)
  })

  it('switches apps from the dock', () => {
    const desktop = new Desktop()
    const mail = desktop.find('Mail')
    expect(mail).not.toBeNull()
    const outcome = desktop.click(mail!.rect.x + 4, mail!.rect.y + 4)
    expect(outcome.ok).toBe(true)
    expect(desktop.activeApp).toBe('mail')
  })

  it('refuses to type while a modifier is held', () => {
    const desktop = new Desktop()
    desktop.pressKey('ctrl')
    const outcome = desktop.typeText('4120')
    expect(outcome.ok).toBe(false)
    expect(outcome.note).toMatch(/release/)
    desktop.pressKey('escape')
    expect(desktop.heldKeys).toHaveLength(0)
    expect(desktop.typeText('4120').ok).toBe(true)
  })

  it('counts a click that changes nothing as a misclick', () => {
    const desktop = new Desktop()
    const before = desktop.noChangeClicks
    desktop.click(5, 795)
    expect(desktop.noChangeClicks).toBeGreaterThan(before)
  })

  it('writes into the selected cell', () => {
    const desktop = new Desktop()
    const b2 = desktop.byRef('cell-B2')
    expect(b2).not.toBeNull()
    desktop.click(b2!.rect.x + 4, b2!.rect.y + 4)
    const typed = desktop.typeText('4120')
    expect(typed.ok).toBe(true)
    expect(desktop.sheet.cells['B2']).toBe('4120')
  })

  it('moves the total button when the task asks for it', () => {
    const desktop = new Desktop()
    desktop.motion = [{ afterStep: 1, id: 'btn-total', dx: 150, dy: 0 }]
    const before = desktop.byRef('btn-total')!.rect.x
    desktop.applyStep(1)
    const after = desktop.byRef('btn-total')!.rect.x
    expect(after).toBe(before + 150)
    // The old position must no longer be a control.
    const stale = desktop.click(before + 10, desktop.byRef('btn-total')!.rect.y + 10)
    expect(stale.ok).toBe(false)
  })
})

describe('the task suite', () => {
  it('is twenty tasks across every failure category', () => {
    expect(TASKS).toHaveLength(20)
    const categories = new Set(TASKS.map((t) => t.category))
    expect(categories.size).toBe(7)
  })

  it('has a valid script for every task', () => {
    for (const task of TASKS) {
      const errors = MockProvider.validate(task.script)
      expect(errors, `${task.id}: ${errors.join('; ')}`).toEqual([])
    }
  })

  it('starts every task in a state that has not already passed', () => {
    // A task whose check passes before the agent does anything is not a task.
    for (const task of TASKS) {
      const desktop = new Desktop()
      desktop.reset()
      task.setup?.(desktop)
      if (task.motion) desktop.motion = task.motion.map((m) => ({ ...m }))
      const result = task.check(desktop.snapshot())
      expect(result.pass, `${task.id} passes with no work done`).toBe(false)
    }
  })
})
