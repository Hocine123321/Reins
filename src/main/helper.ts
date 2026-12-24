import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process'
import { createInterface, type Interface } from 'node:readline'
import { unlink, writeFile } from 'node:fs/promises'
import { log } from '../shared/log'

/** A file written before the helper starts — its script, for instance. */
export interface HelperFile {
  path: string
  content: string
}

export interface HelperOptions {
  /** The executable to keep alive: powershell.exe, osascript, or a test's node. */
  command: string
  args: string[]
  /** Files written before every start and removed when it stops. */
  files?: HelperFile[]
  /** How long one request may take, in ms. */
  timeoutMs?: number
  /** How long the helper may take to announce itself, in ms. */
  startTimeoutMs?: number
}

export interface HelperHandshake {
  [key: string]: unknown
}

interface Pending {
  resolve: (value: unknown) => void
  reject: (error: Error) => void
  timer: NodeJS.Timeout
}

/**
 * A long-lived desktop helper: one process that answers JSON lines on stdin
 * and stdout, kept alive across actions instead of a fresh PowerShell or
 * osascript process per click.
 *
 * Protocol: the helper prints one JSON line with `"ready": true` when it is up;
 * every request is `{"id": N, "op": "...", ...}` on a line, and every reply is
 * `{"id": N, "ok": true, "result": ...}` or `{"id": N, "ok": false, "error": "..."}`.
 * Requests are serialised: a desktop takes one action at a time. A helper that
 * dies or times out is restarted by the next request.
 */
export class DesktopHelper {
  private child: ChildProcessWithoutNullStreams | null = null
  private reader: Interface | null = null
  private starting: Promise<HelperHandshake> | null = null
  private handshake: HelperHandshake | null = null
  private nextId = 1
  private waiting = new Map<number, Pending>()
  private queue: Promise<unknown> = Promise.resolve()
  private stderrTail = ''
  private stopped = false

  constructor(private readonly opts: HelperOptions) {}

  get running(): boolean {
    return this.child !== null && this.handshake !== null
  }

  /** Start the helper when it is not running, and resolve with its handshake. */
  start(): Promise<HelperHandshake> {
    if (this.child !== null && this.handshake !== null) return Promise.resolve(this.handshake)
    if (this.starting !== null) return this.starting
    this.stopped = false
    this.starting = this.spawnHelper().finally(() => {
      this.starting = null
    })
    return this.starting
  }

  private async spawnHelper(): Promise<HelperHandshake> {
    for (const file of this.opts.files ?? []) {
      await writeFile(file.path, file.content, 'utf8')
    }

    const child = spawn(this.opts.command, this.opts.args, {
      stdio: ['pipe', 'pipe', 'pipe'],
      windowsHide: true
    })
    log('info', 'helper', `spawning ${this.programName()}`, { pid: child.pid ?? null })
    this.child = child
    this.handshake = null
    this.stderrTail = ''
    this.stopped = false

    const reader = createInterface({ input: child.stdout })
    this.reader = reader

    let resolveStart!: (value: HelperHandshake) => void
    let rejectStart!: (error: Error) => void
    const readyPromise = new Promise<HelperHandshake>((resolve, reject) => {
      resolveStart = resolve
      rejectStart = reject
    })

    const startTimer = setTimeout(() => {
      rejectStart(new Error(`${this.programName()} did not answer in time`))
      if (this.child === child) {
        this.child = null
        this.handshake = null
      }
      this.killChild(child)
    }, this.opts.startTimeoutMs ?? 40_000)

    reader.on('line', (line) => {
      if (this.child !== child) return
      const trimmed = line.trim()
      if (trimmed === '') return
      let msg: Record<string, unknown>
      try {
        msg = JSON.parse(trimmed) as Record<string, unknown>
      } catch {
        // Anything that is not JSON is chatter, not a reply.
        return
      }
      if (msg['ready'] === true && typeof msg['id'] !== 'number') {
        clearTimeout(startTimer)
        this.handshake = msg
        log('info', 'helper', `ready — ${this.programName()}`, {
          version: typeof msg['version'] === 'string' ? msg['version'] : null
        })
        resolveStart(msg)
        return
      }
      const id = typeof msg['id'] === 'number' ? msg['id'] : null
      if (id === null) return
      const pending = this.waiting.get(id)
      if (!pending) return
      this.waiting.delete(id)
      clearTimeout(pending.timer)
      if (msg['ok'] === true) pending.resolve(msg['result'])
      else pending.reject(new Error(typeof msg['error'] === 'string' ? msg['error'] : `${this.programName()} failed`))
    })

    const failed = (why: string): void => {
      clearTimeout(startTimer)
      const error = new Error(why)
      log('warn', 'helper', `stopped — ${this.programName()}`, { reason: why.slice(0, 300) })
      const active = this.child === child
      if (active) {
        this.handshake = null
        this.child = null
      }
      if (this.reader === reader) this.reader = null
      if (active) {
        for (const pending of this.waiting.values()) {
          clearTimeout(pending.timer)
          pending.reject(error)
        }
        this.waiting.clear()
      }
      rejectStart(error)
      // A restarted helper rewrites the same files; only tidy up when no child is live.
      setTimeout(() => {
        if (this.child === null) void this.removeFiles()
      }, 100)
    }

    child.stderr.on('data', (chunk: Buffer | string) => {
      this.stderrTail = (this.stderrTail + String(chunk)).slice(-2000)
    })
    child.on('error', (err) => {
      failed(`${this.programName()} could not start: ${err.message}`)
    })
    child.on('exit', (code, signal) => {
      const detail = this.stderrTail
        .split('\n')
        .map((line) => line.trim())
        .filter((line) => line !== '')[0]
      const why =
        detail !== undefined
          ? detail.slice(0, 300)
          : `${this.programName()} exited (${signal ?? `code ${String(code)}`})`
      failed(why)
    })

    return readyPromise
  }

