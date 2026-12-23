import type { Planner, SubscriptionId } from '../../shared/types'

/**
 * A planner answered by a subscription CLI the user already pays for.
 *
 * The renderer has no Node, so the call crosses to the main process, which
 * owns the CLI. It answers the planning call only: the per-step worker still
 * needs a vision model with an API key.
 */
export class SubscriptionPlanner implements Planner {
  readonly label: string

  constructor(
    private readonly subscription: SubscriptionId,
    label: string
  ) {
    this.label = label
  }

  async plan(goal: string): Promise<string> {
    return window.harnessLab.subscriptionPlan(this.subscription, goal)
  }
}
