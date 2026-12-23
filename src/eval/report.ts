import type { RunMode } from '../shared/types'
import { formatUsd } from '../shared/cost'
import type { SuiteResult } from './runner'

/**
 * The report.
 *
 * Deliberately blunt: it prints the number that matters (binary completion, per
 * mode), the number that decides whether the run is trustworthy (prefix
 * stability, verifier activity) and the number that decides whether it is
 * affordable (tokens, misclicks).
 */
export function renderReportMarkdown(result: SuiteResult): string {
  const { summary, lift } = result
  const lines: string[] = []

  lines.push('# Harness Lab report')
  lines.push('')
  lines.push(`- executor: \`${result.executor}\``)
  lines.push(`- provider: \`${result.provider}\``)
  lines.push(
    `- routing: worker \`${result.models.worker}\` · verifier \`${result.models.verifier}\` · decider \`${result.models.decider}\``
  )
  lines.push(`- run at: ${new Date(result.startedAt).toISOString()}`)
  lines.push(`- duration: ${(result.durationMs / 1000).toFixed(1)}s`)
  lines.push(`- digest: \`${result.digest}\``)
  lines.push('')

  lines.push('## Score')
  lines.push('')
  lines.push('| Mode | Passed | Binary completion | Median latency | p95 latency | Median task time | Steps | Tokens | Cost | Retries | Gate skips | Misclicks | Prefix stable |')
  lines.push('|---|---|---|---|---|---|---|---|---|---|---|---|---|')

  const order: RunMode[] = ['naive', 'harness']
  for (const mode of order) {
    const s = summary[mode]
    if (!s) continue
    lines.push(
      `| ${mode} | ${s.passed}/${s.total} | ${(s.rate * 100).toFixed(0)}% | ${s.medianLatencyMs} ms | ${s.p95LatencyMs} ms | ${(s.medianDurationMs / 1000).toFixed(1)} s | ${s.totalSteps} | ${s.totalTokens} | ${formatUsd(s.totalCost)} | ${s.retries} | ${s.gateSkips} | ${s.misclicks} | ${(s.prefixStability * 100).toFixed(0)}% |`
    )
  }
  lines.push('')

  if (lift === null) {
    lines.push('**Lift: not computable** — the baseline did not pass any task, so there is nothing to divide by.')
  } else {
    const verdict = lift >= 1.15 ? 'meets' : 'does **not** meet'
    lines.push(`**Lift: ${lift.toFixed(2)}×** — ${verdict} the 1.15× bar.`)
  }
  lines.push('')

  const harness = summary.harness
  if (harness && harness.prefixStability < 0.9) {
    lines.push(
      `> Prefix stability is ${(harness.prefixStability * 100).toFixed(0)}%. Below 90% means bands 1–3 are drifting and the provider is re-reading the whole prompt every step, which costs roughly a second each time.`
    )
    lines.push('')
  }

  lines.push('## Per task')
  lines.push('')
  lines.push('| Task | Mode | Passed | Steps | Evidence |')
  lines.push('|---|---|---|---|---|')
  for (const run of result.runs) {
    const evidence = run.evidence.replace(/\|/g, '\\|').slice(0, 160)
    lines.push(`| ${run.taskId} | ${run.mode} | ${run.passed ? 'yes' : 'no'} | ${run.steps.length} | ${evidence} |`)
  }
  lines.push('')

  const failovers = result.runs.filter((r) => (r.answeredBy?.length ?? 0) > 1)
  if (failovers.length > 0) {
    lines.push('## Where the provider failed over')
    lines.push('')
    for (const run of failovers) {
      lines.push(`- **${run.taskId}** (${run.mode}): ${(run.answeredBy ?? []).join(' → ')}`)
    }
    lines.push('')
  }

  const verifierRows = result.runs.filter((r) => r.verifierRejected)
  if (verifierRows.length > 0) {
    lines.push('## Where the verifier disagreed with the agent')
    lines.push('')
    for (const run of verifierRows) {
      lines.push(`- **${run.taskId}**: ${run.verifierEvidence.join('; ') || 'no evidence recorded'}`)
    }
    lines.push('')
  }

  return lines.join('\n')
}

export function toJson(result: SuiteResult): string {
  return JSON.stringify(
    {
      digest: result.digest,
      executor: result.executor,
      provider: result.provider,
      models: result.models,
      startedAt: result.startedAt,
      durationMs: result.durationMs,
      summary: result.summary,
      lift: result.lift,
      runs: result.runs.map((r) => ({
        taskId: r.taskId,
        mode: r.mode,
        passed: r.passed,
        evidence: r.evidence,
        steps: r.steps.length,
        usage: r.usage,
        durationMs: r.durationMs,
        verifierRejected: r.verifierRejected,
        verifierEvidence: r.verifierEvidence,
        noChangeClicks: r.noChangeClicks,
        prefixStability:
          r.steps.length === 0 ? 0 : r.steps.filter((s) => s.prefixStable).length / r.steps.length
      }))
    },
    null,
    2
  )
}
