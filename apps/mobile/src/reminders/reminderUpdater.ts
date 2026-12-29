import { planReminders, reminderKind } from './reminderPlan';

export type ReminderText = { title: string; body: string };

export type ReminderDevice = {
  isDemo: () => Promise<boolean>;
  countOthers: (accountId: string) => Promise<number>;
  text: (kind: 'mine' | 'other') => ReminderText;
  /** Sets a reminder that repeats every day; the same id replaces the previous one. */
  schedule: (id: string, hour: number, text: ReminderText) => Promise<void>;
  /** Removes the reminder, and its notification if it is still displayed. */
  remove: (id: string) => Promise<void>;
  onError: (e: unknown) => void;
};

/**
 * Sets or removes the reminders from the number shown on the Synchro badge. One change at a time, in
 * order. Never throws: a phone that refuses a reminder must not disturb an entry or a sync.
 */
export function createReminderUpdater(device: ReminderDevice): (accountId: string, pending: number) => Promise<void> {
  /** What was last set in this run. Unknown at start: a forced stop clears the alarms, so set them again. */
  let applied: string | null = null;
  let queue: Promise<void> = Promise.resolve();

  const apply = async (accountId: string, pending: number): Promise<void> => {
    if (await device.isDemo()) return;
    const kind = reminderKind(pending, pending > 0 ? 0 : await device.countOthers(accountId));
    const text = kind ? device.text(kind) : null;
    const wanted = JSON.stringify([kind, text]);
    if (wanted === applied) return;
    const { schedule, cancel } = planReminders(kind);
    for (const id of cancel) await device.remove(id);
    if (text) for (const { id, hour } of schedule) await device.schedule(id, hour, text);
    applied = wanted;
  };

  return (accountId, pending) => {
    if (!accountId || accountId === 'local-account') return Promise.resolve();
    queue = queue
      .then(() => apply(accountId, pending))
      .catch((e: unknown) => {
        applied = null;
        device.onError(e);
      });
    return queue;
  };
}
