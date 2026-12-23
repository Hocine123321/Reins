import type { Annotation, Command, MouseButton } from './types'

/**
 * The line-oriented action DSL.
 *
 * It is line-oriented on purpose. The executor acts on a line the moment its
 * newline arrives, while the model is still writing the next one — that is
 * where most of the perceived speed comes from, and a JSON-per-action protocol
 * throws it away.
 */

export const DSL_GRAMMAR = `move X Y [speed]
click X Y [left|right|middle] [xN]
double X Y
drag X1 Y1 X2 Y2
scroll X Y DX DY
type "text"
type #N "text"
key ctrl+s
release
wait MS
find "a description of a control"
press #N
focus #N
done "summary"
abort "reason"
point X Y
circle X Y R
arrow X1 Y1 X2 Y2
label X Y "text"
text "words"
clear`

export class DslError extends Error {
  constructor(
    message: string,
    readonly line: string
  ) {
    super(message)
    this.name = 'DslError'
  }
}

/** Split a line into tokens, keeping double-quoted strings intact. */
export function tokenize(line: string): string[] {
  const out: string[] = []
  let i = 0
  while (i < line.length) {
    const ch = line[i]
    if (ch === undefined) break
    if (ch === ' ' || ch === '\t' || ch === ',') {
      i += 1
      continue
    }
    if (ch === '"') {
      i += 1
      let buf = ''
      while (i < line.length) {
        const c = line[i]
        if (c === undefined) break
        if (c === '\\' && line[i + 1] === '"') {
          buf += '"'
          i += 2
          continue
        }
        if (c === '"') {
          i += 1
          break
        }
        buf += c
        i += 1
      }
      out.push(buf)
      continue
    }
    let buf = ''
    while (i < line.length) {
      const c = line[i]
      if (c === undefined) break
      if (c === ' ' || c === '\t' || c === ',') break
      buf += c
      i += 1
    }
    out.push(buf)
  }
  return out
}

const BUTTONS: ReadonlySet<string> = new Set(['left', 'right', 'middle'])

function num(token: string | undefined, what: string, line: string): number {
  if (token === undefined) throw new DslError(`missing ${what}`, line)
  const n = Number(token)
  if (!Number.isFinite(n)) throw new DslError(`${what} is not a number: ${token}`, line)
  return n
}

function int(token: string | undefined, what: string, line: string): number {
  return Math.round(num(token, what, line))
}

/** `#cell-B2`, `#3` — an element reference. The executor decides which. */
function targetRef(token: string | undefined, line: string): string {
  if (token === undefined) throw new DslError('missing element reference', line)
  const t = token.startsWith('#') ? token.slice(1) : token
  if (t === '') throw new DslError('element reference is empty', line)
  if (!/^[A-Za-z0-9_.:-]+$/.test(t)) throw new DslError(`element reference has odd characters: ${token}`, line)
  return t
}

export function parseLine(raw: string): Command | null {
  const line = raw.trim()
  if (line === '' || line.startsWith('#') || line.startsWith('//')) return null

  const tokens = tokenize(line)
  const verb = tokens[0]
  if (verb === undefined) return null
  const rest = tokens.slice(1)

  switch (verb) {
    case 'move':
      return {
        verb: 'move',
        x: int(rest[0], 'x', line),
        y: int(rest[1], 'y', line),
        ...(rest[2] !== undefined ? { speed: num(rest[2], 'speed', line) } : {})
      }

    case 'click': {
      const buttonToken = rest.find((t) => BUTTONS.has(t.toLowerCase()))
      const repeatToken = rest.find((t) => /^x\d+$/i.test(t))
      const nums = rest.filter((t) => /^-?\d+$/.test(t))
      return {
        verb: 'click',
        x: int(nums[0], 'x', line),
        y: int(nums[1], 'y', line),
        ...(buttonToken ? { button: buttonToken.toLowerCase() as MouseButton } : {}),
        ...(repeatToken ? { times: Number(repeatToken.slice(1)) } : {})
      }
    }

    case 'double':
      return { verb: 'double', x: int(rest[0], 'x', line), y: int(rest[1], 'y', line) }

    case 'drag':
      return {
        verb: 'drag',
        x1: int(rest[0], 'x1', line),
        y1: int(rest[1], 'y1', line),
        x2: int(rest[2], 'x2', line),
        y2: int(rest[3], 'y2', line)
      }

    case 'scroll':
      return {
        verb: 'scroll',
        x: int(rest[0], 'x', line),
        y: int(rest[1], 'y', line),
        dx: int(rest[2], 'dx', line),
        dy: int(rest[3], 'dy', line)
      }

    case 'type': {
      if (rest[0]?.startsWith('#')) {
        return { verb: 'type', text: rest.slice(1).join(' '), target: targetRef(rest[0], line) }
      }
      return { verb: 'type', text: rest.join(' ') }
    }

    case 'key':
      if (rest.length === 0) throw new DslError('key needs a key', line)
      return { verb: 'key', keys: rest.join('') }

    case 'release':
      return { verb: 'release' }

    case 'wait':
      return { verb: 'wait', ms: Math.max(0, int(rest[0], 'milliseconds', line)) }

    case 'find':
      return { verb: 'find', description: rest.join(' ') }

    case 'press':
      return { verb: 'press', target: targetRef(rest[0], line) }

    case 'focus':
      return { verb: 'focus', target: targetRef(rest[0], line) }

    case 'done':
      return { verb: 'done', summary: rest.join(' ') }

    case 'abort':
      return { verb: 'abort', reason: rest.join(' ') }

    case 'point':
      return { verb: 'point', x: int(rest[0], 'x', line), y: int(rest[1], 'y', line) }

    case 'circle':
      return {
        verb: 'circle',
        x: int(rest[0], 'x', line),
        y: int(rest[1], 'y', line),
        r: Math.max(4, int(rest[2], 'radius', line))
      }

    case 'arrow':
      return {
        verb: 'arrow',
        x1: int(rest[0], 'x1', line),
        y1: int(rest[1], 'y1', line),
        x2: int(rest[2], 'x2', line),
        y2: int(rest[3], 'y2', line)
      }

    case 'label':
      return {
        verb: 'label',
        x: int(rest[0], 'x', line),
        y: int(rest[1], 'y', line),
        text: rest.slice(2).join(' ')
      }

    case 'text':
      return { verb: 'text', text: rest.join(' ') }

    case 'clear':
      return { verb: 'clear' }

    default:
      throw new DslError(`unknown verb: ${verb}`, line)
  }
}

