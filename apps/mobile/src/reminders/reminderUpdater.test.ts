import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { createReminderUpdater } from './reminderUpdater';

function phone() {
  const alarms = new Map<string, { hour: number; body: string }>();
  const state = { demo: false, others: 0, refuse: false, lang: 'fr', calls: 0, errors: 0 };
  const start = () =>
    createReminderUpdater({
      isDemo: async () => state.demo,
      countOthers: async () => state.others,
      text: (kind) => ({ title: 'T', body: `${kind}-${state.lang}` }),
      schedule: async (id, hour, text) => {
        state.calls += 1;
        if (state.refuse) throw new Error('refused');
        alarms.set(id, { hour, body: text.body });
      },
      remove: async (id) => {
        alarms.delete(id);
      },
      onError: () => {
        state.errors += 1;
      },
    });
  const hours = () => [...alarms.values()].map((a) => a.hour).sort();
  return { alarms, state, start, hours };
}

describe('rappels posés sur le téléphone', () => {
  it('saisie, envoi partiel, envoi complet, nouvelle saisie', async () => {
    const p = phone();
    const update = p.start();
    await update('A', 0);
    assert.deepEqual(p.hours(), []);
    await update('A', 2);
    assert.deepEqual(p.hours(), [19, 20, 21]);
    await update('A', 1);
    assert.deepEqual(p.hours(), [19, 20, 21]);
    await update('A', 0);
    assert.deepEqual(p.hours(), []);
    await update('A', 1);
    assert.deepEqual(p.hours(), [19, 20, 21]);
  });

  it('ne repose pas les rappels à chaque contrôle, mais une fois à chaque démarrage', async () => {
    const p = phone();
    const update = p.start();
    await update('A', 2);
    await update('A', 3);
    assert.equal(p.state.calls, 3);
    p.alarms.clear(); // forced stop
    await p.start()('A', 3);
    assert.deepEqual(p.hours(), [19, 20, 21]);
  });

  it('garde l’ordre quand les demandes se suivent sans attendre', async () => {
    const p = phone();
    const update = p.start();
    void update('A', 2);
    await update('A', 0);
    assert.deepEqual(p.hours(), []);
  });

  it('changement de compte : le travail laissé par l’autre est rappelé une fois par jour', async () => {
    const p = phone();
    const update = p.start();
    await update('A', 2);
    p.state.others = 2;
    await update('B', 0);
    assert.deepEqual([...p.alarms.values()], [{ hour: 19, body: 'other-fr' }]);
  });

  it('suit la langue de l’application', async () => {
    const p = phone();
    const update = p.start();
    await update('A', 1);
    p.state.lang = 'en';
    await update('A', 1);
    assert.equal(p.alarms.get('sync-reminder-19')?.body, 'mine-en');
  });

  it('la démonstration ne touche pas aux vrais rappels', async () => {
    const p = phone();
    const update = p.start();
    await update('A', 1);
    p.state.demo = true;
    await update('A', 0);
    assert.deepEqual(p.hours(), [19, 20, 21]);
    await update('local-account', 0);
    assert.deepEqual(p.hours(), [19, 20, 21]);
  });

  it('un refus du téléphone ne bloque rien et sera réessayé', async () => {
    const p = phone();
    const update = p.start();
    p.state.refuse = true;
    await update('A', 1);
    assert.equal(p.state.errors, 1);
    p.state.refuse = false;
    await update('A', 1);
    assert.deepEqual(p.hours(), [19, 20, 21]);
  });
});
