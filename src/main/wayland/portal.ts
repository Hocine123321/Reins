import { execFile, spawn } from 'node:child_process'
import { promisify } from 'node:util'

const run = promisify(execFile)

const PORTAL_DEST = 'org.freedesktop.portal.Desktop'
const PORTAL_PATH = '/org/freedesktop/portal/desktop'
const SCREENCAST = 'org.freedesktop.portal.ScreenCast'

/** How long the screen-share permission dialog may stay open before the request is refused. */
const DIALOG_TIMEOUT_MS = 120_000

/** How long one PipeWire frame may take before the stream is treated as dead. */
const FRAME_TIMEOUT_MS = 20_000

export interface PortalStream {
  /** The PipeWire node the portal handed us. */
  node: number
  width: number
  height: number
}

export interface PortalSession {
  /** The session handle, for closing it. */
  session: string
  streams: PortalStream[]
  /** A token the portal can use to skip the dialog after a restore. */
  restoreToken?: string
}

export interface PortalResponse {
  /** 0 success, 1 cancelled, 2 ended. */
  code: number
  /** The results dict, as gdbus printed it. */
  results: string
}

async function gdbus(args: string[]): Promise<string> {
  const { stdout } = await run('gdbus', args)
  return stdout
}

/** True when something owns org.freedesktop.portal.Desktop on the session bus. */
export async function portalAvailable(): Promise<boolean> {
  try {
    const out = await gdbus([
      'call',
      '--session',
      '--dest',
      'org.freedesktop.DBus',
      '--object-path',
      '/org/freedesktop/DBus',
      '--method',
      'org.freedesktop.DBus.NameHasOwner',
      PORTAL_DEST
    ])
    return out.includes('true')
  } catch {
    return false
  }
}

/** The Request object path a portal call hands back: `(objectpath '/...',)`. */
export function parseRequestPath(text: string): string | null {
  const match = /objectpath\s+'([^']+)'/.exec(text)
  return match?.[1] ?? null
}

/** The `(uint32 code, a{sv} results)` arguments of a Request.Response signal. */
export function parsePortalResponse(text: string): PortalResponse | null {
  const code = /uint32\s+(\d+)/.exec(text)
  if (!code) return null
  const at = text.indexOf('{')
  return {
    code: Number(code[1]),
    results: at === -1 ? '' : text.slice(at)
  }
}

export function parseSessionHandle(results: string): string | null {
  return /'session_handle'\s*:\s*<[^>]*?'([^']+)'/.exec(results)?.[1] ?? null
}

export function parseRestoreToken(results: string): string | undefined {
  return /'restore_token'\s*:\s*<[^>]*?'([^']+)'/.exec(results)?.[1]
}

/** The balanced `{…}` starting at `at`, or null when it never closes. */
function braced(text: string, at: number): string | null {
  if (text[at] !== '{') return null
  let depth = 0
  for (let i = at; i < text.length; i += 1) {
    const ch = text[i]
    if (ch === '{') depth += 1
    else if (ch === '}') {
      depth -= 1
      if (depth === 0) return text.slice(at, i + 1)
    }
  }
  return null
}

