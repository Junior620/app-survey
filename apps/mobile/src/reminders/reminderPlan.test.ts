import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { isReminderId, planReminders, reminderKind, shouldAskPermission } from './reminderPlan';
import { fr } from '../i18n/locales/fr';
import { en } from '../i18n/locales/en';

const hours = (mine: number, others = 0) => planReminders(reminderKind(mine, others)).schedule.map((r) => r.hour);

describe('rappels de synchronisation', () => {
  it('rappelle à 19 h, 20 h et 21 h tant qu’il reste du travail à envoyer', () => {
    assert.deepEqual(hours(2), [19, 20, 21]);
    assert.deepEqual(planReminders('mine').cancel, []);
  });

  it('retire tous les rappels quand tout est envoyé', () => {
    assert.deepEqual(planReminders(reminderKind(0, 0)), {
      schedule: [],
      cancel: ['sync-reminder-19', 'sync-reminder-20', 'sync-reminder-21'],
    });
  });

  it('garde les rappels après un envoi partiel, et les remet après une nouvelle saisie', () => {
    assert.deepEqual(hours(1), [19, 20, 21]);
    assert.deepEqual(hours(0), []);
    assert.deepEqual(hours(1), [19, 20, 21]);
  });

  it('n’oublie pas le travail laissé par un autre compte, avec un seul rappel par jour', () => {
    assert.equal(reminderKind(0, 32), 'other');
    assert.deepEqual(hours(0, 32), [19]);
    assert.deepEqual(planReminders('other').cancel, ['sync-reminder-20', 'sync-reminder-21']);
    assert.equal(reminderKind(1, 32), 'mine');
  });

  it('reconnaît ses propres notifications', () => {
    assert.equal(isReminderId('sync-reminder-19'), true);
    assert.equal(isReminderId('autre'), false);
    assert.equal(isReminderId(null), false);
  });

  it('demande l’autorisation une seule fois, jamais pendant une saisie ni sans raison', () => {
    const base = { pending: 1, permission: { granted: false, canAskAgain: true }, alreadyAsked: false, busy: false };
    assert.equal(shouldAskPermission(base), true);
    assert.equal(shouldAskPermission({ ...base, pending: 0 }), false);
    assert.equal(shouldAskPermission({ ...base, alreadyAsked: true }), false);
    assert.equal(shouldAskPermission({ ...base, busy: true }), false);
    assert.equal(shouldAskPermission({ ...base, permission: { granted: true, canAskAgain: true } }), false);
    assert.equal(shouldAskPermission({ ...base, permission: { granted: false, canAskAgain: false } }), false);
  });

  it('a les mêmes textes en français et en anglais, sans nombre qui pourrait être périmé', () => {
    assert.deepEqual(Object.keys(fr.reminders).sort(), Object.keys(en.reminders).sort());
    for (const text of [...Object.values(fr.reminders), ...Object.values(en.reminders)]) {
      assert.ok(text.length > 0);
      assert.doesNotMatch(text, /\{\{/);
    }
  });
});
