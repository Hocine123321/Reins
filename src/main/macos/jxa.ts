import type { InputCall } from '../input'

/**
 * The osascript (JXA) side of the macOS executor.
 *
 * Every call — the probe, one mouse action, one key chord, one typed string,
 * a release — is one `osascript` process running a small JavaScript for
 * Automation script from a temporary file. JXA's ObjC bridge reaches
 * CoreGraphics directly, so mouse movement, clicks, the wheel and key chords
 * are posted as Quartz `CGEvent`s; typed text goes through System Events'
 * `keystroke`, which follows the keyboard layout and handles any Unicode.
 * The frame is taken by the system's `screencapture` tool.
 *
 * Scripts are pure ASCII — typed text is embedded as an escaped JSON string
 * literal, so it cannot break out of the code — and start with a marker
 * comment that the test runner's fake osascript reads.
 */

export interface MacProbe {
  /** True when this process is trusted for Accessibility — CGEvent needs it. */
  ax: boolean
  /** True when the process holds Screen Recording permission — screencapture needs it. */
  screen: boolean
  /** The main display's bounds, in points — the space CGEvent coordinates are in. */
  bounds: { x: number; y: number; w: number; h: number }
  /** The main display's size in pixels — the size of one captured frame. */
  pixels: { w: number; h: number }
}

function num(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null
}

/** Read the probe's JSON: permissions, the main display in points and in pixels. */
export function parseMacProbe(text: string): MacProbe | null {
  try {
    const raw = JSON.parse(text.trim()) as Record<string, unknown>
    const bounds = raw['bounds'] as Record<string, unknown> | null | undefined
    const pixels = raw['pixels'] as Record<string, unknown> | null | undefined
    if (!bounds || !pixels) return null
    const bx = num(bounds['x'])
    const by = num(bounds['y'])
    const bw = num(bounds['w'])
    const bh = num(bounds['h'])
    const pw = num(pixels['w'])
    const ph = num(pixels['h'])
    if (bx === null || by === null || bw === null || bh === null || pw === null || ph === null) {
      return null
    }
    return {
      ax: raw['ax'] === true,
      screen: raw['screen'] === true,
      bounds: { x: bx, y: by, w: bw, h: bh },
      pixels: { w: pw, h: ph }
    }
  } catch {
    return null
  }
}

/**
 * The probe: the two macOS permissions, and the main display's bounds in
 * points (where CGEvent posts) beside its size in pixels (where a capture
 * lands). The scale between them is what turns the model's frame coordinates
 * into points — 2 on a Retina display, 1 on a plain one.
 */
export function probeScript(): string {
  return [
    `// harness-probe`,
    `ObjC.import('ApplicationServices')`,
    `ObjC.import('CoreGraphics')`,
    `function run() {`,
    `  var id = $.CGMainDisplayID()`,
    `  var b = $.CGDisplayBounds(id)`,
    `  var ax = false`,
    `  try { ax = $.AXIsProcessTrusted() === true } catch (e) { ax = false }`,
    `  var scr = true`,
    `  try { scr = $.CGPreflightScreenCaptureAccess() === true } catch (e) { scr = true }`,
    `  return JSON.stringify({`,
    `    ax: ax,`,
    `    screen: scr,`,
    `    bounds: { x: b.origin.x, y: b.origin.y, w: b.size.width, h: b.size.height },`,
    `    pixels: { w: $.CGDisplayPixelsWide(id), h: $.CGDisplayPixelsHigh(id) }`,
    `  })`,
    `}`
  ].join('\n')
}

/** A JS string literal, escaped to ASCII so the script file never needs another encoding. */
function jsString(text: string): string {
  return JSON.stringify(text).replace(/[\u0080-\uffff]/g, (ch) => {
    const code = ch.charCodeAt(0)
    return `\\u${code.toString(16).padStart(4, '0')}`
  })
}

/** Typed text goes through System Events, which follows the keyboard layout. */
export function typeScript(text: string): string {
  return [
    `// harness-type`,
    `function run() {`,
    `  var se = Application('System Events')`,
    `  se.keystroke(${jsString(text)})`,
    `}`
  ].join('\n')
}