/** The streams the portal started: `[(uint32 node, {'size': <(w, h)>, …})]`. */
export function parseStreams(results: string): PortalStream[] {
  const streams: PortalStream[] = []
  const at = results.indexOf("'streams'")
  if (at === -1) return streams
  const start = results.indexOf('[', at)
  if (start === -1) return streams

  const entry = /\(uint32\s+(\d+),\s*\{/g
  entry.lastIndex = start

  for (;;) {
    const match = entry.exec(results)
    if (!match) break
    const body = braced(results, match.index + match[0].length - 1) ?? ''
    const size = /'size'\s*:\s*<\s*\(\s*(\d+)\s*,\s*(\d+)\s*\)\s*>/.exec(body)
    streams.push({
      node: Number(match[1]),
      width: size ? Number(size[1]) : 0,
      height: size ? Number(size[2]) : 0
    })
    entry.lastIndex = match.index + match[0].length + body.length
  }

  return streams
}

/** A line queue fed by a child process's stdout. */
class LineQueue {
  private readonly lines: string[] = []
  private readonly waiters: ((line: string) => void)[] = []

  push(line: string): void {
    const waiter = this.waiters.shift()
    if (waiter) waiter(line)
    else this.lines.push(line)
  }

  next(): Promise<string> {
    const line = this.lines.shift()
    if (line !== undefined) return Promise.resolve(line)
    return new Promise((resolve) => this.waiters.push(resolve))
  }
}

let tokenCounter = 0

function nextToken(): string {
  tokenCounter += 1
  return `harnesslab${process.pid}${tokenCounter}`
}

/**
 * One portal request.
 *
 * A portal method does not answer by return value: it returns a Request object
 * path, and the portal sends a Response signal on that path later — after the
 * permission dialog, if there is one. The monitor has to be listening before
 * the call, or a Response that comes back immediately is missed; so it is
 * started first and its banner awaited.
 */
async function portalRequest(
  method: string,
  args: string[],
  timeoutMs: number
): Promise<PortalResponse> {
  const monitor = spawn('gdbus', ['monitor', '--session', '--dest', PORTAL_DEST])
  const queue = new LineQueue()
  let buffer = ''

  monitor.stdout?.setEncoding('utf8')
  monitor.stdout?.on('data', (chunk: string) => {
    buffer += chunk
    let nl = buffer.indexOf('\n')
    while (nl !== -1) {
      const line = buffer.slice(0, nl)
      buffer = buffer.slice(nl + 1)
      if (line.trim() !== '') queue.push(line)
      nl = buffer.indexOf('\n')
    }
  })

  let timer: ReturnType<typeof setTimeout> | undefined
  const expired = new Promise<never>((_, reject) => {
    timer = setTimeout(() => {
      monitor.kill()
      reject(new Error('the portal did not answer — was the permission dialog left open?'))
    }, timeoutMs)
  })

  try {
    // The banner gdbus prints when its match rules are installed.
    await Promise.race([queue.next(), expired])

    const out = await gdbus([
      'call',
      '--session',
      '--dest',
      PORTAL_DEST,
      '--object-path',
      PORTAL_PATH,
      '--method',
      method,
      ...args
    ])
    const requestPath = parseRequestPath(out)
    if (!requestPath) throw new Error(`the portal returned no request path for ${method}`)

    for (;;) {
      const line = await Promise.race([queue.next(), expired])
      if (!line.includes('org.freedesktop.portal.Request.Response')) continue
      if (!line.startsWith(`${requestPath}:`)) continue
      const response = parsePortalResponse(line)
      if (response) return response
    }
  } finally {
    if (timer !== undefined) clearTimeout(timer)
    monitor.kill()
  }
}

function refused(what: string, code: number): Error {
  if (code === 1) return new Error(`${what} was cancelled — the permission dialog was dismissed`)
  if (code === 2) return new Error(`${what} was ended by the portal`)
  return new Error(`${what} failed (portal response ${code})`)
}

/**
 * Request a screen cast through xdg-desktop-portal.
 *
 * The portal shows its permission dialog when the stream starts; the response
 * arrives after the user accepts. A restore token is passed back when there is
 * one, so a stream restored after sleep does not ask again.
 */
export async function startScreenCast(restoreToken?: string): Promise<PortalSession> {
  const created = await portalRequest(
    `${SCREENCAST}.CreateSession`,
    [`{'handle_token': <'${nextToken()}'>, 'session_handle_token': <'${nextToken()}'>}`],
    DIALOG_TIMEOUT_MS
  )
  if (created.code !== 0) throw refused('the screen-cast session', created.code)

  const session = parseSessionHandle(created.results)
  if (!session) throw new Error('the portal returned no screen-cast session handle')

  const options = [
    `'handle_token': <'${nextToken()}'>`,
    `'types': <uint32 1>`,
    `'multiple': <false>`,
    `'cursor_mode': <uint32 2>`,
    `'persist_mode': <uint32 2>`
  ]
  if (restoreToken) options.push(`'restore_token': <'${restoreToken}'>`)

  const sources = await portalRequest(
    `${SCREENCAST}.SelectSources`,
    [`'${session}'`, `{${options.join(', ')}}`],
    DIALOG_TIMEOUT_MS
  )
  if (sources.code !== 0) throw refused('the screen-cast sources', sources.code)

  const started = await portalRequest(
    `${SCREENCAST}.Start`,
    [`'${session}'`, `''`, `{'handle_token': <'${nextToken()}'>}`],
    DIALOG_TIMEOUT_MS
  )
  if (started.code !== 0) throw refused('the screen-cast stream', started.code)

  const streams = parseStreams(started.results)
  if (streams.length === 0) throw new Error('the portal started a screen cast with no stream')

  return { session, streams, restoreToken: parseRestoreToken(started.results) }
}

export async function closeScreenCast(session: string): Promise<void> {
  try {
    await gdbus([
      'call',
      '--session',
      '--dest',
      PORTAL_DEST,
      '--object-path',
      session,
      '--method',
      'org.freedesktop.portal.Session.Close'
    ])
  } catch {
    // A session that is already gone needs no closing.
  }
}

/**
 * One frame from a PipeWire node, as PNG.
 *
 * `num-buffers=1` stops the pipeline after the first frame the compositor
 * sends, so this is one capture per call rather than a stream to police.
 */
export async function captureFrame(node: number, path: string): Promise<void> {
  const pipeline = [
    `pipewiresrc path=${node} num-buffers=1`,
    'videoconvert',
    'pngenc',
    `filesink location=${path}`
  ].join(' ! ')

  await new Promise<void>((resolve, reject) => {
    const child = spawn('gst-launch-1.0', ['-q', pipeline])
    let err = ''

    const timer = setTimeout(() => {
      child.kill()
      reject(
        new Error(`no frame arrived from the PipeWire node in ${Math.round(FRAME_TIMEOUT_MS / 1000)}s`)
      )
    }, FRAME_TIMEOUT_MS)

    child.stderr?.on('data', (chunk: Buffer) => {
      err += chunk.toString()
    })

    child.on('error', (e) => {
      clearTimeout(timer)
      reject(e)
    })

    child.on('close', (code) => {
      clearTimeout(timer)
      if (code === 0) resolve()
      else reject(new Error(`gst-launch-1.0 exited ${code}: ${err.trim().slice(0, 300) || 'no detail'}`))
    })
  })
}
