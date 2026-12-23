import { describe, expect, it } from 'vitest'
import { nativeDesktop } from '../src/main/desktop'
import { parseReleaseSha, updateState } from '../src/main/updates'

describe('the first-run desktop', () => {
  it('starts on the desktop this machine has', () => {
    expect(nativeDesktop('win32', undefined)).toBe('windows')
    expect(nativeDesktop('darwin', undefined)).toBe('macos')
    expect(nativeDesktop('linux', 'wayland')).toBe('wayland')
    expect(nativeDesktop('linux', 'x11')).toBe('x11')
    expect(nativeDesktop('linux', undefined)).toBe('x11')
  })
})

describe('the update check', () => {
  it('reads the commit the release notes name', () => {
    expect(parseReleaseSha('Built from `abc1234` on `main`.')).toBe('abc1234')
    expect(
      parseReleaseSha('Built from `0123456789abcdef0123456789abcdef01234567` on `main`.')
    ).toBe('0123456789abcdef0123456789abcdef01234567')
    expect(parseReleaseSha('no commit here')).toBeNull()
  })

  it('compares the release commit with the build commit', () => {
    expect(updateState('abc1234', 'abc1234')).toEqual({
      state: 'current',
      current: 'abc1234',
      latest: 'abc1234'
    })
    // A short build commit is the prefix of the release's full one.
    expect(updateState('abc1234', 'abc1234def5678').state).toBe('current')
    expect(updateState('abc1234', 'def5678')).toEqual({
      state: 'available',
      current: 'abc1234',
      latest: 'def5678'
    })
    expect(updateState('dev', 'abc1234').state).toBe('dev')
    expect(updateState('abc1234', null).state).toBe('unknown')
    expect(updateState('abc1234', null).detail).toMatch(/names no build/)
  })
})
