import { describe, expect, it } from 'vitest'
import { BAND1_SYSTEM, buildBands, prefixSurvived, renderPrompt } from '../src/shared/bands'
import { createLedger } from '../src/shared/ledger'
import type { Element } from '../src/shared/types'

const element: Element = {
  id: 'cell-B2',
  app: 'sheet',
  role: 'cell',
  name: 'cell B2',
  rect: { x: 10, y: 20, w: 100, h: 30 }
}

describe('prompt bands', () => {
  it('keeps the prefix identical when nothing changed', () => {
    const ledger = createLedger('do the thing')
    const a = buildBands({ ledger, trajectory: [], elements: [element], hint: '', now: 1000 })
    const b = buildBands({ ledger, trajectory: [], elements: [element], hint: '', now: 2000 }, a)
    expect(b.prefixHash).toBe(a.prefixHash)
    expect(prefixSurvived(a, b)).toBe(true)
  })

  it('changes the prefix when the ledger changes', () => {
    const a = buildBands({ ledger: createLedger('x'), trajectory: [], elements: [], hint: '', now: 1 })
    const changed = createLedger('x')
    changed.facts.push({ claim: 'B2 is 4120', source: 'frame 3', observedAt: 5 })
    const b = buildBands({ ledger: changed, trajectory: [], elements: [], hint: '', now: 2 }, a)
    expect(b.prefixHash).not.toBe(a.prefixHash)
    // A real state change is allowed to break the cache.
    expect(prefixSurvived(a, b)).toBe(true)
  })

  it('does not let the clock, the hint or the element list into the prefix', () => {
    // The whole point: time and the volatile tail must not invalidate the cache.
    const ledger = createLedger('x')
    const a = buildBands({ ledger, trajectory: [], elements: [element], hint: '', now: 1 })
    const b = buildBands(
      {
        ledger,
        trajectory: [],
        elements: [{ ...element, rect: { x: 99, y: 99, w: 1, h: 1 } }],
        hint: 'try harder',
        now: 999999
      },
      a
    )
    expect(b.prefixHash).toBe(a.prefixHash)
    expect(prefixSurvived(a, b)).toBe(true)
    expect(b.band4).toContain('try harder')
  })

  it('flags a prefix that moved while the bands stood still', () => {
    const ledger = createLedger('x')
    const a = buildBands({ ledger, trajectory: [], elements: [], hint: '', now: 1 })
    // Simulate something volatile having leaked into the cached region: the
    // bands are the same, but the hash was computed over different bytes.
    const tampered = { ...a, prefixHash: 'deadbeef' }
    expect(prefixSurvived(tampered, a)).toBe(false)
  })

  it('keeps the frame out of the cached prefix and attaches it to the prompt', () => {
    const ledger = createLedger('x')
    const a = buildBands({ ledger, trajectory: [], elements: [], hint: '', now: 1 })
    const b = buildBands(
      { ledger, trajectory: [], elements: [], hint: '', now: 2, frame: 'data:image/png;base64,AAAA' },
      a
    )
    // The frame is volatile: it may not move the prefix hash.
    expect(b.prefixHash).toBe(a.prefixHash)
    expect(prefixSurvived(a, b)).toBe(true)
    expect(b.band4).toContain('FRAME:')
    expect(renderPrompt(b).image).toBe('data:image/png;base64,AAAA')
    expect(renderPrompt(a).image).toBeUndefined()
  })

  it('tells the model there is no element tree when there is none', () => {
    const bands = buildBands({ ledger: createLedger('x'), trajectory: [], elements: [], hint: '', now: 1 })
    expect(bands.band4).toContain('no element tree')
  })

  it('keeps the grammar in the cached band, and the frame in the volatile band', () => {
    const ledger = createLedger('x')
    const bands = buildBands({ ledger, trajectory: [], elements: [element], hint: '', now: 1 })
    expect(bands.band1).toBe(BAND1_SYSTEM)
    expect(bands.band1).toContain('release')
    expect(bands.band4).toContain('cell-B2')
    expect(bands.band4).toContain('NOW:')

    const prompt = renderPrompt(bands)
    expect(prompt.system).toContain(BAND1_SYSTEM.slice(0, 40))
    expect(prompt.user).toContain('NOW:')
  })
})
