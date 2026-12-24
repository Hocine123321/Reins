import { DEFAULT_LOCAL_URL, DEFAULT_MODELS, NO_MODELS, type Models } from '../shared/routing'
import type { BrainChoice, BrainEngine } from './brain'

/**
 * The two ways Reins opens: the polished Product app (default), or the Lab
 * measurement harness. The chosen mode is remembered across launches.
 */
export type AppMode = 'product' | 'lab'

/** The colour theme: follow the OS, or force light or dark. */
export type ThemeSource = 'system' | 'light' | 'dark'

/**
 * The settings Product mode remembers: the brain (without the key — the key is
 * kept encrypted by the main process), routing, local endpoint and fallback.
 * Lab mode keeps its own in-memory state as before. The theme is shared by
 * both modes.
 */
export interface ProductBrainSettings {
  engine: BrainEngine
  localUrl: string
  fallback: boolean
  models: Models
  localModels: Models
  localVision: boolean
}

export interface ProductSettings {
  mode: AppMode
  theme: ThemeSource
  productOnboarded: boolean
  brain: ProductBrainSettings
}

/** What the main process hands the renderer on load: settings plus the key and how it was stored. */
export interface SettingsSnapshot {
  settings: ProductSettings
  apiKey: string
  /** True when the key is stored encrypted on disk; false when it is kept for this session only. */
  keyStored: boolean
}

export interface SettingsPatch {
  theme?: ThemeSource
  productOnboarded?: boolean
  brain?: Partial<ProductBrainSettings>
}

export const DEFAULT_PRODUCT_SETTINGS: ProductSettings = {
  mode: 'product',
  theme: 'system',
  productOnboarded: false,
  brain: {
    engine: 'openrouter',
    localUrl: DEFAULT_LOCAL_URL,
    fallback: false,
    models: { ...DEFAULT_MODELS },
    localModels: { ...NO_MODELS },
    localVision: true
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

function text(value: unknown, fallback: string): string {
  return typeof value === 'string' ? value : fallback
}

function flag(value: unknown, fallback: boolean): boolean {
  return typeof value === 'boolean' ? value : fallback
}

function normalizeModels(value: unknown, fallback: Models): Models {
  const raw = isRecord(value) ? value : {}
  return {
    worker: text(raw['worker'], fallback.worker),
    verifier: text(raw['verifier'], fallback.verifier),
    decider: text(raw['decider'], fallback.decider)
  }
}

/** Read a settings file value into a complete, valid shape; anything missing or wrong takes its default. */
export function normalizeSettings(value: unknown): ProductSettings {
  const raw = isRecord(value) ? value : {}
  const brainRaw = isRecord(raw['brain']) ? raw['brain'] : {}
  const defaults = DEFAULT_PRODUCT_SETTINGS
  return {
    mode: raw['mode'] === 'lab' ? 'lab' : 'product',
    theme: raw['theme'] === 'light' || raw['theme'] === 'dark' ? raw['theme'] : 'system',
    productOnboarded: flag(raw['productOnboarded'], false),
    brain: {
      engine: brainRaw['engine'] === 'local' ? 'local' : 'openrouter',
      localUrl: text(brainRaw['localUrl'], defaults.brain.localUrl),
      fallback: flag(brainRaw['fallback'], defaults.brain.fallback),
      models: normalizeModels(brainRaw['models'], defaults.brain.models),
      localModels: normalizeModels(brainRaw['localModels'], defaults.brain.localModels),
      localVision: flag(brainRaw['localVision'], defaults.brain.localVision)
    }
  }
}

/** The persistable half of a BrainChoice — everything except the key. */
export function brainSettingsOf(choice: BrainChoice): ProductBrainSettings {
  return {
    engine: choice.engine === 'local' ? 'local' : 'openrouter',
    localUrl: choice.localUrl,
    fallback: choice.fallback,
    models: { ...choice.models },
    localModels: { ...choice.localModels },
    localVision: choice.localVision
  }
}

/** The BrainChoice the product components and mission start use, with the key from the main process. */
export function toBrainChoice(settings: ProductSettings, apiKey: string): BrainChoice {
  return { ...settings.brain, apiKey }
}

/** Merge a settings patch into the current settings, normalized. The mode only changes through mode:switch. */
export function mergeSettingsPatch(settings: ProductSettings, patch: SettingsPatch): ProductSettings {
  const merged: Record<string, unknown> = {
    ...settings,
    theme: patch.theme ?? settings.theme,
    productOnboarded: patch.productOnboarded ?? settings.productOnboarded,
    brain: patch.brain ? { ...settings.brain, ...patch.brain } : settings.brain
  }
  return normalizeSettings(merged)
}

/** Why the mode cannot be switched right now, or null when it can. */
export function modeSwitchProblem(state: { missionRunning: boolean; realTestsRunning: boolean }): string | null {
  if (state.missionRunning) return 'A mission is running — stop it before switching modes.'
  if (state.realTestsRunning) return 'The real-world tests are running — stop them before switching modes.'
  return null
}
