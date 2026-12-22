import { describe, expect, it } from 'vitest'
import { LineStream, parseLine, parseStream, tokenize } from '../src/shared/dsl'

describe('dsl', () => {
  it('parses coordinates', () => {
    expect(parseLine('click 412 388')).toEqual({ verb: 'click', x: 412, y: 388 })
    expect(parseLine('click 412 388 right x2')).toEqual({ verb: 'click', x: 412, y: 388, button: 'right', times: 2 })
    expect(parseLine('move 10 20 1.5')).toEqual({ verb: 'move', x: 10, y: 20, speed: 1.5 })
  })

  it('keeps quoted text intact, including spaces and escaped quotes', () => {
    expect(parseLine('type "hello world"')).toEqual({ verb: 'type', text: 'hello world' })
    expect(parseLine('type "say \\"hi\\""')).toEqual({ verb: 'type', text: 'say "hi"' })
  })

  it('targets an element either by id or by index', () => {
    expect(parseLine('press #cell-B2')).toEqual({ verb: 'press', target: 'cell-B2' })
    expect(parseLine('press 7')).toEqual({ verb: 'press', target: '7' })
  })

  it('rejects an unknown verb rather than silently ignoring it', () => {
    expect(() => parseLine('teleport 1 2')).toThrow(/unknown verb/)
  })

  it('reports bad lines instead of dropping them', () => {
    const parsed = parseStream('click 1 2\nteleport 3 4\nclick 5 6')
    expect(parsed.commands).toHaveLength(2)
    expect(parsed.errors).toHaveLength(1)
  })

  it('ignores comments and blank lines', () => {
    expect(parseLine('   ')).toBeNull()
    expect(parseLine('# a comment')).toBeNull()
  })

  it('handles commas from a model that thinks in JSON', () => {
    expect(tokenize('click, 1, 2')).toEqual(['click', '1', '2'])
  })
})

describe('line stream', () => {
  it('yields a command the moment its newline arrives', () => {
    const stream = new LineStream()
    expect(stream.push('click 1')).toHaveLength(0)
    expect(stream.push(' 2\n')).toHaveLength(1)
    expect(stream.push('type "a"\npress #x\n')).toHaveLength(2)
  })

  it('flushes a trailing command with no newline', () => {
    const stream = new LineStream()
    expect(stream.push('done "ok"')).toHaveLength(0)
    expect(stream.flush()).toEqual([{ verb: 'done', summary: 'ok' }])
  })

  it('does not re-emit a command already drained', () => {
    const stream = new LineStream()
    stream.push('click 1 2\n')
    expect(stream.drain()).toHaveLength(0)
  })
})
