import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import {
  DEFAULT_PRODUCT_SETTINGS,
  brainSettingsOf,
  mergeSettingsPatch,
  modeSwitchProblem,
  normalizeSettings,
  toBrainChoice
} from '../src/product/settings'
import {
  loadEncryptedKey,
  loadSettings,
  saveEncryptedKey,
  saveSettings,
  settingsFile
} from '../src/main/settings-store'

describe('Product settings', () => {
  it('starts in Product mode with OpenRouter defaults, system theme and no onboarding yet', () => {
    expect(DEFAULT_PRODUCT_SETTINGS.mode).toBe('product')
    expect(DEFAULT_PRODUCT_SETTINGS.theme).toBe('system')
    expect(DEFAULT_PRODUCT_SETTINGS.productOnboarded).toBe(false)
    expect(normalizeSettings(undefined)).toEqual(DEFAULT_PRODUCT_SETTINGS)
    expect(normalizeSettings('nonsense')).toEqual(DEFAULT_PRODUCT_SETTINGS)
    expect(normalizeSettings({ mode: 'something-else' }).mode).toBe('product')
    expect(normalizeSettings({ theme: 'light' }).theme).toBe('light')
    expect(normalizeSettings({ theme: 'dark' }).theme).toBe('dark')
    expect(normalizeSettings({ theme: 'neon' }).theme).toBe('system')
  })

  it('reads partial and invalid values into a complete shape', () => {
    const next = normalizeSettings({
      mode: 'lab',
      theme: 'dark',
      productOnboarded: true,
      brain: {
        engine: 'local',
        fallback: 'yes',
        models: { worker: '', verifier: 42 },
        localModels: { worker: 'qwen3.5:9b' }
      }
    })
    expect(next.mode).toBe('lab')
    expect(next.theme).toBe('dark')
    expect(next.productOnboarded).toBe(true)
    expect(next.brain.engine).toBe('local')
    expect(next.brain.fallback).toBe(false)
    expect(next.brain.models.worker).toBe('')
    expect(next.brain.models.verifier).toBe(DEFAULT_PRODUCT_SETTINGS.brain.models.verifier)
    expect(next.brain.localModels.worker).toBe('qwen3.5:9b')
    expect(next.brain.localUrl).toBe(DEFAULT_PRODUCT_SETTINGS.brain.localUrl)
  })

  it('keeps the key out of saved settings and puts it back into a BrainChoice', () => {
    const choice = { ...DEFAULT_PRODUCT_SETTINGS.brain, apiKey: 'sk-or-secret' }
    const brain = brainSettingsOf(choice)
    expect('apiKey' in brain).toBe(false)
    expect(brain.models).toEqual(DEFAULT_PRODUCT_SETTINGS.brain.models)
    const restored = toBrainChoice({ ...DEFAULT_PRODUCT_SETTINGS, brain }, 'sk-or-secret')
    expect(restored.apiKey).toBe('sk-or-secret')
    expect(restored.engine).toBe('openrouter')
  })

  it('merges a patch without letting it change the mode', () => {
    const next = mergeSettingsPatch(DEFAULT_PRODUCT_SETTINGS, {
      theme: 'dark',
      productOnboarded: true,
      brain: { fallback: true, localUrl: 'http://localhost:8000/v1' }
    })
    expect(next.mode).toBe('product')
    expect(next.theme).toBe('dark')
    expect(next.productOnboarded).toBe(true)
    expect(next.brain.fallback).toBe(true)
    expect(next.brain.localUrl).toBe('http://localhost:8000/v1')
    expect(next.brain.models).toEqual(DEFAULT_PRODUCT_SETTINGS.brain.models)
  })

  it('explains why the mode switch is blocked while work is running', () => {
    expect(modeSwitchProblem({ missionRunning: false, realTestsRunning: false })).toBeNull()
    expect(modeSwitchProblem({ missionRunning: true, realTestsRunning: false })).toMatch(/mission is running/)
    expect(modeSwitchProblem({ missionRunning: false, realTestsRunning: true })).toMatch(/real-world tests/)
  })
})

describe('the settings file', () => {
  it('round-trips settings and the encrypted key in one file, keeping them side by side', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'reins-settings-'))
    const file = join(dir, 'settings.json')
    const saved = process.env['REINS_SETTINGS_FILE']
    process.env['REINS_SETTINGS_FILE'] = file
    try {
      expect(settingsFile()).toBe(file)
      expect(await loadSettings()).toEqual(DEFAULT_PRODUCT_SETTINGS)
      expect(await loadEncryptedKey()).toBeNull()

      const changed = mergeSettingsPatch(DEFAULT_PRODUCT_SETTINGS, {
        productOnboarded: true,
        brain: { engine: 'local', localModels: { worker: 'qwen3.5:9b', verifier: 'qwen3.5-35b', decider: 'qwen3.5-0.8b' } }
      })
      await saveSettings({ ...changed, mode: 'lab' })
      await saveEncryptedKey('c2VjcmV0LWNpcGhlcg==')

      expect(await loadSettings()).toEqual({ ...changed, mode: 'lab' })
      expect(await loadEncryptedKey()).toBe('c2VjcmV0LWNpcGhlcg==')

      // Saving settings again leaves the stored key in place.
      await saveSettings({ ...changed, mode: 'product' })
      expect(await loadEncryptedKey()).toBe('c2VjcmV0LWNpcGhlcg==')
      expect((await loadSettings()).mode).toBe('product')

      // Clearing the key removes only the key.
      await saveEncryptedKey(null)
      expect(await loadEncryptedKey()).toBeNull()
      expect((await loadSettings()).productOnboarded).toBe(true)

      const onDisk = JSON.parse(await readFile(file, 'utf8')) as Record<string, unknown>
      expect(onDisk['apiKeyEncrypted']).toBeUndefined()
      expect(JSON.stringify(onDisk)).not.toContain('sk-or-')
    } finally {
      if (saved === undefined) delete process.env['REINS_SETTINGS_FILE']
      else process.env['REINS_SETTINGS_FILE'] = saved
      await rm(dir, { recursive: true, force: true })
    }
  })

  it('falls back to defaults when the file is unreadable JSON', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'reins-settings-'))
    const file = join(dir, 'settings.json')
    const saved = process.env['REINS_SETTINGS_FILE']
    process.env['REINS_SETTINGS_FILE'] = file
    try {
      await writeFile(file, '{not json', 'utf8')
      expect(await loadSettings()).toEqual(DEFAULT_PRODUCT_SETTINGS)
      expect(await loadEncryptedKey()).toBeNull()
    } finally {
      if (saved === undefined) delete process.env['REINS_SETTINGS_FILE']
      else process.env['REINS_SETTINGS_FILE'] = saved
      await rm(dir, { recursive: true, force: true })
    }
  })
})