/** True when a command draws on the overlay instead of acting on the desktop. */
export function isAnnotation(cmd: Command): cmd is Annotation {
  return (
    cmd.verb === 'point' ||
    cmd.verb === 'circle' ||
    cmd.verb === 'arrow' ||
    cmd.verb === 'label' ||
    cmd.verb === 'text' ||
    cmd.verb === 'clear'
  )
}

export interface ParsedStream {
  commands: Command[]
  lines: string[]
  errors: string[]
}

/** Parse a whole response. Invalid lines are reported, never silently dropped. */
export function parseStream(text: string): ParsedStream {
  const commands: Command[] = []
  const lines: string[] = []
  const errors: string[] = []
  for (const raw of text.split('\n')) {
    if (raw.trim() === '') continue
    try {
      const cmd = parseLine(raw)
      if (cmd) {
        commands.push(cmd)
        lines.push(raw.trim())
      }
    } catch (err) {
      errors.push(err instanceof Error ? err.message : String(err))
    }
  }
  return { commands, lines, errors }
}

/**
 * Incremental reader: feed it a growing buffer, get back every command whose
 * line is now complete. The runtime calls this on each streamed delta, so an
 * action can be executed while later ones are still being generated.
 */
export class LineStream {
  private buffer = ''
  private consumed = 0

  push(delta: string): Command[] {
    this.buffer += delta
    return this.drain()
  }

  /** Return the commands completed since the last call. */
  drain(): Command[] {
    const out: Command[] = []
    let idx = this.buffer.indexOf('\n', this.consumed)
    while (idx !== -1) {
      const line = this.buffer.slice(this.consumed, idx)
      this.consumed = idx + 1
      try {
        const cmd = parseLine(line)
        if (cmd) out.push(cmd)
      } catch {
        // A malformed line is the model's problem; the loop keeps going and the
        // verifier will catch the shortfall. Surfaced in the step record.
      }
      idx = this.buffer.indexOf('\n', this.consumed)
    }
    return out
  }

  /** Anything left when the stream closes without a trailing newline. */
  flush(): Command[] {
    const rest = this.buffer.slice(this.consumed)
    this.consumed = this.buffer.length
    try {
      const cmd = parseLine(rest)
      return cmd ? [cmd] : []
    } catch {
      return []
    }
  }
}

export function formatCommand(cmd: Command): string {
  switch (cmd.verb) {
    case 'move':
      return `move ${cmd.x} ${cmd.y}${cmd.speed !== undefined ? ` ${cmd.speed}` : ''}`
    case 'click':
      return `click ${cmd.x} ${cmd.y}${cmd.button ? ` ${cmd.button}` : ''}${cmd.times ? ` x${cmd.times}` : ''}`
    case 'double':
      return `double ${cmd.x} ${cmd.y}`
    case 'drag':
      return `drag ${cmd.x1} ${cmd.y1} ${cmd.x2} ${cmd.y2}`
    case 'scroll':
      return `scroll ${cmd.x} ${cmd.y} ${cmd.dx} ${cmd.dy}`
    case 'type':
      return cmd.target ? `type ${cmd.target} "${cmd.text}"` : `type "${cmd.text}"`
    case 'key':
      return `key ${cmd.keys}`
    case 'release':
      return 'release'
    case 'wait':
      return `wait ${cmd.ms}`
    case 'find':
      return `find "${cmd.description}"`
    case 'press':
      return `press ${cmd.target}`
    case 'focus':
      return `focus ${cmd.target}`
    case 'done':
      return `done "${cmd.summary}"`
    case 'abort':
      return `abort "${cmd.reason}"`
    case 'point':
      return `point ${cmd.x} ${cmd.y}`
    case 'circle':
      return `circle ${cmd.x} ${cmd.y} ${cmd.r}`
    case 'arrow':
      return `arrow ${cmd.x1} ${cmd.y1} ${cmd.x2} ${cmd.y2}`
    case 'label':
      return `label ${cmd.x} ${cmd.y} "${cmd.text}"`
    case 'text':
      return `text "${cmd.text}"`
    case 'clear':
      return 'clear'
  }
}
