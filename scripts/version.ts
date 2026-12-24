/**
 * Stamp the version a CI build will carry.
 *
 * The major and minor come from package.json's `version`; the patch is the
 * workflow run number (GITHUB_RUN_NUMBER), so every published build has its
 * own version. REINS_VERSION overrides the whole number for a manual build.
 * With `--write`, package.json is updated in place before electron-builder
 * packages the app — that is what names the installers `Reins-<version>-...`
 * and what the app reports as its own version. When GITHUB_OUTPUT is set, the
 * version is also returned as a step output named `version`.
 */
import { appendFile, readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { buildVersion, formatVersion, parseVersion } from '../src/shared/version'

async function main(): Promise<void> {
  const packagePath = join(process.cwd(), 'package.json')
  const pkg = JSON.parse(await readFile(packagePath, 'utf8')) as Record<string, unknown>
  const base = typeof pkg['version'] === 'string' ? pkg['version'] : '0.1.0'
  const override = (process.env['REINS_VERSION'] ?? '').trim()
  const rawNumber = (process.env['GITHUB_RUN_NUMBER'] ?? process.env['REINS_BUILD_NUMBER'] ?? '').trim()
  const buildNumber = Number(rawNumber)

  let version: string
  if (override !== '') {
    const parsed = parseVersion(override)
    if (parsed === null) throw new Error(`REINS_VERSION is not a version: ${override}`)
    version = formatVersion(parsed)
  } else if (rawNumber !== '' && Number.isSafeInteger(buildNumber) && buildNumber > 0) {
    version = buildVersion(base, buildNumber)
  } else {
    version = base
  }

  if (process.argv.includes('--write')) {
    pkg['version'] = version
    await writeFile(packagePath, `${JSON.stringify(pkg, null, 2)}\n`, 'utf8')
  }
  const output = process.env['GITHUB_OUTPUT']
  if (output !== undefined && output !== '') await appendFile(output, `version=${version}\n`, 'utf8')
  console.log(version)
}

main().catch((err: unknown) => {
  console.error(err instanceof Error ? err.message : String(err))
  process.exitCode = 1
})
