import { Alert } from 'react-native';
import i18n from '../i18n';
import { countPendingOutbox } from '../data/repositories/outboxRepository';
import { unsentFieldEntries } from '../protectionCases/service';
import { useAuthStore } from '../stores/useAuthStore';

/**
 * Asks before signing out, and warns when entries are still waiting to be sent:
 * an agent who signs out offline may not be able to sign back in until they have network.
 * What was written on a child-protection case does not stay on the phone after signing out: said first.
 */
export async function confirmLogout(): Promise<boolean> {
  const accountId = useAuthStore.getState().user?.id;
  let pending = 0;
  if (accountId) {
    try {
      pending = await countPendingOutbox(accountId);
    } catch {
      pending = 0;
    }
  }
  const protection = await unsentFieldEntries();
  const message = [
    ...(protection > 0 ? [i18n.t('common.logoutProtectionBody', { count: protection })] : []),
    pending > 0 ? i18n.t('common.logoutPendingBody', { count: pending }) : i18n.t('common.logoutBody'),
  ].join('\n\n');
  return ask(message);
}

/** For the screens that sign out without a question: asks only when something would be erased. */
export async function confirmProtectionLoss(): Promise<boolean> {
  const count = await unsentFieldEntries();
  return count === 0 || ask(i18n.t('common.logoutProtectionBody', { count }));
}

function ask(message: string): Promise<boolean> {
  return new Promise((resolve) => {
    Alert.alert(
      i18n.t('common.logoutTitle'),
      message,
      [
        { text: i18n.t('common.cancel'), style: 'cancel', onPress: () => resolve(false) },
        {
          text: i18n.t('common.logout'),
          style: 'destructive',
          onPress: () => resolve(true),
        },
      ],
      { cancelable: true, onDismiss: () => resolve(false) }
    );
  });
}
