import { mkdir, readFile, rename, writeFile } from 'node:fs/promises'
import { homedir } from 'node:os'
import { dirname, join } from 'node:path'
import { normalizeSettings, type ProductSettings } from '../product/settings'

/**
 * Where Product mode keeps its settings: `~/.reins/settings.json` (or
 * `REINS_SETTINGS_FILE`). Plain JSON for the mode, onboarding mark and brain
 * settings; the OpenRouter key is stored beside them as an encrypted blob the
 * main process makes with Electron's safeStorage — never as plaintext.
 *
 * Reads and writes are serialized so a settings save and a key save cannot
 * overwrite each other's file.
 */
export function settingsFile(): string {
  return (process.env['REINS_SETTINGS_FILE'] ?? '').trim() || join(homedir(), '.reins', 'settings.json')
}

async function readRaw(): Promise<Record<string, unknown>> {
  try {
    const parsed = JSON.parse(await readFile(settingsFile(), 'utf8')) as unknown
    if (parsed !== null && typeof parsed === 'object' && !Array.isArray(parsed)) {
      return parsed as Record<string, unknown>
    }
  } catch {
    // Missing or unreadable: defaults are used and the next save writes fresh.
  }
  return {}
}

async function writeRaw(raw: Record<string, unknown>): Promise<void> {
  const path = settingsFile()
  await mkdir(dirname(path), { recursive: true })
  const tmp = `${path}.tmp`
  await writeFile(tmp, `${JSON.stringify(raw, null, 2)}\n`, 'utf8')
  await rename(tmp, path)
}

let queue: Promise<unknown> = Promise.resolve()

function serial<T>(task: () => Promise<T>): Promise<T> {
  const next = queue.then(task, task)
  queue = next.then(
    () => undefined,
    () => undefined
  )
  return next
}

export async function loadSettings(): Promise<ProductSettings> {
  return serial(async () => normalizeSettings(await readRaw()))
}

export async function saveSettings(settings: ProductSettings): Promise<ProductSettings> {
  return serial(async () => {
    const raw = await readRaw()
    const next = normalizeSettings(settings)
    raw['mode'] = next.mode
    raw['productOnboarded'] = next.productOnboarded
    raw['brain'] = next.brain
    await writeRaw(raw)
    return next
  })
}

export async function loadEncryptedKey(): Promise<string | null> {
  return serial(async () => {
    const raw = await readRaw()
    const value = raw['apiKeyEncrypted']
    return typeof value === 'string' && value !== '' ? value : null
  })
}

export async function saveEncryptedKey(value: string | null): Promise<void> {
  return serial(async () => {
    const raw = await readRaw()
    if (value === null || value === '') delete raw['apiKeyEncrypted']
    else raw['apiKeyEncrypted'] = value
    await writeRaw(raw)
  })
}
