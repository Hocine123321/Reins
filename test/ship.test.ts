import { describe, expect, it } from 'vitest'
import { nativeDesktop } from '../src/main/desktop'
import {
  formatBytes,
  parseReleaseAssets,
  parseReleaseSha,
  pickAsset,
  updateState
} from '../src/main/updates'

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
    expect(updateState('abc1234', null).detail).toMatch(/name no build/)
  })

  it('picks the installer asset for each platform and architecture', () => {
    const assets = parseReleaseAssets({
      assets: [
        { name: 'Reins-0.1.0-x86_64.AppImage', browser_download_url: 'https://x/a.AppImage', size: 100 },
        { name: 'Reins-0.1.0-amd64.deb', browser_download_url: 'https://x/a.deb', size: 90 },
        { name: 'Reins-0.1.0-x64.exe', browser_download_url: 'https://x/a.exe', size: 80 },
        { name: 'Reins-0.1.0-arm64.dmg', browser_download_url: 'https://x/a-arm.dmg' },
        { name: 'Reins-0.1.0-x64.dmg', browser_download_url: 'https://x/a-x64.dmg' },
        { name: '', browser_download_url: 'https://x/empty' }
      ]
    })
    expect(assets).toHaveLength(5)

    expect(pickAsset(assets, 'win32', 'x64')?.name).toBe('Reins-0.1.0-x64.exe')
    expect(pickAsset(assets, 'darwin', 'arm64')?.name).toBe('Reins-0.1.0-arm64.dmg')
    expect(pickAsset(assets, 'darwin', 'x64')?.name).toBe('Reins-0.1.0-x64.dmg')
    expect(pickAsset(assets, 'linux', 'x64')?.name).toBe('Reins-0.1.0-x86_64.AppImage')
    expect(pickAsset(assets.slice(0, 2), 'win32', 'x64')).toBeNull()
    expect(parseReleaseAssets({})).toEqual([])

    // A release that still carries the old app-name installers picks the Reins ones.
    const mixed = parseReleaseAssets({
      assets: [
        { name: 'HarnessLab-0.1.0-x86_64.AppImage', browser_download_url: 'https://x/old.AppImage' },
        { name: 'HarnessLab-0.1.0-amd64.deb', browser_download_url: 'https://x/old.deb' },
        { name: 'Reins-0.1.0-x86_64.AppImage', browser_download_url: 'https://x/new.AppImage' }
      ]
    })
    expect(pickAsset(mixed, 'linux', 'x64')?.name).toBe('Reins-0.1.0-x86_64.AppImage')
  })

  it('shows the bytes that have arrived in a short line', () => {
    expect(formatBytes(0)).toBe('0 B')
    expect(formatBytes(512)).toBe('512 B')
    expect(formatBytes(431 * 1024)).toBe('431 KB')
    expect(formatBytes(45.2 * 1024 * 1024)).toBe('45.2 MB')
    expect(formatBytes(2 * 1024 * 1024 * 1024)).toBe('2.00 GB')
  })
})
