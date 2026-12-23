import { mkdir, readFile, readdir, rename, writeFile } from 'node:fs/promises'
import { homedir } from 'node:os'
import { join } from 'node:path'
import type { Mission } from './mission'

/**
 * Where a mission is kept.
 *
 * Plain JSON on disk: a mission that only lives in memory ends when the app
 * does, and a run you cannot re-open is a run you cannot check.
 */
export function missionDir(): string {
  return process.env.HARNESS_MISSIONS_DIR ?? join(homedir(), '.harness-lab', 'missions')
}

/**
 * The mission without its pixels: the goal, the actions, the ledger, the
 * verdict and the short text summary stay; every frame (a base64 PNG) is
 * dropped. Frames live in memory for replay within the session only.
 */
export function withoutPixels(mission: Mission): Mission {
  const copy: Mission = { ...mission, steps: mission.steps.map((step) => ({ ...step })) }
  delete copy.verifierFrame
  for (const step of copy.steps) delete step.frame
  return copy
}

export async function saveMission(mission: Mission, dir = missionDir()): Promise<string> {
  await mkdir(dir, { recursive: true })
  const path = join(dir, `${mission.id}.json`)
  const tmp = `${path}.tmp`
  // Write to a temporary file and rename: a crash mid-write leaves the last
  // saved mission intact rather than a half-written one.
  await writeFile(tmp, JSON.stringify(withoutPixels(mission), null, 2), 'utf8')
  await rename(tmp, path)
  return path
}

export async function loadMission(id: string, dir = missionDir()): Promise<Mission | null> {
  try {
    const text = await readFile(join(dir, `${id}.json`), 'utf8')
    return JSON.parse(text) as Mission
  } catch {
    return null
  }
}

/** The ids of the missions on disk. */
export async function listMissions(dir = missionDir()): Promise<string[]> {
  try {
    const names = await readdir(dir)
    return names
      .filter((name) => name.endsWith('.json'))
      .map((name) => name.slice(0, -'.json'.length))
      .sort()
  } catch {
    return []
  }
}
