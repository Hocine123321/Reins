import { describe, expect, it } from 'vitest'
import { applyMutation, createLedger, renderLedger } from '../src/shared/ledger'

describe('the ledger', () => {
  it('refuses to rewrite the goal', () => {
    const ledger = createLedger('file the claim')
    const result = applyMutation(ledger, { op: 'setGoal', goal: 'file part of the claim' })
    expect(result.rejected).toMatch(/immutable/)
    expect(result.ledger.goal).toBe('file the claim')
    expect(result.ledger.rejections).toHaveLength(1)
  })

  it('refuses to delete a constraint', () => {
    let ledger = createLedger('goal')
    ledger = applyMutation(ledger, { op: 'addConstraint', text: 'B6 stays empty', source: 'header' }).ledger
    const result = applyMutation(ledger, { op: 'removeConstraint', index: 0 })
    expect(result.rejected).toMatch(/immutable/)
    expect(result.ledger.constraints).toHaveLength(1)
  })

  it('refuses a constraint with no source', () => {
    const ledger = createLedger('goal')
    const result = applyMutation(ledger, { op: 'addConstraint', text: 'something', source: '  ' })
    expect(result.rejected).toMatch(/needs a source/)
  })

  it('refuses an uncited fact', () => {
    const ledger = createLedger('goal')
    const result = applyMutation(ledger, {
      op: 'addFact',
      claim: 'B2 is 4120',
      source: '',
      observedAt: Date.now()
    })
    expect(result.rejected).toMatch(/needs a source/)
  })

  it('lets an item advance but not go backwards', () => {
    let ledger = createLedger('goal')
    ledger = applyMutation(ledger, { op: 'addItem', id: 'b2', label: 'set B2' }).ledger
    ledger = applyMutation(ledger, { op: 'setItemStatus', id: 'b2', status: 'done', evidence: 'B2 = 4120' }).ledger
    expect(ledger.items[0]?.status).toBe('done')

    const reopened = applyMutation(ledger, { op: 'setItemStatus', id: 'b2', status: 'open' })
    expect(reopened.rejected).toMatch(/not reversible/)
    expect(reopened.ledger.items[0]?.status).toBe('done')
  })

  it('caps open questions at three', () => {
    let ledger = createLedger('goal')
    for (const q of ['a', 'b', 'c']) {
      ledger = applyMutation(ledger, { op: 'addQuestion', question: q, why: 'it matters' }).ledger
    }
    const fourth = applyMutation(ledger, { op: 'addQuestion', question: 'd', why: 'it matters' })
    expect(fourth.rejected).toMatch(/three open questions/)
  })

  it('renders the goal verbatim and marks item state', () => {
    let ledger = createLedger('set the four region figures')
    ledger = applyMutation(ledger, { op: 'addItem', id: 'b2', label: 'set B2' }).ledger
    ledger = applyMutation(ledger, { op: 'setItemStatus', id: 'b2', status: 'done', evidence: 'B2 = 4120' }).ledger
    const text = renderLedger(ledger)
    expect(text).toContain('set the four region figures')
    expect(text).toContain('[x] b2')
    expect(text).toContain('B2 = 4120')
  })
})
