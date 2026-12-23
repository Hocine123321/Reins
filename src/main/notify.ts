import type { MissionStatus } from '../product/mission'

/**
 * The notification a mission ends with.
 *
 * A mission runs on the real desktop while the user may be somewhere else, so
 * when it ends the main process shows one system notification: the status on
 * the title, the goal on one line in the body. It is shown only when the
 * mission window is not focused — a focused window already says it — and
 * clicking it brings the mission window back to the front.
 *
 * The limits, stated in the README: macOS asks for notification permission
 * the first time; a denied permission, or a desktop with no notification
 * service, only means no notification is shown — the mission is still saved
 * and listed in the history.
 */
export type MissionEnd = MissionStatus | 'error'

export interface Notice {
  title: string
  body: string
}

/** Collapse a goal to one line: whitespace runs become one space, and a long line is cut with an ellipsis. */
export function oneLine(text: string, max = 120): string {
  const line = text.replace(/\s+/g, ' ').trim()
  if (line.length <= max) return line
  return `${line.slice(0, max - 1).trimEnd()}…`
}

/** What the notification says: the status on the title, the goal on one line in the body. */
export function missionNotice(goal: string, status: MissionEnd): Notice {
  return {
    title: `Harness Lab — mission ${status}`,
    body: oneLine(goal) || '(no goal)'
  }
}

/** A notification is shown only when the window that would say it is not focused. */
export function shouldNotify(supported: boolean, focused: boolean): boolean {
  return supported && !focused
}
