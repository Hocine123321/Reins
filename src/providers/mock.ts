import type { CompleteOptions, CompleteResult, Provider } from './index'
import { LineStream, parseLine } from '../shared/dsl'

/**
 * The mock provider: a scripted oracle.
 *
 * It exists so the loop, the executor, the ledger and the scorer can all be
 * exercised in CI with no key, no network and no model. It is *not* a stand-in
 * for a model: it replays a fixed script, so it cannot show a quality gain.
 * Any claim about the harness has to come from a real-model run.
 *
 * The script is read through a callback rather than passed in, because the
 * executor resets to a different task between runs and the provider has to
 * follow it.
 */
export class MockProvider implements Provider {
  readonly id = 'mock' as const
  readonly label = 'Mock (scripted oracle, no key)'

  private cursor = 0
  private lastScript: string[] | null = null

  constructor(
    private readonly scriptFor: () => string[],
    /** How many lines one turn yields. The baseline takes only the first anyway. */
    private readonly batch = 6
  ) {}

  reset(): void {
    this.cursor = 0
    this.lastScript = null
  }

  async complete(_model: string, opts: CompleteOptions): Promise<CompleteResult> {
    const script = this.scriptFor()
    if (script !== this.lastScript) {
      this.lastScript = script
      this.cursor = 0
    }

    const slice = script.slice(this.cursor, this.cursor + this.batch)
    this.cursor += slice.length
    const text = slice.length > 0 ? `${slice.join('\n')}\n` : ''

    // Stream it the way a real provider would, so the line-streaming path is
    // genuinely exercised rather than bypassed.
    if (opts.onDelta) {
      for (const ch of text) opts.onDelta(ch)
    }

    return { text, usage: { input: 0, output: text.length, cached: 0 } }
  }

  async decide(_model: string, _question: string, options: string[]): Promise<string> {
    return options[0] ?? 'no'
  }

  /** Exposed so a test can assert every scripted line is valid DSL. */
  static validate(script: string[]): string[] {
    const errors: string[] = []
    for (const line of script) {
      try {
        parseLine(line)
      } catch (err) {
        errors.push(`${line}: ${err instanceof Error ? err.message : String(err)}`)
      }
    }
    return errors
  }

  static countLines(script: string[]): number {
    const stream = new LineStream()
    return stream.push(`${script.join('\n')}\n`).length
  }
}
