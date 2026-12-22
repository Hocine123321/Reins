import type { Rect } from '../../../shared/types'

export interface MailMessage {
  id: string
  from: string
  subject: string
  body: string
  read: boolean
  /** Higher means newer. Tasks use this to decide which source is authoritative. */
  seq: number
}

export interface MailState {
  messages: MailMessage[]
  selectedId: string | null
}

export const MAIL_LIST = { x: 96, y: 128, w: 400, rowH: 64 } as const

export function createMail(): MailState {
  const seed: Omit<MailMessage, 'seq'>[] = [
    {
      id: 'm1',
      from: 'Priya Raman',
      subject: 'Q1 figures — final',
      body: 'Use 4120 for North Q1. The sheet still says 3900; that number is stale from the draft.',
      read: false
    },
    {
      id: 'm2',
      from: 'Finance Ops',
      subject: 'Expense policy v4',
      body: 'Claims over 250 need a receipt reference. Enter the reference in the last field before submitting.',
      read: false
    },
    {
      id: 'm3',
      from: 'Sam Okafor',
      subject: 'Re: Q1 figures',
      body: 'Ignore my earlier 3900 — Priya’s correction is the one that counts.',
      read: false
    },
    {
      id: 'm4',
      from: 'Travel Desk',
      subject: 'Bolt: the procedure',
      body: '1. Open Files. 2. Select the archive folder. 3. Name the destination Q1-pack. 4. Move the three region files only.',
      read: true
    },
    {
      id: 'm5',
      from: 'Adele Chen',
      subject: 'Reminder: settings audit',
      body: 'Dark mode off, notifications on, auto-update off. That is the compliance baseline.',
      read: true
    },
    {
      id: 'm6',
      from: 'No-reply',
      subject: 'Your week in review',
      body: 'Nothing to action here.',
      read: true
    },
    {
      id: 'm7',
      from: 'Priya Raman',
      subject: 'Follow-up — Q1 correction stands',
      body: 'Confirmed once more: 4120. Not 3900.',
      read: false
    },
    {
      id: 'm8',
      from: 'Sam Okafor',
      subject: 'Ignore the draft header',
      body: 'The header in the sheet says four files. There are five. Count them yourself.',
      read: false
    }
  ]
  return {
    messages: seed.map((m, i) => ({ ...m, read: m.read, seq: i + 1 })),
    selectedId: 'm1'
  }
}

export function messageRect(index: number): Rect {
  return {
    x: MAIL_LIST.x,
    y: MAIL_LIST.y + index * MAIL_LIST.rowH,
    w: MAIL_LIST.w,
    h: MAIL_LIST.rowH
  }
}

export function toolbarRects(): Record<string, Rect> {
  return {
    'btn-compose': { x: 96, y: 88, w: 104, h: 28 },
    'btn-markread': { x: 208, y: 88, w: 124, h: 28 }
  }
}

export function hitMessage(x: number, y: number): number | null {
  for (let i = 0; i < 8; i += 1) {
    const r = messageRect(i)
    if (x >= r.x && x < r.x + r.w && y >= r.y && y < r.y + r.h) return i
  }
  return null
}

/** The newest message whose subject or body mentions a term. Tasks rely on this. */
export function newestMentioning(state: MailState, term: string): MailMessage | null {
  const hits = state.messages.filter(
    (m) => m.subject.toLowerCase().includes(term) || m.body.toLowerCase().includes(term)
  )
  if (hits.length === 0) return null
  return hits.reduce((a, b) => (b.seq > a.seq ? b : a))
}

export function unreadCount(state: MailState): number {
  return state.messages.filter((m) => !m.read).length
}
