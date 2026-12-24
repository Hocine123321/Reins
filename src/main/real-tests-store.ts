import { mkdir, readFile, rename, writeFile } from 'node:fs/promises'
import { homedir } from 'node:os'
import { dirname, join } from 'node:path'
import { log } from '../shared/log'
import { BUILTIN_REAL_TESTS, type RealTestDef, type RealTestInput } from '../product/real-tests'

/**
 * Where your own real-world tests are kept: a small JSON file under
 * `~/.reins/real-tests.json` (or `REINS_REAL_TESTS_FILE`). Built-in tests live
 * in the app and are always available; custom tests are listed after them.
 */
export function customTestsFile(): string {
  return (process.env['REINS_REAL_TESTS_FILE'] ?? '').trim() || join(homedir(), '.reins', 'real-tests.json')
}

function cleanSteps(value: unknown, fallback = 20): number {
  return typeof value === 'number' && Number.isFinite(value)
    ? Math.max(3, Math.min(60, Math.round(value)))
    : fallback
}

export async function loadCustomTests(): Promise<RealTestDef[]> {
  try {
    const raw = JSON.parse(await readFile(customTestsFile(), 'utf8')) as unknown
    if (!Array.isArray(raw)) return []
    const out: RealTestDef[] = []
    for (const item of raw) {
      if (item === null || typeof item !== 'object') continue
      const record = item as Record<string, unknown>
      const goal = typeof record['goal'] === 'string' ? record['goal'].trim() : ''
      if (goal === '') continue
      const title =
        typeof record['title'] === 'string' && record['title'].trim() !== ''
          ? record['title'].trim().slice(0, 80)
          : goal.slice(0, 60)
      const description =
        typeof record['description'] === 'string' && record['description'].trim() !== ''
          ? record['description'].trim().slice(0, 240)
          : 'Custom real-world test.'
      const id =
        typeof record['id'] === 'string' && record['id'].trim() !== ''
          ? record['id'].trim()
          : `custom-${out.length + 1}`
      if (out.some((test) => test.id === id)) continue
      out.push({ id, title, description, goal, maxSteps: cleanSteps(record['maxSteps']) })
    }
    return out
  } catch {
    return []
  }
}

export async function saveCustomTests(tests: RealTestDef[]): Promise<void> {
  const path = customTestsFile()
  await mkdir(dirname(path), { recursive: true })
  const tmp = `${path}.tmp`
  await writeFile(tmp, JSON.stringify(tests, null, 2), 'utf8')
  await rename(tmp, path)
}

/** The built-ins followed by the user's custom tests. */
export async function allRealTests(): Promise<RealTestDef[]> {
  return [...BUILTIN_REAL_TESTS, ...(await loadCustomTests())]
}

export async function addCustomTest(input: RealTestInput): Promise<RealTestDef> {
  const goal = (input.goal ?? '').trim()
  if (goal === '') throw new Error('A real-world test needs a goal.')
  const titleInput = (input.title ?? '').trim()
  const title = titleInput !== '' ? titleInput.slice(0, 80) : goal.slice(0, 60)
  const description = (input.description ?? '').trim()
  const custom = await loadCustomTests()
  const def: RealTestDef = {
    id: `custom-${Date.now().toString(36)}`,
    title,
    description: description !== '' ? description.slice(0, 240) : 'Custom real-world test.',
    goal,
    maxSteps: cleanSteps(input.maxSteps)
  }
  await saveCustomTests([...custom, def])
  log('info', 'realtests', 'custom test added', { id: def.id, title: def.title, maxSteps: def.maxSteps })
  return def
}

export async function removeCustomTest(id: string): Promise<boolean> {
  const custom = await loadCustomTests()
  const next = custom.filter((test) => test.id !== id)
  if (next.length === custom.length) return false
  await saveCustomTests(next)
  log('info', 'realtests', 'custom test removed', { id })
  return true
}
