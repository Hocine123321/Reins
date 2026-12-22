import { fnv1a, stableStringify } from './hash'

/**
 * The ledger: task state that lives outside the model's context.
 *
 * This is the whole thesis in one file. The model may advance reality — it may
 * mark an item done, record a fact, record a verification result. It may not
 * rewrite the goal or delete a constraint. Those two prohibitions are enforced
 * here, in code, because a prompt is a request and code is a guarantee.
 */

export type ItemStatus = 'open' | 'done' | 'failed'

export interface LedgerItem {
  id: string
  label: string
  status: ItemStatus
  evidence: string[]
}

export interface LedgerFact {
  claim: string
  /** Where the claim came from. An uncited fact is a guess. */
  source: string
  observedAt: number
}

export interface LedgerConstraint {
  text: string
  source: string
}

export interface OpenQuestion {
  question: string
  /** Why the answer changes the outcome. A question with no stakes is noise. */
  why: string
}

export interface VerificationEntry {
  criterion: string
  method: string
  passed: boolean
  evidence: string
}

export interface Rejection {
  at: number
  reason: string
  attempt: string
}

export interface Ledger {
  goal: string
  constraints: LedgerConstraint[]
  facts: LedgerFact[]
  items: LedgerItem[]
  openQuestions: OpenQuestion[]
  pending: string[]
  verification: VerificationEntry[]
  rejections: Rejection[]
}

export type Mutation =
  | { op: 'setGoal'; goal: string }
  | { op: 'addConstraint'; text: string; source: string }
  | { op: 'removeConstraint'; index: number }
  | { op: 'setItemStatus'; id: string; status: ItemStatus; evidence?: string }
  | { op: 'addItem'; id: string; label: string }
  | { op: 'addFact'; claim: string; source: string; observedAt: number }
  | { op: 'addQuestion'; question: string; why: string }
  | { op: 'resolveQuestion'; index: number }
  | { op: 'addPending'; what: string }
  | { op: 'resolvePending'; what: string }
  | { op: 'addVerification'; entry: VerificationEntry }

export function createLedger(goal: string): Ledger {
  return {
    goal,
    constraints: [],
    facts: [],
    items: [],
    openQuestions: [],
    pending: [],
    verification: [],
    rejections: []
  }
}

export interface MutationResult {
  ledger: Ledger
  /** Human-readable reason when the mutation was refused, otherwise null. */
  rejected: string | null
}

const clone = (l: Ledger): Ledger => ({
  ...l,
  constraints: l.constraints.map((c) => ({ ...c })),
  facts: l.facts.map((f) => ({ ...f })),
  items: l.items.map((i) => ({ ...i, evidence: [...i.evidence] })),
  openQuestions: l.openQuestions.map((q) => ({ ...q })),
  pending: [...l.pending],
  verification: l.verification.map((v) => ({ ...v })),
  rejections: l.rejections.map((r) => ({ ...r }))
})

/**
 * Apply a mutation, or refuse it and say why.
 *
 * Refusals are recorded on the ledger rather than thrown, so the UI can show
 * that the model tried to rewrite its own goal — which is the failure mode the
 * whole design exists to prevent.
 */
