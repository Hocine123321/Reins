import { describe, expect, it } from 'vitest'
import { buildVersion, compareVersions, formatVersion, parseVersion } from '../src/shared/version'

describe('release versions', () => {
  it('reads a version, with or without a leading v', () => {
    expect(parseVersion('0.1.63')).toEqual({ major: 0, minor: 1, patch: 63 })
    expect(parseVersion('v1.2.3')).toEqual({ major: 1, minor: 2, patch: 3 })
    expect(parseVersion('latest')).toBeNull()
    expect(parseVersion('1.2')).toBeNull()
    expect(parseVersion('1.2.3.4')).toBeNull()
    expect(formatVersion({ major: 1, minor: 2, patch: 3 })).toBe('1.2.3')
  })

  it('compares numerically, not as text', () => {
    expect(compareVersions('0.1.10', '0.1.9')).toBeGreaterThan(0)
    expect(compareVersions('0.1.9', '0.1.10')).toBeLessThan(0)
    expect(compareVersions('0.1.9', '0.1.9')).toBe(0)
    expect(compareVersions('0.2.0', '0.1.99')).toBeGreaterThan(0)
    expect(compareVersions('1.0.0', '0.9.9')).toBeGreaterThan(0)
    expect(compareVersions('x', '0.1.0')).toBeNull()
  })

  it('stamps a CI build with its own patch version', () => {
    expect(buildVersion('0.1.0', 63)).toBe('0.1.63')
    expect(buildVersion('0.1.0', 1)).toBe('0.1.1')
    expect(buildVersion('0.2.0', 64)).toBe('0.2.64')
    expect(buildVersion('0.2.70', 64)).toBe('0.2.70')
    expect(() => buildVersion('latest', 1)).toThrow(/not a version/)
  })
})
