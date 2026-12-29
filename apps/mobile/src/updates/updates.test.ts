import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describe, it } from 'node:test';
import { CHECK_INTERVAL_MS, createUpdateDownloader } from './updatePolicy';

const file = (path: string) => readFileSync(new URL(path, import.meta.url), 'utf8');

function setup(answer: () => Promise<{ isAvailable: boolean; isRollBackToEmbedded?: boolean }>) {
  const calls = { check: 0, download: 0 };
  let time = 1_000_000;
  const run = createUpdateDownloader(
    { check: async () => { calls.check += 1; return answer(); }, download: async () => { calls.download += 1; } },
    () => time
  );
  return { calls, run, wait: (ms: number) => { time += ms; } };
}

describe('Mises à jour en arrière-plan', () => {
  it('ne redemande pas juste après le lancement, puis télécharge une seule fois', async () => {
    const s = setup(async () => ({ isAvailable: true }));
    assert.equal(await s.run(), false);
    assert.equal(s.calls.check, 0);
    s.wait(CHECK_INTERVAL_MS);
    assert.deepEqual(await Promise.all([s.run(), s.run()]), [true, false]);
    assert.deepEqual(s.calls, { check: 1, download: 1 });
  });

  it('ne télécharge rien quand il n’y a rien de nouveau ; suit un retour arrière', async () => {
    const none = setup(async () => ({ isAvailable: false }));
    none.wait(CHECK_INTERVAL_MS);
    assert.equal(await none.run(), false);
    assert.equal(none.calls.download, 0);
    const back = setup(async () => ({ isAvailable: false, isRollBackToEmbedded: true }));
    back.wait(CHECK_INTERVAL_MS);
    assert.equal(await back.run(), true);
  });

  it('sans réseau : aucun message d’erreur, nouvel essai plus tard', async () => {
    let online = false;
    const s = setup(async () => { if (!online) throw new Error('offline'); return { isAvailable: true }; });
    s.wait(CHECK_INTERVAL_MS);
    assert.equal(await s.run(), false);
    online = true;
    s.wait(CHECK_INTERVAL_MS);
    assert.equal(await s.run(), true);
  });

  it('l’application ne se redémarre jamais toute seule', () => {
    for (const path of ['./appUpdates.ts', './updatePolicy.ts', '../../app/_layout.tsx']) {
      assert.doesNotMatch(file(path), /reloadAsync/);
    }
  });

  it('chaque APK a sa propre ligne de mises à jour : un module Android absent ne peut pas arriver sur un ancien APK', () => {
    const { expo } = JSON.parse(file('../../app.json'));
    assert.equal(expo.runtimeVersion, String(expo.android.versionCode));
    assert.equal(expo.updates.url, `https://u.expo.dev/${expo.extra.eas.projectId}`);
    assert.equal(expo.updates.requestHeaders['expo-channel-name'], 'production');
    // The app opens at once, even without network.
    assert.equal(expo.updates.fallbackToCacheTimeout, 0);
  });
});