/** One key chord as a CGEvent key press and release, with the modifier flag bits. */
export function keyScript(code: number, flags: number): string {
  return [
    `// harness-key`,
    `ObjC.import('CoreGraphics')`,
    `function run() {`,
    `  var flags = ${flags}`,
    `  var down = $.CGEventCreateKeyboardEvent(null, ${code}, true)`,
    `  $.CGEventSetFlags(down, flags)`,
    `  $.CGEventPost($.kCGHIDEventTap, down)`,
    `  var up = $.CGEventCreateKeyboardEvent(null, ${code}, false)`,
    `  $.CGEventSetFlags(up, flags)`,
    `  $.CGEventPost($.kCGHIDEventTap, up)`,
    `}`
  ].join('\n')
}

/** Release: every modifier key up, every mouse button up, where the pointer is. */
export function releaseScript(): string {
  return [
    `// harness-release`,
    `ObjC.import('CoreGraphics')`,
    `function run() {`,
    `  var mods = [55, 56, 58, 59]`,
    `  for (var i = 0; i < mods.length; i++) {`,
    `    $.CGEventPost($.kCGHIDEventTap, $.CGEventCreateKeyboardEvent(null, mods[i], false))`,
    `  }`,
    `  var at = $.CGEventGetLocation($.CGEventCreate(null))`,
    `  var types = [$.kCGEventLeftMouseUp, $.kCGEventRightMouseUp, $.kCGEventOtherMouseUp]`,
    `  var buttons = [$.kCGMouseButtonLeft, $.kCGMouseButtonRight, $.kCGMouseButtonCenter]`,
    `  for (var j = 0; j < types.length; j++) {`,
    `    $.CGEventPost($.kCGHIDEventTap, $.CGEventCreateMouseEvent(null, types[j], at, buttons[j]))`,
    `  }`,
    `}`
  ].join('\n')
}

/** A mouse call in points — image pixels already converted for CGEvent. */
export type MousePlan =
  | { kind: 'move'; x: number; y: number }
  | { kind: 'click'; x: number; y: number; button: string; times: number }
  | { kind: 'drag'; x1: number; y1: number; x2: number; y2: number }
  | { kind: 'scroll'; x: number; y: number; dx: number; dy: number }

/** The CGEvent constants for a button name: down type, up type, button. */
function buttonOf(button: string): { down: string; up: string; button: string } {
  if (button === 'right') {
    return {
      down: '$.kCGEventRightMouseDown',
      up: '$.kCGEventRightMouseUp',
      button: '$.kCGMouseButtonRight'
    }
  }
  if (button === 'middle') {
    return {
      down: '$.kCGEventOtherMouseDown',
      up: '$.kCGEventOtherMouseUp',
      button: '$.kCGMouseButtonCenter'
    }
  }
  return {
    down: '$.kCGEventLeftMouseDown',
    up: '$.kCGEventLeftMouseUp',
    button: '$.kCGMouseButtonLeft'
  }
}

/**
 * One mouse call as CGEvent posts, in points.
 *
 * A click sets the mouse event's click state — 1 is kCGMouseEventClickState —
 * to its number in the repeat, so a double click is a double click to the app
 * and not two unrelated clicks. A drag moves in small steps with the button
 * held, which is what apps that track the drag expect to see.
 */
