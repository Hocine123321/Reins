import type { PlannedItem } from './types'

/**
 * The planning prompt.
 *
 * One call, before the loop starts, reads the goal and names what must become
 * true. It is given only the goal: the task's own item list is the comparison,
 * not the input — otherwise the harness is handed its own answers.
 */
export const PLAN_SYSTEM = `You plan a computer-use task before it starts.

Read the goal and list the things that must become true for the goal to be
done. Give each one an id and a condition that could be checked on the screen.

Emit one item per line, and nothing else:
ITEM <id> :: <what must become true>

Rules:
- An item is a condition, not an action: "B2 holds 4120", not "click B2".
- One item per requirement. A goal that names four values is four items.
- Give every item a distinct id in ASCII without spaces — use the control or
  field name the goal gives it: "B2", "amount-field", "m1".
- Do not restate the goal as one item when it names several requirements.
- Do not invent requirements the goal does not state.
- Never emit an empty list: every requirement the goal states must appear.`

const ITEM_LINE = /^ITEM\s+(\S+)\s*::\s*(.+)$/i

/** Tidy an id: no leading '#', no spaces, at most 32 characters. */
function tidyId(raw: string): string {
  return raw
    .trim()
    .replace(/^#+/, '')
    .replace(/[^A-Za-z0-9_.:-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 32)
}

/**
 * Parse the planner's reply.
 *
 * Lines that are not `ITEM <id> :: <label>` are ignored rather than guessed
 * at — prose around the list is normal, and prose instead of a list is the
 * "returned nothing" case the caller falls back on.
 */
export function parsePlan(text: string): PlannedItem[] {
  const items: PlannedItem[] = []
  const seen = new Set<string>()

  for (const raw of text.split('\n')) {
    const line = raw.trim().replace(/^[-*]\s+/, '')
    if (line === '') continue
    const match = ITEM_LINE.exec(line)
    if (!match) continue
    const id = tidyId(match[1] ?? '')
    const label = (match[2] ?? '').trim()
    if (id === '' || label === '') continue
    if (seen.has(id)) continue
    seen.add(id)
    items.push({ id, label })
  }

  return items
}

/**
 * What the planner produced, against the list the task declares.
 *
 * Compared by id. An id the planner renamed shows as both missed and extra,
 * and the Ledger tab prints both lists so that reads as a rename rather than
 * as a missed requirement.
 */
export function diffPlan(
  declared: PlannedItem[],
  produced: PlannedItem[]
): { missed: string[]; extra: string[] } {
  const producedIds = new Set(produced.map((i) => i.id))
  const declaredIds = new Set(declared.map((i) => i.id))

  return {
    missed: declared.filter((i) => !producedIds.has(i.id)).map((i) => i.id),
    extra: produced.filter((i) => !declaredIds.has(i.id)).map((i) => i.id)
  }
}
