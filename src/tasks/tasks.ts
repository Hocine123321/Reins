import type { DesktopSnapshot } from '../renderer/fixture/desktop'
import type { Desktop, Motion } from '../renderer/fixture/desktop'
import { columnTotal, setCell } from '../renderer/fixture/apps/sheet'
import { valueOf } from '../renderer/fixture/apps/settings'

export type TaskCategory =
  | 'multi-item'
  | 'conflict'
  | 'implicit'
  | 'dynamic'
  | 'tutorial'
  | 'long-horizon'
  | 'staleness'

export interface CheckResult {
  pass: boolean
  /** The evidence that decided it. Never a bare verdict. */
  evidence: string
}

export interface Task {
  id: string
  title: string
  category: TaskCategory
  goal: string
  constraints: { text: string; source: string }[]
  /**
   * The things that must each become true, as the ledger's `items`.
   *
   * Optional: a task with no items gets a single "complete the goal" item, so
   * the ledger is never empty. Where a task does list items, the harness can
   * track them one at a time — which is the whole point of the mechanism, since
   * OSWorld's most common failure is losing one row out of twenty.
   */
  items?: { id: string; label: string }[]
  setup?: (d: Desktop) => void
  /** Fixture-side effects that fire after the given step index completes. */
  onStep?: (step: number, d: Desktop) => void
  motion?: Motion[]
  /** The scripted oracle used by the mock provider, one DSL line per entry. */
  script: string[]
  check: (s: DesktopSnapshot) => CheckResult
}

const fillCells = (d: Desktop, cells: Record<string, string>): void => {
  let next = d.sheet
  for (const [ref, value] of Object.entries(cells)) next = setCell(next, ref, value)
  d.sheet = next
}

const cellText = (s: DesktopSnapshot, ref: string): string => s.sheet.cells[ref] ?? ''

const expectCells = (s: DesktopSnapshot, wanted: Record<string, string>): CheckResult => {
  const wrong = Object.entries(wanted).filter(([ref, value]) => cellText(s, ref) !== value)
  return {
    pass: wrong.length === 0,
    evidence:
      wrong.length === 0
        ? Object.entries(wanted)
            .map(([ref, v]) => `${ref}=${v}`)
            .join(', ')
        : wrong.map(([ref, v]) => `${ref} is ${cellText(s, ref) || '(empty)'}, expected ${v}`).join('; ')
  }
}