export function mouseScript(plan: MousePlan): string {
  const lines = [
    `// harness-mouse`,
    `ObjC.import('CoreGraphics')`,
    `function run() {`,
    `  function post(type, x, y, button) {`,
    `    $.CGEventPost($.kCGHIDEventTap, $.CGEventCreateMouseEvent(null, type, $.CGPointMake(x, y), button))`,
    `  }`,
    `  function press(type, x, y, button, count) {`,
    `    var e = $.CGEventCreateMouseEvent(null, type, $.CGPointMake(x, y), button)`,
    `    $.CGEventSetIntegerValueField(e, 1, count)`,
    `    $.CGEventPost($.kCGHIDEventTap, e)`,
    `  }`
  ]

  switch (plan.kind) {
    case 'move':
      lines.push(
        `  post($.kCGEventMouseMoved, ${plan.x}, ${plan.y}, $.kCGMouseButtonLeft)`
      )
      break
    case 'click': {
      const b = buttonOf(plan.button)
      lines.push(
        `  post($.kCGEventMouseMoved, ${plan.x}, ${plan.y}, $.kCGMouseButtonLeft)`,
        `  for (var i = 1; i <= ${plan.times}; i++) {`,
        `    press(${b.down}, ${plan.x}, ${plan.y}, ${b.button}, i)`,
        `    press(${b.up}, ${plan.x}, ${plan.y}, ${b.button}, i)`,
        `  }`
      )
      break
    }
    case 'drag':
      lines.push(
        `  post($.kCGEventMouseMoved, ${plan.x1}, ${plan.y1}, $.kCGMouseButtonLeft)`,
        `  press($.kCGEventLeftMouseDown, ${plan.x1}, ${plan.y1}, $.kCGMouseButtonLeft, 1)`,
        `  for (var i = 1; i <= 8; i++) {`,
        `    var x = Math.round(${plan.x1} + (${plan.x2} - ${plan.x1}) * i / 8)`,
        `    var y = Math.round(${plan.y1} + (${plan.y2} - ${plan.y1}) * i / 8)`,
        `    post($.kCGEventLeftMouseDragged, x, y, $.kCGMouseButtonLeft)`,
        `    delay(0.012)`,
        `  }`,
        `  press($.kCGEventLeftMouseUp, ${plan.x2}, ${plan.y2}, $.kCGMouseButtonLeft, 1)`
      )
      break
    case 'scroll':
      // dy > 0 scrolls down, as in the DSL; CGEvent's wheel delta is positive
      // for up. The second wheel is horizontal, positive for left.
      lines.push(
        `  post($.kCGEventMouseMoved, ${plan.x}, ${plan.y}, $.kCGMouseButtonLeft)`,
        `  $.CGEventPost($.kCGHIDEventTap, $.CGEventCreateScrollWheelEvent2(null, 1, 2, ${-plan.dy}, ${-plan.dx}, 0))`
      )
      break
  }

  lines.push(`}`)
  return lines.join('\n')
}

/**
 * macOS virtual key codes (ANSI layout), by the key name the DSL writes —
 * the shared chord parser's canonical names come first, then aliases.
 */
const KEYCODES: Record<string, number> = {
  a: 0, s: 1, d: 2, f: 3, h: 4, g: 5, z: 6, x: 7, c: 8, v: 9, b: 11, q: 12, w: 13, e: 14, r: 15, y: 16, t: 17,
  '1': 18, '2': 19, '3': 20, '4': 21, '5': 23, '6': 22, '7': 26, '8': 28, '9': 25, '0': 29,
  o: 31, u: 32, i: 34, p: 35, l: 37, j: 38, k: 40, n: 45, m: 46,
  return: 36, enter: 36, tab: 48, space: 49, backspace: 51, delete: 117, del: 117, escape: 53, esc: 53,
  right: 124, left: 123, down: 125, up: 126, home: 115, end: 119, pageup: 116, pagedown: 121,
  '-': 27, '=': 24, '[': 33, ']': 30, ';': 41, ',': 43, '.': 47, '/': 44, '`': 50, "'": 39, '\\': 42,
  minus: 27, equal: 24, plus: 24, comma: 43, period: 47, dot: 47, slash: 44, quote: 39, backslash: 42,
  f1: 122, f2: 120, f3: 99, f4: 118, f5: 96, f6: 97, f7: 98, f8: 100, f9: 101, f10: 109, f11: 103, f12: 111
}

/** The macOS virtual key code for a key name, or null when macOS has no such key. */
export function macKey(name: string): number | null {
  const lower = name.toLowerCase()
  const code = KEYCODES[lower]
  return code === undefined ? null : code
}

const MOD_FLAGS: Record<string, number> = {
  ctrl: 0x00040000, // kCGEventFlagMaskControl
  shift: 0x00020000, // kCGEventFlagMaskShift
  alt: 0x00080000, // kCGEventFlagMaskAlternate
  win: 0x00100000 // kCGEventFlagMaskCommand
}

/** The CGEventFlags bits for canonical modifier names; throws on a name macOS does not know. */
export function modFlags(mods: string): number {
  let flags = 0
  for (const raw of mods.split(',')) {
    const name = raw.trim().toLowerCase()
    if (name === '') continue
    const bit = MOD_FLAGS[name]
    if (bit === undefined) throw new Error(`unknown modifier: ${name}`)
    flags |= bit
  }
  return flags
}

/** True when a call is a mouse call that has to be posted as CGEvent. */
export function isMouse(call: InputCall): boolean {
  return call.kind === 'move' || call.kind === 'click' || call.kind === 'drag' || call.kind === 'scroll'
}
