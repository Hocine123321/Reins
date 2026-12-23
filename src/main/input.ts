import type { Command } from '../shared/types'

/**
 * One input call, parsed and rounded — what a platform's script will do.
 *
 * The Windows executor (SendInput) and the macOS one (CGEvent) share this:
 * the DSL is the same, and so is what a chord means. Modifiers are the
 * canonical names `ctrl`, `shift`, `alt` and `win` (the Command / Windows
 * key); each platform maps them to its own keys.
 */
export type InputCall =
  | { kind: 'move'; x: number; y: number }
  | { kind: 'click'; x: number; y: number; button: string; times: number }
  | { kind: 'drag'; x1: number; y1: number; x2: number; y2: number }
  | { kind: 'scroll'; x: number; y: number; dx: number; dy: number }
  | { kind: 'type'; text: string }
  | { kind: 'key'; mods: string; key: string }
  | { kind: 'release' }

function whole(value: number): number {
  return Math.round(Number.isFinite(value) ? value : 0)
}

/**
 * Split a chord like `ctrl+shift+t` into its modifiers and its key. A
 * modifier this does not know is passed through, so the platform's helper
 * names it in its error instead of the chord being silently dropped.
 */
export function parseChord(keys: string): InputCall | null {
  const text = keys.trim()
  if (text === '') return null
  const parts = text
    .split('+')
    .map((part) => part.trim())
    .filter((part) => part !== '')
  // `ctrl++` is ctrl and the plus key: the split loses the plus itself.
  if (text.endsWith('++')) parts.push('plus')
  if (parts.length === 0) return null

  const key = parts[parts.length - 1] ?? ''
  const mods: string[] = []
  for (let i = 0; i < parts.length - 1; i += 1) {
    const part = (parts[i] ?? '').toLowerCase()
    if (part === 'ctrl' || part === 'control') mods.push('ctrl')
    else if (part === 'shift') mods.push('shift')
    else if (part === 'alt' || part === 'option') mods.push('alt')
    else if (part === 'win' || part === 'super' || part === 'meta' || part === 'cmd' || part === 'command') {
      mods.push('win')
    } else mods.push(part)
  }
  return { kind: 'key', mods: mods.join(','), key }
}

/** The input call a command means, or null when it is not an input call. */
export function inputCall(cmd: Command): InputCall | null {
  switch (cmd.verb) {
    case 'move':
      return { kind: 'move', x: whole(cmd.x), y: whole(cmd.y) }
    case 'click':
      return {
        kind: 'click',
        x: whole(cmd.x),
        y: whole(cmd.y),
        button: cmd.button ?? 'left',
        times: Math.max(1, whole(cmd.times ?? 1))
      }
    case 'double':
      return { kind: 'click', x: whole(cmd.x), y: whole(cmd.y), button: 'left', times: 2 }
    case 'drag':
      return {
        kind: 'drag',
        x1: whole(cmd.x1),
        y1: whole(cmd.y1),
        x2: whole(cmd.x2),
        y2: whole(cmd.y2)
      }
    case 'scroll':
      return { kind: 'scroll', x: whole(cmd.x), y: whole(cmd.y), dx: whole(cmd.dx), dy: whole(cmd.dy) }
    case 'type':
      return { kind: 'type', text: cmd.text }
    case 'key':
      return parseChord(cmd.keys)
    case 'release':
      return { kind: 'release' }
    default:
      return null
  }
}
