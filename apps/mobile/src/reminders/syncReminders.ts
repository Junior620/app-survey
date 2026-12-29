import { Platform } from 'react-native';
import * as Notifications from 'expo-notifications';
import { isDemoModeEnabled } from '../data/demoMode';
import { countOthersPendingOutbox } from '../data/repositories/outboxRepository';
import { i18n } from '../i18n';
import { colors } from '../theme';
import type { PermissionView } from './reminderPlan';
import { createReminderUpdater } from './reminderUpdater';

/**
 * Reminders set on the phone itself: no server, no Firebase, no network. Android keeps them after a
 * restart. They only remind: nothing is ever sent from here.
 */
const CHANNEL = 'sync-reminders';
const supported = Platform.OS === 'android';

if (supported) {
  Notifications.setNotificationHandler({
    handleNotification: async () => ({
      shouldShowBanner: true,
      shouldShowList: true,
      shouldPlaySound: true,
      shouldSetBadge: false,
    }),
  });
}

async function ensureChannel(): Promise<void> {
  await Notifications.setNotificationChannelAsync(CHANNEL, {
    name: i18n.t('reminders.channel'),
    importance: Notifications.AndroidImportance.DEFAULT,
  });
}

const update = createReminderUpdater({
  isDemo: isDemoModeEnabled,
  countOthers: countOthersPendingOutbox,
  text: (kind) => ({
    title: i18n.t('reminders.title'),
    body: i18n.t(kind === 'mine' ? 'reminders.mine' : 'reminders.other'),
  }),
  schedule: async (id, hour, text) => {
    await ensureChannel();
    await Notifications.scheduleNotificationAsync({
      identifier: id,
      content: { ...text, color: colors.vert },
      trigger: { type: Notifications.SchedulableTriggerInputTypes.DAILY, hour, minute: 0, channelId: CHANNEL },
    });
  },
  remove: async (id) => {
    await Notifications.cancelScheduledNotificationAsync(id);
    await Notifications.dismissNotificationAsync(id);
  },
  onError: (e) => console.warn('[reminders] Not updated:', e instanceof Error ? e.message : e),
});

/** `pending` is the number shown on the Synchro badge. */
export function refreshSyncReminders(accountId: string, pending: number): Promise<void> {
  return supported ? update(accountId, pending) : Promise.resolve();
}

export async function readReminderPermission(): Promise<PermissionView> {
  if (!supported) return { granted: true, canAskAgain: false };
  const p = await Notifications.getPermissionsAsync();
  return { granted: p.granted, canAskAgain: p.canAskAgain };
}

/** Android 13 shows its question only once a channel exists. */
export async function askReminderPermission(): Promise<PermissionView> {
  if (!supported) return { granted: true, canAskAgain: false };
  await ensureChannel();
  const p = await Notifications.requestPermissionsAsync();
  return { granted: p.granted, canAskAgain: p.canAskAgain };
}
