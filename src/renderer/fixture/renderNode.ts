import { createCanvas } from '@napi-rs/canvas'
import type { Desktop } from './desktop'
import { paint } from './paint'
import { WINDOW } from './layout'
import type { Ctx2D } from './ctx'

/**
 * Headless renderer, used by `scripts/score.ts` in CI.
 *
 * No display, no Electron, no GPU: the fixture is drawn into a buffer and
 * encoded to PNG in-process. This is why the suite can be scored on any
 * `ubuntu-latest` runner without xvfb.
 */
export function renderToPng(desktop: Desktop): Buffer {
  const canvas = createCanvas(WINDOW.w, WINDOW.h)
  const ctx = canvas.getContext('2d') as unknown as Ctx2D
  ctx.textBaseline = 'alphabetic'
  paint(ctx, desktop)
  return canvas.toBuffer('image/png')
}

export function renderToDataUrl(desktop: Desktop): string {
  return `data:image/png;base64,${renderToPng(desktop).toString('base64')}`
}