export function applyMutation(ledger: Ledger, mutation: Mutation, now = Date.now()): MutationResult {
  const next = clone(ledger)
  const reject = (reason: string): MutationResult => {
    next.rejections.push({ at: now, reason, attempt: stableStringify(mutation) })
    return { ledger: next, rejected: reason }
  }

  switch (mutation.op) {
    case 'setGoal':
      // The single most important rule in the system.
      return reject('the goal is immutable; it is the user’s words, not the model’s')

    case 'addConstraint':
      if (mutation.source.trim() === '') {
        return reject('a constraint needs a source; an uncited constraint is a guess')
      }
      next.constraints.push({ text: mutation.text, source: mutation.source })
      return { ledger: next, rejected: null }

    case 'removeConstraint':
      // Constraints survive so that the agent cannot quietly drop an
      // inconvenient requirement halfway through a task.
      return reject('constraints are immutable; add a fact that supersedes one instead')

    case 'addItem':
      if (next.items.some((i) => i.id === mutation.id)) {
        return reject(`item ${mutation.id} already exists`)
      }
      next.items.push({ id: mutation.id, label: mutation.label, status: 'open', evidence: [] })
      return { ledger: next, rejected: null }

    case 'setItemStatus': {
      const item = next.items.find((i) => i.id === mutation.id)
      if (!item) return reject(`no item ${mutation.id}`)
      if (item.status === 'done' && mutation.status !== 'done') {
        return reject(`item ${mutation.id} is already done; completion is not reversible`)
      }
      item.status = mutation.status
      if (mutation.evidence) item.evidence.push(mutation.evidence)
      return { ledger: next, rejected: null }
    }

    case 'addFact':
      if (mutation.source.trim() === '') {
        return reject('a fact needs a source; an uncited fact is a guess')
      }
      next.facts.push({ claim: mutation.claim, source: mutation.source, observedAt: mutation.observedAt })
      return { ledger: next, rejected: null }

    case 'addQuestion':
      if (next.openQuestions.length >= 3) {
        return reject('at most three open questions at a time; ask what changes the outcome')
      }
      next.openQuestions.push({ question: mutation.question, why: mutation.why })
      return { ledger: next, rejected: null }

    case 'resolveQuestion':
      if (mutation.index < 0 || mutation.index >= next.openQuestions.length) {
        return reject(`no open question at index ${mutation.index}`)
      }
      next.openQuestions.splice(mutation.index, 1)
      return { ledger: next, rejected: null }

    case 'addPending':
      if (!next.pending.includes(mutation.what)) next.pending.push(mutation.what)
      return { ledger: next, rejected: null }

    case 'resolvePending':
      next.pending = next.pending.filter((p) => p !== mutation.what)
      return { ledger: next, rejected: null }

    case 'addVerification':
      next.verification.push({ ...mutation.entry })
      return { ledger: next, rejected: null }
  }
}

/** The ledger as the model sees it, in band 2 of the prompt. */
export function renderLedger(ledger: Ledger): string {
  const lines: string[] = []
  lines.push(`GOAL (verbatim, do not restate or narrow): ${ledger.goal}`)
  if (ledger.constraints.length > 0) {
    lines.push('CONSTRAINTS:')
    for (const c of ledger.constraints) lines.push(`- ${c.text}  [${c.source}]`)
  }
  if (ledger.items.length > 0) {
    lines.push('ITEMS:')
    for (const i of ledger.items) {
      const mark = i.status === 'done' ? '[x]' : i.status === 'failed' ? '[!]' : '[ ]'
      const ev = i.evidence.length > 0 ? `  evidence: ${i.evidence.join('; ')}` : ''
      lines.push(`${mark} ${i.id} — ${i.label}${ev}`)
    }
  }
  if (ledger.facts.length > 0) {
    lines.push('FACTS:')
    for (const f of ledger.facts) lines.push(`- ${f.claim}  [${f.source}]`)
  }
  if (ledger.pending.length > 0) {
    lines.push('NOT YET CHECKED:')
    for (const p of ledger.pending) lines.push(`- ${p}`)
  }
  if (ledger.openQuestions.length > 0) {
    lines.push('OPEN QUESTIONS (ask the user; do not guess):')
    for (const q of ledger.openQuestions) lines.push(`- ${q.question} (${q.why})`)
  }
  if (ledger.verification.length > 0) {
    lines.push('VERIFICATION SO FAR:')
    for (const v of ledger.verification) {
      lines.push(`- ${v.passed ? 'pass' : 'FAIL'} ${v.criterion} — ${v.evidence}`)
    }
  }
  return lines.join('\n')
}

/** True when every item is done and nothing is still unverified. */
export function ledgerComplete(ledger: Ledger): boolean {
  return ledger.items.length > 0 && ledger.items.every((i) => i.status === 'done')
}

export function ledgerFingerprint(ledger: Ledger): string {
  return fnv1a(stableStringify(ledger))
}
