import type { Command } from '../shared/types'

/**
 * How long a consequential-action review card waits before the action goes
 * ahead. The rules stay instant on the action line; the human gets a short
 * window to cancel, not an unbounded wait.
 */
export const REVIEW_PAUSE_MS = 5000

/** The words that name an irreversible act — a submit, a delete, a send, a pay. */
const IRREVERSIBLE = /\b(submit|delete|remove|trash|send|pay|purchase|confirm|apply)\b/i

/** True when a type targets a field whose name says it is a password. */
export function isPasswordField(target: string | undefined): boolean {
  return target !== undefined && /pass(word|wd|code)?/i.test(target)
}

/**
 * The question to ask before a command runs, or null when it is reversible.
 *
 * Two rules, both said out loud rather than left to the model: a submit or a
 * delete asks first, and typing into a password field asks first. A click in an
 * unknown place is not held back — the agent would never get anything done.
 */
export function confirmReason(cmd: Command): string | null {
  if (cmd.verb === 'type' && isPasswordField(cmd.target)) {
    return `Type into ${cmd.target} — is it a password field?`
  }
  if ((cmd.verb === 'press' || cmd.verb === 'focus') && IRREVERSIBLE.test(cmd.target)) {
    return `Press ${cmd.target} — is it irreversible?`
  }
  if (cmd.verb === 'key' && /^(return|enter)$/i.test(cmd.keys.trim())) {
    return 'Press return — this may submit.'
  }
  return null
}
