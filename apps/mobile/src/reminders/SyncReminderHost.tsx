import { useEffect, useRef } from 'react';
import { Alert } from 'react-native';
import { usePathname, useRouter } from 'expo-router';
import { useTranslation } from 'react-i18next';
import * as Notifications from 'expo-notifications';
import type { UserRole } from '@appsurvey/shared';
import { isImmersivePath, ROLE_AREAS, Routes } from '../navigation';
import { getSecureItem, setSecureItem } from '../services/secureStore';
import { useAuthStore } from '../stores/useAuthStore';
import { useSyncStatusStore } from '../stores/useSyncStatusStore';
import { isReminderId, shouldAskPermission } from './reminderPlan';
import { askReminderPermission, readReminderPermission } from './syncReminders';

const ASKED_KEY = 'scpb_sync_reminder_asked_v1';

/** The page where this role sends its work. */
function sendPage(role: UserRole): string {
  return (ROLE_AREAS.agent as readonly UserRole[]).includes(role) ? Routes.agentSync : Routes.fileSync;
}

/** Signed-in area only: opens the Synchro page from a reminder, and asks once to allow reminders. */
export function SyncReminderHost(): null {
  const { t } = useTranslation();
  const router = useRouter();
  const pathname = usePathname();
  const role = useAuthStore((s) => s.userRole);
  const signedIn = useAuthStore((s) => !!s.user);
  const pending = useSyncStatusStore((s) => s.pendingCount);
  const response = Notifications.useLastNotificationResponse();
  const handled = useRef<unknown>(null);
  const asking = useRef(false);

  // The session check replaces itself with the home page: acting before that would be undone.
  const settled = signedIn && !!role && !pathname.includes('s05-session-check');
  // Never leave a survey, a form or a plot walk in progress because of a reminder.
  const busy = isImmersivePath(pathname);

  useEffect(() => {
    if (!settled || !role || !response || handled.current === response) return;
    if (!isReminderId(response.notification.request.identifier)) return;
    handled.current = response;
    Notifications.clearLastNotificationResponse();
    const page = sendPage(role);
    if (!busy && !page.endsWith(pathname)) router.push(page as never);
  }, [settled, role, response, busy, pathname, router]);

  useEffect(() => {
    if (!settled || busy || pending === 0 || asking.current) return;
    asking.current = true;
    void (async () => {
      const alreadyAsked = (await getSecureItem(ASKED_KEY)) === '1';
      const permission = await readReminderPermission();
      if (!shouldAskPermission({ pending, permission, alreadyAsked, busy })) return;
      await setSecureItem(ASKED_KEY, '1');
      Alert.alert(t('reminders.askTitle'), t('reminders.askBody'), [
        { text: t('reminders.later'), style: 'cancel' },
        { text: t('reminders.allow'), onPress: () => void askReminderPermission().catch(() => undefined) },
      ]);
    })().catch(() => undefined);
  }, [settled, busy, pending, t]);

  return null;
}
