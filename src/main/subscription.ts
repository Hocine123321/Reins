import { execFile, spawn } from 'node:child_process'
import { promisify } from 'node:util'
import { PLAN_SYSTEM } from '../shared/plan'
import type { SubscriptionId, SubscriptionInfo } from '../shared/types'

const run = promisify(execFile)

/** A frontier planning call can take a minute; a hung CLI waiting on a login is not allowed to hang the app. */
const TIMEOUT_MS = 120_000

interface Cli {
  id: SubscriptionId
  label: string
  /** The binary looked for on the PATH. */
  command: string
  /** How the command reads in the Run tab. */
  usage: string
  /** Arguments for one non-interactive prompt. */
  args(prompt: string): string[]
}

/**
 * The three subscription CLIs, as they take one prompt.
 *
 * The prompt is one argument and there is no shell, so the goal text cannot
 * become a command. The subscription's own login is the only credential
 * involved: no API key is read, stored or sent for the planning call.
 */
const CLIS: Cli[] = [
  {
    id: 'claude',
    label: 'Claude Code',
    command: 'claude',
    usage: 'claude -p "<prompt>"',
    args: (prompt) => ['-p', prompt]
  },
  {
    id: 'codex',
    label: 'Codex CLI',
    command: 'codex',
    usage: 'codex exec "<prompt>"',
    args: (prompt) => ['exec', prompt]
  },
  {
    id: 'opencode',
    label: 'OpenCode',
    command: 'opencode',
    usage: 'opencode run "<prompt>"',
    args: (prompt) => ['run', prompt]
  }
]

async function which(binary: string): Promise<boolean> {
  try {
    await run('which', [binary])
    return true
  } catch {
    return false
  }
}

/** Which subscription CLIs are on the PATH — the Run tab shows this before a run. */
export async function subscriptionCapability(): Promise<SubscriptionInfo[]> {
  const out: SubscriptionInfo[] = []
  for (const cli of CLIS) {
    out.push({
      id: cli.id,
      label: cli.label,
      installed: await which(cli.command),
      command: cli.usage
    })
  }
  return out
}

/**
 * Answer the planning call through a subscription CLI.
 *
 * The same planning prompt the worker model would be given is passed as one
 * argument to the CLI, and its reply is returned for the caller to parse and
 * fall back on when it fails.
 */
export async function subscriptionPlan(id: SubscriptionId, goal: string): Promise<string> {
  const cli = CLIS.find((c) => c.id === id)
  if (!cli) throw new Error(`unknown subscription: ${id}`)

  const prompt = `${PLAN_SYSTEM}\n\nGOAL (verbatim): ${goal}`

  return new Promise<string>((resolve, reject) => {
    const child = spawn(cli.command, cli.args(prompt), { stdio: ['ignore', 'pipe', 'pipe'] })

    let out = ''
    let err = ''
    let settled = false
    let timer: ReturnType<typeof setTimeout> | undefined

    const finish = (fn: () => void): void => {
      if (settled) return
      settled = true
      if (timer !== undefined) clearTimeout(timer)
      fn()
    }

    timer = setTimeout(() => {
      child.kill()
      finish(() => reject(new Error(`${cli.label} did not answer within ${Math.round(TIMEOUT_MS / 1000)}s`)))
    }, TIMEOUT_MS)

    child.stdout?.on('data', (chunk: Buffer) => {
      out += chunk.toString()
    })

    child.stderr?.on('data', (chunk: Buffer) => {
      err += chunk.toString()
    })

    child.on('error', (e) => {
      finish(() => reject(new Error(`could not run ${cli.label}: ${e.message}`)))
    })

    child.on('close', (code) => {
      finish(() => {
        const detail = err.trim().slice(0, 300)
        if (code !== 0) {
          reject(new Error(`${cli.label} exited ${code}${detail === '' ? '' : `: ${detail}`}`))
          return
        }
        if (out.trim() === '') {
          reject(new Error(`${cli.label} returned nothing`))
          return
        }
        resolve(out)
      })
    })
  })
}
