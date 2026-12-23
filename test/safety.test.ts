import { describe, expect, it } from 'vitest'
import { confirmReason, isPasswordField } from '../src/product/safety'

describe('the safety rules', () => {
  it('asks before typing into a password field', () => {
    expect(confirmReason({ verb: 'type', text: 'hunter2', target: 'password' })).toMatch(/password/)
    expect(isPasswordField('passwd')).toBe(true)
    expect(isPasswordField('email')).toBe(false)
    expect(confirmReason({ verb: 'type', text: 'x', target: 'amount' })).toBeNull()
  })

  it('asks before a submit or a delete, and not before a plain click', () => {
    expect(confirmReason({ verb: 'press', target: 'btn-submit' })).toMatch(/irreversible/)
    expect(confirmReason({ verb: 'key', keys: 'return' })).toMatch(/submit/)
    expect(confirmReason({ verb: 'click', x: 1, y: 2 })).toBeNull()
  })
})