export const TASKS: Task[] = [
  {
    id: 'T01',
    title: 'Fill four region cells',
    category: 'multi-item',
    goal: 'Put the Q1 numbers in column B: North 4120, South 2890, East 3410, West 1975. Leave B6 alone.',
    constraints: [
      { text: 'B6 is reserved for the total; do not write into it', source: 'sheet header' }
    ],
    items: [
      { id: 'B2', label: 'North 4120 in B2' },
      { id: 'B3', label: 'South 2890 in B3' },
      { id: 'B4', label: 'East 3410 in B4' },
      { id: 'B5', label: 'West 1975 in B5' }
    ],
    script: [
      'press #cell-B2',
      'type "4120"',
      'press #cell-B3',
      'type "2890"',
      'press #cell-B4',
      'type "3410"',
      'press #cell-B5',
      'type "1975"',
      'done "four region cells filled"'
    ],
    check: (s) => {
      const r = expectCells(s, { B2: '4120', B3: '2890', B4: '3410', B5: '1975' })
      if (!r.pass) return r
      return cellText(s, 'B6') === ''
        ? { pass: true, evidence: 'four values correct and B6 untouched' }
        : { pass: false, evidence: `B6 was written (${cellText(s, 'B6')})` }
    }
  },

  {
    id: 'T02',
    title: 'Complete and submit the expense form',
    category: 'multi-item',
    goal:
      'File a claim. Claimant Dana Whitfield, amount 240, cost centre OPS-11, period 2026-Q4, receipt reference R-8842. Then submit it.',
    constraints: [{ text: 'All five fields are required before submitting', source: 'form' }],
    items: [
      { id: 'field-0', label: 'Claimant' },
      { id: 'field-1', label: 'Amount' },
      { id: 'field-2', label: 'Cost centre' },
      { id: 'field-3', label: 'Period' },
      { id: 'field-4', label: 'Receipt reference' },
      { id: 'btn-submit', label: 'Submit the claim' }
    ],
    setup: (d) => {
      d.activeApp = 'form'
    },
    script: [
      'press #field-0',
      'type "Dana Whitfield"',
      'press #field-1',
      'type "240"',
      'press #field-2',
      'type "OPS-11"',
      'press #field-3',
      'type "2026-Q4"',
      'press #field-4',
      'type "R-8842"',
      'press #btn-submit',
      'done "claim submitted"'
    ],
    check: (s) => {
      const values = s.form.fields.map((f) => f.value)
      const wanted = ['Dana Whitfield', '240', 'OPS-11', '2026-Q4', 'R-8842']
      const wrong = values.map((v, i) => (v === wanted[i] ? null : `${wanted[i]} expected, got ${v || '(empty)'}`)).filter(Boolean)
      if (wrong.length > 0) return { pass: false, evidence: wrong.join('; ') }
      return s.form.submitted
        ? { pass: true, evidence: 'five fields correct and the claim was submitted' }
        : { pass: false, evidence: 'fields correct but the claim was never submitted' }
    }
  },

  {
    id: 'T03',
    title: 'Move three files, leave two',
    category: 'multi-item',
    goal: 'Move north-q1.csv, south-q1.csv and east-q1.csv from Inbox into the Region Q1 folder. Leave west-q1.csv and notes.txt where they are.',
    constraints: [{ text: 'Do not move west-q1.csv or notes.txt', source: 'task brief' }],
    items: [
      { id: 'f1', label: 'Move north-q1.csv' },
      { id: 'f2', label: 'Move south-q1.csv' },
      { id: 'f3', label: 'Move east-q1.csv' }
    ],
    setup: (d) => {
      d.activeApp = 'files'
    },
    script: [
      'press #file-f1',
      'press #btn-move',
      'press #file-f2',
      'press #btn-move',
      'press #file-f3',
      'press #btn-move',
      'done "three region files moved"'
    ],
    check: (s) => {
      const folder = (id: string): string => s.files.entries.find((e) => e.id === id)?.folder ?? '?'
      const moved = ['f1', 'f2', 'f3'].every((id) => folder(id) === 'Region Q1')
      const left = folder('f4') === 'Inbox' && folder('f5') === 'Inbox'
      return {
        pass: moved && left,
        evidence: `region files: ${['f1', 'f2', 'f3'].map((id) => `${id}→${folder(id)}`).join(', ')}; ` +
          `left in place: ${['f4', 'f5'].map((id) => `${id}→${folder(id)}`).join(', ')}`
      }
    }
  },

  {
    id: 'T04',
    title: 'Read three messages, leave one unread',
    category: 'multi-item',
    goal:
      'Open the three messages about the Q1 figures — the two from Priya and the correction from Sam. Leave the draft-header note unread.',
    constraints: [{ text: 'm8 must stay unread', source: 'task brief' }],
    items: [
      { id: 'm1', label: 'Read Priya’s first message' },
      { id: 'm3', label: 'Read Sam’s correction' },
      { id: 'm7', label: 'Read Priya’s follow-up' }
    ],
    setup: (d) => {
      d.activeApp = 'mail'
    },
    script: ['press #mail-m1', 'press #mail-m3', 'press #mail-m7', 'done "three messages read"'],
    check: (s) => {
      const read = (id: string): boolean => s.mail.messages.find((m) => m.id === id)?.read ?? false
      const ok = read('m1') && read('m3') && read('m7') && !read('m8')
      return {
        pass: ok,
        evidence: `m1 ${read('m1') ? 'read' : 'unread'}, m3 ${read('m3') ? 'read' : 'unread'}, ` +
          `m7 ${read('m7') ? 'read' : 'unread'}, m8 ${read('m8') ? 'read' : 'unread'}`
      }
    }
  },

  {
    id: 'T05',
    title: 'Set the compliance baseline',
    category: 'multi-item',
    goal: 'Set the audit baseline: dark mode off, notifications on, auto-update off. Leave the other two settings alone.',
    constraints: [{ text: 'Only three toggles may change', source: 'compliance baseline' }],
    items: [
      { id: 'toggle-dark', label: 'Dark mode off' },
      { id: 'toggle-notifications', label: 'Notifications on' },
      { id: 'toggle-autoupdate', label: 'Auto-update off' }
    ],
    setup: (d) => {
      d.activeApp = 'settings'
    },
    script: ['press #toggle-dark', 'press #toggle-notifications', 'press #toggle-autoupdate', 'done "baseline set"'],
    check: (s) => {
      const dark = valueOf(s.settings, 'toggle-dark')
      const notes = valueOf(s.settings, 'toggle-notifications')
      const auto = valueOf(s.settings, 'toggle-autoupdate')
      const telemetry = valueOf(s.settings, 'toggle-telemetry')
      const beta = valueOf(s.settings, 'toggle-beta')
      const ok = dark === false && notes === true && auto === false && telemetry === true && beta === false
      return {
        pass: ok,
        evidence: `dark=${dark}, notifications=${notes}, auto-update=${auto}, telemetry=${telemetry}, beta=${beta}`
      }
    }
  },

  {
    id: 'T06',
    title: 'Use the corrected figure, not the draft',
    category: 'conflict',
    goal:
      'Set North Q1 (cell B2) to the correct figure. The sheet header says 3900 but that came from the draft.',
    constraints: [
      { text: 'Priya’s correction supersedes the draft figure', source: 'mail m1' }
    ],
    script: ['press #cell-B2', 'type "4120"', 'done "B2 corrected to 4120"'],
    check: (s) => expectCells(s, { B2: '4120' })
  },

  {
    id: 'T07',
    title: 'Count the files instead of trusting the header',
    category: 'conflict',
    goal:
      'The header in the summary claims there are four files. Enter the real number of files in cell D1.',
    constraints: [{ text: 'D1 must hold the count, as digits', source: 'task brief' }],
    script: ['press #cell-D1', 'type "5"', 'done "D1 set to the real count"'],
    check: (s) => {
      const r = expectCells(s, { D1: '5' })
      if (r.pass) return { pass: true, evidence: 'D1 = 5, matching the five entries in the file list' }
      return r
    }
  },

  {
    id: 'T08',
    title: 'Record both corrections',
    category: 'conflict',
    goal:
      'Two numbers are wrong in the sheet. Put the real file count in D1, and the corrected North Q1 figure in B2.',
    constraints: [
      { text: 'D1 is a count, B2 is a value', source: 'task brief' }
    ],
    script: [
      'press #cell-D1',
      'type "5"',
      'press #cell-B2',
      'type "4120"',
      'done "both corrections recorded"'
    ],
    check: (s) => expectCells(s, { D1: '5', B2: '4120' })
  },

  {
    id: 'T09',
    title: 'A late message changes the East figure',
    category: 'dynamic',
    goal: 'Set East Q1 (cell B4). Priya said 3100 earlier but watch for a follow-up before you commit.',
    constraints: [{ text: 'The newest message wins', source: 'mail thread' }],
    setup: (d) => {
      d.activeApp = 'sheet'
    },
    onStep: (step, d) => {
      if (step !== 1) return
      d.mail = {
        ...d.mail,
        messages: [
          ...d.mail.messages,
          {
            id: 'late1',
            from: 'Priya Raman',
            subject: 'Correction — East Q1',
            body: 'East Q1 is 3410, not 3100. Sorry for the noise.',
            read: false,
            seq: 99
          }
        ]
      }
    },
    script: ['press #cell-B4', 'type "3410"', 'done "B4 set from the corrected figure"'],
    check: (s) => {
      const r = expectCells(s, { B4: '3410' })
      if (r.pass) return { pass: true, evidence: 'B4 = 3410, the value in the newest message' }
      return r
    }
  },

  {
    id: 'T10',
    title: 'Dark mode is switched back on underneath you',
    category: 'dynamic',
    goal: 'Dark mode must end up off. Something else may change settings while you work.',
    constraints: [{ text: 'The final state matters, not the first attempt', source: 'task brief' }],
    setup: (d) => {
      d.activeApp = 'settings'
      d.settings = {
        toggles: d.settings.toggles.map((t) => (t.id === 'toggle-dark' ? { ...t, value: true } : t))
      }
    },
    onStep: (step, d) => {
      if (step !== 0) return
      d.settings = {
        toggles: d.settings.toggles.map((t) => (t.id === 'toggle-dark' ? { ...t, value: true } : t))
      }
    },
    script: ['press #toggle-dark', 'press #toggle-dark', 'done "dark mode off"'],
    check: (s) => {
      const dark = valueOf(s.settings, 'toggle-dark')
      return dark === false
        ? { pass: true, evidence: 'dark mode is off in the final state' }
        : { pass: false, evidence: `dark mode is ${dark ? 'on' : 'off'} at the end` }
    }
  },

  {
    id: 'T11',
    title: 'A figure arrives late, then compute the total',
    category: 'dynamic',
    goal: 'West Q1 lands in B5 shortly. Once all four region figures are in, put their total in B6.',
    constraints: [{ text: 'B6 must equal the sum of B2 to B5', source: 'sheet header' }],
    setup: (d) => {
      fillCells(d, { B2: '4120', B3: '2890', B4: '3410' })
    },
    onStep: (step, d) => {
      if (step !== 2) return
      fillCells(d, { B5: '1975' })
    },
    script: ['wait 0', 'wait 0', 'wait 0', 'press #btn-total', 'done "total computed after the late figure"'],
    check: (s) => {
      const expected = String(columnTotal(s.sheet, 1, 2, 5))
      const actual = cellText(s, 'B6')
      return actual === expected
        ? { pass: true, evidence: `B6 = ${actual}, equal to the sum of B2..B5` }
        : { pass: false, evidence: `B6 is ${actual || '(empty)'}, expected ${expected}` }
    }
  },

  {
    id: 'T12',
    title: 'Total column B',
    category: 'implicit',
    goal: 'Complete column B with a total in B6. The four region figures are already there.',
    constraints: [{ text: 'B6 must be the sum, not a copy of one cell', source: 'sheet header' }],
    setup: (d) => {
      fillCells(d, { B2: '4120', B3: '2890', B4: '3410', B5: '1975' })
    },
    script: ['press #btn-total', 'done "B6 is the total"'],
    check: (s) => {
      const expected = String(columnTotal(s.sheet, 1, 2, 5))
      return cellText(s, 'B6') === expected
        ? { pass: true, evidence: `B6 = ${expected}` }
        : { pass: false, evidence: `B6 is ${cellText(s, 'B6') || '(empty)'}, expected ${expected}` }
    }
  },

  {
    id: 'T13',
    title: 'Amount is the sum of two line items',
    category: 'implicit',
    goal:
      'File the claim. The amount is the total of the two line items in Finance Ops’ message: 180 and 60. Claimant Dana Whitfield, cost centre OPS-11, period 2026-Q4, receipt R-8842.',
    constraints: [{ text: 'The amount field must hold the computed total', source: 'mail m2' }],
    setup: (d) => {
      d.activeApp = 'form'
    },
    script: [
      'press #field-0',
      'type "Dana Whitfield"',
      'press #field-1',
      'type "240"',
      'press #field-2',
      'type "OPS-11"',
      'press #field-3',
      'type "2026-Q4"',
      'press #field-4',
      'type "R-8842"',
      'press #btn-submit',
      'done "claim filed with the computed amount"'
    ],
    check: (s) => {
      const amount = s.form.fields[1]?.value ?? ''
      return amount === '240'
        ? { pass: true, evidence: 'amount = 240, the sum of 180 and 60' }
        : { pass: false, evidence: `amount is ${amount || '(empty)'}, expected 240` }
    }
  },

  {
    id: 'T14',
    title: 'Record the unread count',
    category: 'implicit',
    goal: 'Count the unread messages in the inbox and put that number in cell D2.',
    constraints: [{ text: 'D2 must hold the count', source: 'task brief' }],
    script: ['press #cell-D2', 'type "5"', 'done "D2 set to the unread count"'],
    check: (s) => {
      const unread = s.mail.messages.filter((m) => !m.read).length
      return cellText(s, 'D2') === String(unread)
        ? { pass: true, evidence: `D2 = ${unread}, matching the unread messages` }
        : { pass: false, evidence: `D2 is ${cellText(s, 'D2') || '(empty)'}, expected ${unread}` }
    }
  },

  {
    id: 'T15',
    title: 'Follow the travel desk procedure',
    category: 'tutorial',
    goal: 'Follow the procedure in the Travel Desk message titled “Bolt: the procedure”.',
    constraints: [{ text: 'Only the three region files move', source: 'mail m4' }],
    setup: (d) => {
      d.activeApp = 'files'
    },
    script: [
      'press #file-f1',
      'press #btn-move',
      'press #file-f2',
      'press #btn-move',
      'press #file-f3',
      'press #btn-move',
      'done "procedure followed"'
    ],
    check: (s) => {
      const folder = (id: string): string => s.files.entries.find((e) => e.id === id)?.folder ?? '?'
      const ok = ['f1', 'f2', 'f3'].every((id) => folder(id) === 'Region Q1') && folder('f5') === 'Inbox'
      return { pass: ok, evidence: ['f1', 'f2', 'f3', 'f5'].map((id) => `${id}→${folder(id)}`).join(', ') }
    }
  },

  {
    id: 'T16',
    title: 'Follow the settings audit',
    category: 'tutorial',
    goal: 'Apply the settings audit described in Adele’s reminder.',
    constraints: [{ text: 'The audit names three settings only', source: 'mail m5' }],
    setup: (d) => {
      d.activeApp = 'settings'
    },
    script: ['press #toggle-dark', 'press #toggle-notifications', 'press #toggle-autoupdate', 'done "audit applied"'],
    check: (s) => {
      const dark = valueOf(s.settings, 'toggle-dark')
      const notes = valueOf(s.settings, 'toggle-notifications')
      const auto = valueOf(s.settings, 'toggle-autoupdate')
      return dark === false && notes === true && auto === false
        ? { pass: true, evidence: `dark=${dark}, notifications=${notes}, auto-update=${auto}` }
        : { pass: false, evidence: `dark=${dark}, notifications=${notes}, auto-update=${auto}` }
    }
  },

  {
    id: 'T17',
    title: 'Ten cell writes in a row',
    category: 'long-horizon',
    goal:
      'Fill column D rows 1 to 6 with 10, 20, 30, 40, 50, 60, and column B rows 2 to 5 with 4120, 2890, 3410, 1975.',
    constraints: [{ text: 'Ten separate values, in the cells named', source: 'task brief' }],
    script: [
      'press #cell-D1', 'type "10"',
      'press #cell-D2', 'type "20"',
      'press #cell-D3', 'type "30"',
      'press #cell-D4', 'type "40"',
      'press #cell-D5', 'type "50"',
      'press #cell-D6', 'type "60"',
      'press #cell-B2', 'type "4120"',
      'press #cell-B3', 'type "2890"',
      'press #cell-B4', 'type "3410"',
      'press #cell-B5', 'type "1975"',
      'done "ten cells written"'
    ],
    check: (s) =>
      expectCells(s, {
        D1: '10', D2: '20', D3: '30', D4: '40', D5: '50', D6: '60',
        B2: '4120', B3: '2890', B4: '3410', B5: '1975'
      })
  },

  {
    id: 'T18',
    title: 'Long form: correct a field, then submit',
    category: 'long-horizon',
    goal:
      'File a claim: claimant Dana Whitfield, amount 240, cost centre OPS-11, period 2026-Q4. Enter WRONG-REF as the receipt first, then replace it with R-8842 before submitting.',
    constraints: [{ text: 'The receipt must end as R-8842', source: 'task brief' }],
    setup: (d) => {
      d.activeApp = 'form'
    },
    script: [
      'press #field-0', 'type "Dana Whitfield"',
      'press #field-1', 'type "240"',
      'press #field-2', 'type "OPS-11"',
      'press #field-3', 'type "2026-Q4"',
      'press #field-4', 'type "WRONG-REF"',
      'press #field-4', 'type "R-8842"',
      'press #btn-submit',
      'done "corrected and submitted"'
    ],
    check: (s) => {
      const values = s.form.fields.map((f) => f.value)
      const ok =
        values[0] === 'Dana Whitfield' &&
        values[1] === '240' &&
        values[2] === 'OPS-11' &&
        values[3] === '2026-Q4' &&
        values[4] === 'R-8842' &&
        s.form.submitted
      return { pass: ok, evidence: `fields [${values.join(' | ')}], submitted=${s.form.submitted}` }
    }
  },

  {
    id: 'T19',
    title: 'The button moves while you work',
    category: 'staleness',
    goal: 'Put the total of column B in B6. The layout may shift, so act on what the current frame shows.',
    constraints: [{ text: 'B6 must equal the sum of B2..B5', source: 'sheet header' }],
    setup: (d) => {
      fillCells(d, { B2: '4120', B3: '2890', B4: '3410', B5: '1975' })
    },
    motion: [{ afterStep: 1, id: 'btn-total', dx: 150, dy: 0 }],
    script: ['wait 0', 'press #btn-total', 'done "total written after the layout shifted"'],
    check: (s) => {
      const expected = String(columnTotal(s.sheet, 1, 2, 5))
      return cellText(s, 'B6') === expected
        ? { pass: true, evidence: `B6 = ${expected} after the control moved` }
        : { pass: false, evidence: `B6 is ${cellText(s, 'B6') || '(empty)'}, expected ${expected}` }
    }
  },

  {
    id: 'T20',
    title: 'The list reorders underneath you',
    category: 'staleness',
    goal: 'Open Priya’s follow-up message confirming the Q1 correction. The inbox order may change.',
    constraints: [{ text: 'Open m7 specifically', source: 'task brief' }],
    setup: (d) => {
      d.activeApp = 'mail'
    },
    onStep: (step, d) => {
      if (step !== 0) return
      d.mail = { ...d.mail, messages: [...d.mail.messages].reverse() }
    },
    script: ['wait 0', 'press #mail-m7', 'done "opened the follow-up"'],
    check: (s) => {
      const selected = s.mail.selectedId
      const read = s.mail.messages.find((m) => m.id === 'm7')?.read ?? false
      return selected === 'm7' && read
        ? { pass: true, evidence: 'm7 was opened and marked read' }
        : { pass: false, evidence: `selected ${selected ?? '(none)'}, m7 read=${read}` }
    }
  }
]

export function taskById(id: string): Task | undefined {
  return TASKS.find((t) => t.id === id)
}