  private programName(): string {
    const base = this.opts.command.split(/[\\/]/).pop()
    return base !== undefined && base !== '' ? base : this.opts.command
  }

  private killChild(target: ChildProcessWithoutNullStreams | null = this.child): void {
    if (target !== null && !target.killed) {
      try {
        target.stdin.end()
      } catch {
        // The pipe may already be gone.
      }
      try {
        target.kill()
      } catch {
        // Already dead.
      }
    }
  }

  private async removeFiles(): Promise<void> {
    for (const file of this.opts.files ?? []) {
      await unlink(file.path).catch(() => undefined)
    }
  }

  /**
   * Send one request and wait for its reply. Requests are serialised in order.
   */
  request<T>(op: string, params: Record<string, unknown> = {}, timeoutMs?: number): Promise<T> {
    const run = this.queue.then(() => this.doRequest<T>(op, params, timeoutMs))
    this.queue = run.then(
      () => undefined,
      () => undefined
    )
    return run
  }

  private async doRequest<T>(
    op: string,
    params: Record<string, unknown>,
    timeoutMs?: number
  ): Promise<T> {
    if (this.stopped) throw new Error(`${this.programName()} was stopped`)
    await this.start()
    const child = this.child
    if (child === null || child.stdin.destroyed) {
      throw new Error(`${this.programName()} is not running`)
    }
    const id = this.nextId
    this.nextId += 1
    const line = JSON.stringify({ id, op, ...params })
    const limit = timeoutMs ?? this.opts.timeoutMs ?? 20_000

    return await new Promise<T>((resolve, reject) => {
      const timer = setTimeout(() => {
        this.waiting.delete(id)
        log('warn', 'helper', `timeout waiting for ${op} — ${this.programName()}`, { timeoutMs: limit })
        reject(new Error(`${this.programName()} did not answer in time`))
        // A helper stuck on one call is killed so the next call starts fresh.
        if (this.child === child) {
          this.child = null
          this.handshake = null
        }
        this.killChild(child)
      }, limit)
      this.waiting.set(id, {
        resolve: (value) => resolve(value as T),
        reject,
        timer
      })
      try {
        child.stdin.write(`${line}\n`)
      } catch (err) {
        clearTimeout(timer)
        this.waiting.delete(id)
        reject(err instanceof Error ? err : new Error(String(err)))
      }
    })
  }

  /** Stop the helper for good; the next request starts a new one. */
  stop(): void {
    this.stopped = true
    this.killChild()
    this.reader?.close()
    this.reader = null
    this.handshake = null
  }
}
