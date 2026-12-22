/**
 * The drawing surface abstraction.
 *
 * Both the browser's `CanvasRenderingContext2D` and `@napi-rs/canvas`'s context
 * satisfy this shape, which is what lets one painter draw the same fixture in
 * the Electron window and in a headless CI run with no display at all.
 */
export interface Ctx2D {
  fillStyle: string
  strokeStyle: string
  lineWidth: number
  font: string
  textBaseline: string
  fillRect(x: number, y: number, w: number, h: number): void
  strokeRect(x: number, y: number, w: number, h: number): void
  clearRect(x: number, y: number, w: number, h: number): void
  fillText(text: string, x: number, y: number): void
  measureText(text: string): { width: number }
  beginPath(): void
  closePath(): void
  moveTo(x: number, y: number): void
  lineTo(x: number, y: number): void
  arc(x: number, y: number, r: number, start: number, end: number): void
  stroke(): void
  fill(): void
  save(): void
  restore(): void
  setLineDash(dash: number[]): void
}

/** Clip text to a width so a long cell value cannot bleed into the next column. */
export function ellipsize(ctx: Ctx2D, text: string, maxWidth: number): string {
  if (ctx.measureText(text).width <= maxWidth) return text
  let lo = 0
  let hi = text.length
  while (lo < hi) {
    const mid = Math.ceil((lo + hi) / 2)
    const candidate = `${text.slice(0, mid)}…`
    if (ctx.measureText(candidate).width <= maxWidth) lo = mid
    else hi = mid - 1
  }
  return `${text.slice(0, Math.max(0, lo))}…`
}
