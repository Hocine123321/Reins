import type { Provider } from '../providers'
import type { Ledger } from '../shared/ledger'
import type { TokenUsage, Verdict, VerdictCheck } from '../shared/types'

/** What a verification returns: the verdict, and what it cost. */
export interface Verified {
  verdict: Verdict
  usage: TokenUsage
}

export interface VerifyInput {
  provider: Provider
  model: string
  goal: string
  ledger: Ledger
  description: string
  /** Data URL of the final screenshot — sent when there is no description to read. */
  frame?: string
  /** Recorded so a same-model verification can be flagged in the report. */
  worker: string
}

const SYSTEM = `You are an independent verifier. You did not perform this task.

You are given the user's original goal and what is on the screen now — a
description, a screenshot, or both. Decide, criterion by criterion, whether
the goal is actually met.

Rules:
- Judge only the original goal as written. Ignore any summary the agent wrote
  about its own work: a summary is a claim, not evidence.
- For each criterion emit exactly one line:
  PASS <criterion> :: <the concrete evidence you saw>
  FAIL <criterion> :: <what was expected and what is actually there>
- Evidence must be observable. "Row 4 shows 4120" is evidence. "It looks done"
  is not.
- List every criterion the goal implies, including ones the agent may not have
  considered. Omission is failure.
- Emit nothing else.`

/**
 * Independent verification.
 *
 * Runs on a different model from the one that did the work, sees the original
 * goal rather than the agent's account of it, and is required to produce
 * evidence per criterion. A verdict without evidence is a guess dressed up as a
 * check, and correlated guesses are how a confident failure survives review.
 */
export async function verify(input: VerifyInput): Promise<Verified> {
  const user = [
    `GOAL (verbatim): ${input.goal}`,
    '',
    'WHAT THE AGENT CLAIMS IT DID:',
    input.ledger.verification.length > 0
      ? input.ledger.verification.map((v) => `- ${v.criterion}: ${v.evidence}`).join('\n')
      : '(nothing recorded)',
    '',
    'WHAT IS ON SCREEN NOW:',
    input.description.trim() === ''
      ? input.frame
        ? '(no textual description — the attached screenshot is the current screen)'
        : '(no textual surface available; judge from the goal only)'
      : input.description,
    '',
    'Emit one PASS or FAIL line per criterion.'
  ].join('\n')

  const result = await input.provider.complete(input.model, {
    system: SYSTEM,
    user,
    tier: 'verifier',
    ...(input.frame ? { image: input.frame } : {}),
    maxTokens: 400
  })

  const usage = result.usage

  const checks: VerdictCheck[] = []
  for (const raw of result.text.split('\n')) {
    const line = raw.trim()
    if (line === '') continue
    const match = /^(PASS|FAIL)\s+(.+?)(?:\s*::\s*(.*))?$/i.exec(line)
    if (!match) continue
    const verdict = (match[1] ?? '').toUpperCase()
    checks.push({
      criterion: (match[2] ?? 'criterion').trim(),
      passed: verdict === 'PASS',
      evidence: (match[3] ?? '').trim() || '(no evidence offered)'
    })
  }

  const failed = checks.filter((c) => !c.passed)
  const missing = failed.map((c) => `${c.criterion} — ${c.evidence}`)

  // A verifier that produces no parsable line has not verified anything; treat
  // that as a failure rather than as a pass, and say why.
  if (checks.length === 0) {
    return {
      verdict: {
        pass: false,
        checks: [],
        missing: ['the verifier returned no parsable criterion; the run is unverified']
      },
      usage
    }
  }

  return { verdict: { pass: failed.length === 0, checks, missing }, usage }
}
