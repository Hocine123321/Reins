import { describe, expect, it } from 'vitest'
import { missionNotice, oneLine, shouldNotify } from '../src/main/notify'

describe('the mission-end notification', () => {
  it('puts the status on the title and the goal on one line in the body', () => {
    const done = missionNotice('put the Q1 numbers\nin column B', 'done')
    expect(done.title).toBe('Harness Lab — mission done')
    expect(done.body).toBe('put the Q1 numbers in column B')

    expect(missionNotice('do the thing', 'failed').title).toBe('Harness Lab — mission failed')
    expect(missionNotice('do the thing', 'unverified').title).toBe('Harness Lab — mission unverified')
    expect(missionNotice('do the thing', 'error').title).toBe('Harness Lab — mission error')
    expect(missionNotice('', 'done').body).toBe('(no goal)')
  })

  it('cuts a long goal on one line with an ellipsis', () => {
    const line = oneLine('word '.repeat(100), 40)
    expect(line.length).toBeLessThanOrEqual(40)
    expect(line.endsWith('…')).toBe(true)
    expect(line).not.toContain('\n')
    expect(oneLine('  \n\t ')).toBe('')
    expect(oneLine('a short goal')).toBe('a short goal')
  })

  it('is shown only when the window that would say it is not focused', () => {
    expect(shouldNotify(true, false)).toBe(true)
    expect(shouldNotify(true, true)).toBe(false)
    expect(shouldNotify(false, false)).toBe(false)
    expect(shouldNotify(false, true)).toBe(false)
  })
})
