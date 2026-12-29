/**
 * End-of-day reminders for work that was never sent. Pure rules, no phone API (see syncReminders.ts).
 *
 * Each reminder repeats every day at its hour until it is removed, so it goes on ringing when the
 * application stays closed for days. Android moves an hour already past to the next day: work saved
 * at 19:30 is reminded at 20:00 and 21:00, then again from 19:00 the day after.
 */
export type ReminderKind =
  /** The signed-in account still has work to send. */
  | 'mine'
  /** Only another account has: this person cannot send it, one reminder a day is enough. */
  | 'other';

const HOURS: Record<ReminderKind, readonly number[]> = { mine: [19, 20, 21], other: [19] };

const PREFIX = 'sync-reminder-';
export const reminderId = (hour: number): string => `${PREFIX}${hour}`;
export const isReminderId = (id: string | null | undefined): boolean => !!id && id.startsWith(PREFIX);

export function reminderKind(mine: number, others: number): ReminderKind | null {
  if (mine > 0) return 'mine';
  return others > 0 ? 'other' : null;
}

export type ReminderPlan = { schedule: { id: string; hour: number }[]; cancel: string[] };

export function planReminders(kind: ReminderKind | null): ReminderPlan {
  const wanted = kind ? HOURS[kind] : [];
  return {
    schedule: wanted.map((hour) => ({ id: reminderId(hour), hour })),
    cancel: HOURS.mine.filter((h) => !wanted.includes(h)).map(reminderId),
  };
}

export type PermissionView = { granted: boolean; canAskAgain: boolean };

/** Asked once, when there is something to remind and nobody is in the middle of an entry. */
export function shouldAskPermission(input: {
  pending: number;
  permission: PermissionView;
  alreadyAsked: boolean;
  busy: boolean;
}): boolean {
  const { pending, permission, alreadyAsked, busy } = input;
  return pending > 0 && !permission.granted && permission.canAskAgain && !alreadyAsked && !busy;
}
