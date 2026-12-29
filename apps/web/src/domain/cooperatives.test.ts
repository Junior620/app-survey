import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { loadCooperatives } from '../data/cooperativeRows';
import { createDemoSource } from '../demo/demoSource';
import { cooperativeOverview, listCooperatives, type CooperativeRow } from './cooperatives';
import type { AdminSite, Training } from './field';

const site = (id: string, status = 'active'): AdminSite => ({ id, code: id, name: `Site ${id}`, locality: ` Ville ${id} `, status, planters: 0, agents: 0, sectors: 0, cooperatives: 0, trainings: 0 });
const training = (siteCooperativeId: string | null, status = 'submitted') => ({ siteCooperativeId, status }) as Training;
const agent = (id: string) => ({ id, fullName: id, isChef: false });

describe('Tableau des coopératives', () => {
  it('compte planteurs, agents et formations de chaque coopérative', () => {
    const r = cooperativeOverview([
      {
        site: site('A'),
        detail: {
          cooperatives: [
            { id: 'c1', code: 'C1', name: 'Un', status: 'active', planters: 12, agents: [agent('x'), agent('y')] },
            { id: 'c2', code: 'C2', name: 'Deux', status: 'active', planters: 3 },
            { id: 'c3', code: 'C3', name: 'Archivée', status: 'archived', planters: 0 },
          ],
          sectors: [],
          plantersWithoutCooperative: 4,
        },
        formations: [training('c1'), training('c1', 'planned'), training('c1', 'cancelled'), training(null), training(null, 'cancelled')],
      },
      { site: site('B', 'archived'), detail: { cooperatives: [{ id: 'z', code: 'Z', name: 'Z', status: 'active', planters: 9 }], sectors: [], plantersWithoutCooperative: 9 }, formations: [training(null)] },
    ]);
    assert.deepEqual(r.rows.map((x) => [x.name, x.locality, x.siteName, x.planters, x.agents, x.trainings]), [
      ['Un', 'Ville A', 'Site A', 12, 2, 2],
      ['Deux', 'Ville A', 'Site A', 3, 0, 0],
    ]);
    assert.equal(r.plantersWithout, 4);
    assert.equal(r.siteWideTrainings, 1);
  });

  it('cherche sans accents et trie les nombres comme des nombres', () => {
    const row = (name: string, planters: number, locality = 'Mbanga') => ({ id: name, name, code: '', siteId: 's', siteName: 'S', locality, planters, agents: 0, trainings: 0 }) as CooperativeRow;
    const rows = [row('Élan', 9), row('Avenir', 100), row('Bon', 20, 'Édéa')];
    const names = (search: string, key: 'name' | 'planters', asc: boolean) => listCooperatives(rows, search, { key, asc }).map((r) => r.name);
    assert.deepEqual(names('', 'name', true), ['Avenir', 'Bon', 'Élan']);
    assert.deepEqual(names('', 'planters', false), ['Avenir', 'Bon', 'Élan']);
    assert.deepEqual(names('edea', 'name', true), ['Bon']);
    assert.deepEqual(names('elan', 'name', true), ['Élan']);
    assert.equal(rows[0]!.name, 'Élan');
  });

  it('se limite au site choisi, et reste réservé à l’administrateur', async () => {
    const demo = createDemoSource();
    await demo.signIn('admin@demo.test', 'x');
    const all = await loadCooperatives(demo, null);
    const nord = await loadCooperatives(demo, 'site-nord');
    assert.ok(all.rows.length > nord.rows.length && nord.rows.length > 0);
    assert.ok(nord.rows.every((r) => r.siteId === 'site-nord'));
    const reader = createDemoSource();
    await assert.rejects(() => loadCooperatives(reader, null));
  });
});
