import type { Models, Tier } from '../shared/routing'
import type { CompleteOptions, CompleteResult, Provider } from './index'
import { log } from '../shared/log'

/**
 * What one provider can do: the model it runs for each tier, and whether its
 * models can read a screenshot.
 */
export interface Route {
  /** Named in the report when this provider answered. */
  label: string
  provider: Provider
  /**
   * The model this provider runs for each tier. An empty id means it has
   * none for that tier, and the route is skipped for it.
   */
  models: Models
  /** True when the models on this provider can read a screenshot attached to the call. */
  vision: boolean
}

/**
 * The capability router.
 *
 * The routing is per tier, never per conversation: every call is a job for
 * exactly one tier — the worker emits the DSL lines, the verifier judges the
 * final screen, the decider answers one bounded question. Each route in the
 * chain declares what its provider can do: the model it runs for that tier,
 * and whether its models can read a screenshot. The router sends the call to
 * the first route that can do the job, with that route's own model for the
 * tier, and fails over to the next when the call throws — a revoked key, a
 * rate limit, a server that is down. A route marked text-only is skipped
 * when a screenshot travels with the call, rather than sent an image it
 * cannot read.
 *
 * The ledger is the runtime's, not the router's: a failover mid-run changes
 * which provider answers the next call and nothing about what has been done.
 */
export class CapabilityRouter implements Provider {
  readonly id = 'router' as const
  readonly label = 'Capability router'

  private answered: string[] = []

  constructor(private readonly routes: Route[]) {}

  /** The providers that answered since the last reset, in the order they first did. */
  answeredBy(): string[] {
    return [...this.answered]
  }

  reset(): void {
    this.answered = []
    for (const route of this.routes) route.provider.reset?.()
  }

  async complete(_model: string, opts: CompleteOptions): Promise<CompleteResult> {
    // The route carries its own model for the tier: an OpenRouter id sent to
    // a local endpoint that has never heard of it is a 404, not a failover.
    const routes = this.routesFor(opts.tier, opts.image !== undefined)
    return this.tryEach(routes, { tier: opts.tier, hasImage: opts.image !== undefined }, (route) =>
      route.provider.complete(route.models[opts.tier], opts)
    )
  }

  async decide(_model: string, question: string, options: string[]): Promise<string> {
    const routes = this.routesFor('decider', false)
    return this.tryEach(routes, { tier: 'decider', hasImage: false }, (route) =>
      route.provider.decide(route.models.decider, question, options)
    )
  }

  /**
   * The models of every route merged, so the Run tab can offer them. A route
   * that cannot list is skipped; when none could, the first failure is thrown.
   */
  async listModels(): Promise<string[]> {
    const models: string[] = []
    let listed = 0
    let firstError: unknown = null
    for (const route of this.routes) {
      const list = route.provider.listModels
      if (!list) continue
      try {
        const ids = await list.call(route.provider)
        for (const id of ids) {
          if (!models.includes(id)) models.push(id)
        }
        listed += 1
      } catch (err) {
        if (firstError === null) firstError = err
      }
    }
    if (listed === 0 && firstError !== null) {
      throw firstError instanceof Error ? firstError : new Error(String(firstError))
    }
    return models
  }

  /** The routes that can take this call, in the order they are tried. */
  private routesFor(tier: Tier, hasImage: boolean): Route[] {
    const withModel = this.routes.filter((route) => route.models[tier].trim() !== '')
    if (withModel.length === 0) {
      throw new Error(`No provider has a model for the ${tier} tier — set one in Routing.`)
    }
    if (!hasImage) return withModel
    const reading = withModel.filter((route) => route.vision)
    if (reading.length === 0) {
      throw new Error(
        `No configured provider can read a screenshot for the ${tier} tier — ${withModel
          .map((route) => route.label)
          .join(', ')} ${withModel.length === 1 ? 'is' : 'are'} marked text-only.`
      )
    }
    return reading
  }

  private async tryEach<T>(
    routes: Route[],
    job: { tier: Tier; hasImage: boolean },
    call: (route: Route) => Promise<T>
  ): Promise<T> {
    let lastError: unknown = null
    for (let i = 0; i < routes.length; i += 1) {
      const route = routes[i]
      if (route === undefined) continue
      const model = route.models[job.tier]
      const startedAt = Date.now()
      try {
        const result = await call(route)
        if (!this.answered.includes(route.label)) this.answered.push(route.label)
        log('info', 'router', `call ok — ${route.label}`, {
          tier: job.tier,
          model,
          image: job.hasImage,
          ms: Date.now() - startedAt
        })
        return result
      } catch (err) {
        lastError = err
        log('warn', 'router', `call failed — ${route.label}`, {
          tier: job.tier,
          model,
          image: job.hasImage,
          ms: Date.now() - startedAt,
          failover: i < routes.length - 1,
          error: err instanceof Error ? err.message.slice(0, 300) : String(err).slice(0, 300)
        })
      }
    }
    if (lastError instanceof Error) throw lastError
    throw new Error('every provider failed')
  }
}
