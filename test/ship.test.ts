import { describe, expect, it } from 'vitest'
import { nativeDesktop } from '../src/main/desktop'
import {
  formatBytes,
  parseReleaseAssets,
  parseReleaseVersion,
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
  it('reads the version the release tag names', () => {
    expect(parseReleaseVersion({ tag_name: 'v0.1.63' })).toBe('0.1.63')
    expect(parseReleaseVersion({ tag_name: '0.1.64' })).toBe('0.1.64')
    expect(parseReleaseVersion({ tag_name: 'latest' })).toBeNull()
    expect(parseReleaseVersion({})).toBeNull()
  })

  it('compares the release version with the build version', () => {
    expect(updateState('0.1.63', '0.1.63')).toEqual({
      state: 'current',
      current: '0.1.63',
      latest: '0.1.63'
    })
    expect(updateState('0.1.63', '0.1.64')).toEqual({
      state: 'available',
      current: '0.1.63',
      latest: '0.1.64'
    })
    // Versions compare by number per part, not as text.
    expect(updateState('0.1.9', '0.1.10').state).toBe('available')
    expect(updateState('0.1.10', '0.1.9').state).toBe('current')
    expect(updateState('dev', '0.1.64').state).toBe('dev')
    expect(updateState('0.1.63', null).state).toBe('unknown')
    expect(updateState('0.1.63', null).detail).toMatch(/names no version/)
    expect(updateState('not-a-version', '0.1.64').state).toBe('unknown')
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
