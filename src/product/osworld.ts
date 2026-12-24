import type { Models } from '../shared/routing'

export interface BenchmarkRow {
  taskId: string
  passed: boolean
  durationMs: number
  cost: number
  steps: number
  /** Each step's capture-to-first-action latency, in ms. */
  latenciesMs: number[]
  gateSkips: number
  /** How the verdict was reached: an OSWorld evaluator, or the mission's verifier. */
  evaluator: string
}

export interface BenchmarkSummary {
  total: number
  passed: number
  rate: number
  /** Median task time, in ms — what OpenAI reported beside accuracy. */
  medianDurationMs: number
  p50LatencyMs: number
  p95LatencyMs: number
  totalCost: number
  /** Total task time across the run, in ms — the denominator of cost per hour. */
  interactiveMs: number
  /** USD spent per hour of interactive desktop time; null when no time was spent. */
  costPerHour: number | null
}

export interface BenchmarkMeta {
  provider: string
  executor: string
  models: Models
  runAt: number
}

export interface OsworldTask {
  id: string
  instruction: string
  /** The task's own OSWorld evaluator block, kept verbatim. */
  evaluator: unknown
}

/**
 * Read an OSWorld task file: one task object or an array of them. Only the id,
 * the instruction and the evaluator block are needed to run the task and let
 * OSWorld score it — the rest of the task (snapshot, config) is OSWorld's to
 * set up.
 */
export function parseOsworldTasks(text: string): OsworldTask[] {
  const raw = JSON.parse(text) as unknown
  const list = Array.isArray(raw) ? raw : [raw]
  const out: OsworldTask[] = []
  list.forEach((entry, index) => {
    if (entry === null || typeof entry !== 'object') return
    const record = entry as Record<string, unknown>
    const idValue = record['id'] ?? record['task_id'] ?? record['taskId']
    const instructionValue = record['instruction'] ?? record['Instruction'] ?? record['goal']
    if (typeof instructionValue !== 'string' || instructionValue.trim() === '') return
    const id = typeof idValue === 'string' && idValue.trim() !== '' ? idValue.trim() : `task-${index + 1}`
    out.push({ id, instruction: instructionValue.trim(), evaluator: record['evaluator'] ?? null })
  })
  return out
}

function percentile(values: number[], p: number): number {
  if (values.length === 0) return 0
  const sorted = [...values].sort((a, b) => a - b)
  const index = Math.min(sorted.length - 1, Math.max(0, Math.round((p / 100) * (sorted.length - 1))))
  return sorted[index] ?? 0
}

/** The middle value; the mean of the two middle values for an even count. */
function median(values: number[]): number {
  if (values.length === 0) return 0
  const sorted = [...values].sort((a, b) => a - b)
  const mid = Math.floor(sorted.length / 2)
  if (sorted.length % 2 === 1) return sorted[mid] ?? 0
  return ((sorted[mid - 1] ?? 0) + (sorted[mid] ?? 0)) / 2
}

/** The numbers OpenAI put beside completion: task time, step latency, cost per hour. */
export function summariseBenchmark(rows: BenchmarkRow[]): BenchmarkSummary {
  const total = rows.length
  const passed = rows.filter((row) => row.passed).length
  const durations = rows.map((row) => row.durationMs)
  const latencies = rows.flatMap((row) => row.latenciesMs.filter((ms) => ms > 0))
  const totalCost = rows.reduce((sum, row) => sum + row.cost, 0)
  const interactiveMs = rows.reduce((sum, row) => sum + row.durationMs, 0)
  return {
    total,
    passed,
    rate: total === 0 ? 0 : passed / total,
    medianDurationMs: median(durations),
    p50LatencyMs: percentile(latencies, 50),
    p95LatencyMs: percentile(latencies, 95),
    totalCost,
    interactiveMs,
    costPerHour: interactiveMs > 0 ? totalCost / (interactiveMs / 3_600_000) : null
  }
}

export function renderBenchmarkMarkdown(
  summary: BenchmarkSummary,
  rows: BenchmarkRow[],
  meta: BenchmarkMeta
): string {
  const lines: string[] = []
  lines.push('# Reins — OSWorld 2.1 run')
  lines.push('')
  lines.push(`- executor: \`${meta.executor}\``)
  lines.push(`- provider: \`${meta.provider}\``)
  lines.push(
    `- routing: worker \`${meta.models.worker}\` · verifier \`${meta.models.verifier}\` · decider \`${meta.models.decider}\``
  )
  lines.push(`- run at: ${new Date(meta.runAt).toISOString()}`)
  lines.push('')
  lines.push('## Compared like for like')
  lines.push('')
  lines.push('| Completion | Median task time | p50 step latency | p95 step latency | Cost per interactive hour |')
  lines.push('|---|---|---|---|---|')
  lines.push(
    `| ${(summary.rate * 100).toFixed(0)}% (${summary.passed}/${summary.total}) | ${(summary.medianDurationMs / 1000).toFixed(1)} s | ${summary.p50LatencyMs} ms | ${summary.p95LatencyMs} ms | ${
      summary.costPerHour === null ? '—' : `$${summary.costPerHour.toFixed(2)}`
    } |`
  )
  lines.push('')
  lines.push('The 20-task fixture suite stays the deterministic regression check (`pnpm score`); this is the real-desktop comparison.')
  lines.push('')
  lines.push('## Per task')
  lines.push('')
  lines.push('| Task | Passed | Task time | Steps | Gate skips | Cost | Evaluator |')
  lines.push('|---|---|---|---|---|---|---|')
  for (const row of rows) {
    const evaluator = row.evaluator.replace(/\|/g, '\\|').slice(0, 120)
    lines.push(
      `| ${row.taskId} | ${row.passed ? 'yes' : 'no'} | ${(row.durationMs / 1000).toFixed(1)} s | ${row.steps} | ${row.gateSkips} | $${row.cost.toFixed(4)} | ${evaluator} |`
    )
  }
  lines.push('')
  return lines.join('\n')
}
