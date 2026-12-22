import { describe, expect, it } from 'vitest'
import { FixtureExecutor } from '../src/main/executors/fixture'
import { renderToDataUrl } from '../src/renderer/fixture/renderNode'

function makeExecutor(): FixtureExecutor {
  return new FixtureExecutor((d) => renderToDataUrl(d))
}

describe('the undo journal', () => {
  it('records a cell’s prior value and reverts it', async () => {
    const executor = makeExecutor()
    await executor.reset('T01')

    await executor.act({ verb: 'type', text: '4120', target: 'cell-B2' })
    expect(executor.desktop.sheet.cells['B2']).toBe('4120')

    expect(executor.desktop.journal).toHaveLength(1)
    expect(executor.desktop.journal[0]?.action).toBe('type cell-B2 "4120"')
    expect(executor.desktop.journal[0]?.changes).toEqual([
      { kind: 'cell', target: 'B2', what: 'cell B2', before: '', after: '4120' }
    ])

    const undone = executor.desktop.undoLast()
    expect(undone).not.toBeNull()
    expect(executor.desktop.sheet.cells['B2']).toBeUndefined()
    expect(executor.desktop.journal).toHaveLength(0)
    expect(executor.desktop.undoLast()).toBeNull()
  }, 30_000)

  it('reverts a run’s actions in reverse order', async () => {
    const executor = makeExecutor()
    await executor.reset('T01')

    await executor.act({ verb: 'type', text: '4120', target: 'cell-B2' })
    await executor.act({ verb: 'press', target: 'btn-total' })

    expect(executor.desktop.sheet.cells['B6']).toBe('4120')
    expect(executor.desktop.journal).toHaveLength(2)

    // The newest action goes first: B6 is reverted, B2 stays.
    executor.desktop.undoLast()
    expect(executor.desktop.sheet.cells['B6']).toBeUndefined()
    expect(executor.desktop.sheet.cells['B2']).toBe('4120')

    executor.desktop.undoLast()
    expect(executor.desktop.sheet.cells['B2']).toBeUndefined()
  }, 30_000)

  it('records a toggle’s prior value and puts it back', async () => {
    const executor = makeExecutor()
    await executor.reset('T01')
    executor.desktop.activeApp = 'settings'

    await executor.act({ verb: 'press', target: 'toggle-dark' })
    expect(executor.desktop.settings.toggles.find((t) => t.id === 'toggle-dark')?.value).toBe(false)

    expect(executor.desktop.journal.at(-1)?.changes).toEqual([
      { kind: 'toggle', target: 'toggle-dark', what: 'toggle Dark mode', before: 'on', after: 'off' }
    ])

    executor.desktop.undoLast()
    expect(executor.desktop.settings.toggles.find((t) => t.id === 'toggle-dark')?.value).toBe(true)
  }, 30_000)

  it('records a field’s prior value and clears it again', async () => {
    const executor = makeExecutor()
    await executor.reset('T02')

    await executor.act({ verb: 'press', target: 'field-0' })
    await executor.act({ verb: 'type', text: 'Dana Whitfield' })
    expect(executor.desktop.form.fields[0]?.value).toBe('Dana Whitfield')

    expect(executor.desktop.journal.at(-1)?.changes).toEqual([
      { kind: 'field', target: '0', what: 'field Claimant', before: '', after: 'Dana Whitfield' }
    ])

    executor.desktop.undoLast()
    expect(executor.desktop.form.fields[0]?.value).toBe('')
  }, 30_000)

  it('records the folder of a file before a move, and puts it back', async () => {
    const executor = makeExecutor()
    await executor.reset('T01')
    executor.desktop.activeApp = 'files'

    await executor.act({ verb: 'press', target: 'file-f1' })
    // Selecting a file changes no value the journal records.
    expect(executor.desktop.journal).toHaveLength(0)

    await executor.act({ verb: 'press', target: 'btn-move' })
    expect(executor.desktop.files.entries.find((e) => e.id === 'f1')?.folder).toBe('Region Q1')

    expect(executor.desktop.journal.at(-1)?.changes).toEqual([
      { kind: 'file', target: 'f1', what: 'file north-q1.csv', before: 'Inbox', after: 'Region Q1' }
    ])

    executor.desktop.undoLast()
    expect(executor.desktop.files.entries.find((e) => e.id === 'f1')?.folder).toBe('Inbox')
  }, 30_000)

  it('does not journal an action that changed nothing, and reset clears the journal', async () => {
    const executor = makeExecutor()
    await executor.reset('T01')

    await executor.act({ verb: 'move', x: 100, y: 100 })
    expect(executor.desktop.journal).toHaveLength(0)

    await executor.act({ verb: 'type', text: '4120', target: 'cell-B2' })
    expect(executor.desktop.journal).toHaveLength(1)

    await executor.reset('T01')
    expect(executor.desktop.journal).toHaveLength(0)
  }, 30_000)
})
