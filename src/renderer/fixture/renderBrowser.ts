import type { Desktop } from './desktop'
import { paint } from './paint'
import { WINDOW } from './layout'
import type { Ctx2D } from './ctx'

/**
 * Browser renderer, used by the Electron window.
 *
 * It draws the same fixture through the same painter, so what the agent is
 * scored against in CI is what a human sees on screen.
 */
export function renderToDataUrl(desktop: Desktop, canvas?: HTMLCanvasElement): string {
  const target = canvas ?? document.createElement('canvas')
  if (target.width !== WINDOW.w) target.width = WINDOW.w
  if (target.height !== WINDOW.h) target.height = WINDOW.h
  const ctx = target.getContext('2d')
  if (!ctx) throw new Error('2d context unavailable')
  ctx.textBaseline = 'alphabetic'
  paint(ctx as unknown as Ctx2D, desktop)
  return target.toDataURL('image/png')
}

export function drawTo(desktop: Desktop, canvas: HTMLCanvasElement): void {
  renderToDataUrl(desktop, canvas)
}
