import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { ageRangeLabel, filterCases, reasonError, unresolvedLabel, type ProtectionCaseRow } from './protection';
import { createDemoSource } from '../demo/demoSource';

const base: ProtectionCaseRow = {
  id: 'x', childRef: 'E-000000', siteId: 's1', siteName: 'S1', status: 'A_QUALIFIER', priority: 'AUCUNE', resultat: null, completude: null,
  divergence: null, ageAtVisit: null, evaluations: 1, assigneeId: null, assigneeName: null, dueOn: null, createdAt: '2026-01-01', updatedAt: '2026-01-01', lastEvaluatedAt: null,
};

describe('protection : règles d’affichage', () => {
  it('tri : urgence, puis à qualifier, puis échéance', () => {
    const rows: ProtectionCaseRow[] = [
      { ...base, id: 'a', priority: 'SOUTIEN_SCOLAIRE' },
      { ...base, id: 'b', priority: 'ELEVEE', status: 'EN_VERIFICATION', dueOn: '2026-02-01' },
      { ...base, id: 'c', priority: 'ELEVEE' },
      { ...base, id: 'd', priority: 'IMMEDIATE', status: 'CLOS' },
    ];
    assert.deepEqual(filterCases(rows, { siteId: null, priority: null, status: null, completude: null }).map((r) => r.id), ['d', 'c', 'b', 'a']);
    assert.deepEqual(filterCases(rows, { siteId: null, priority: 'ELEVEE', status: null, completude: null }).map((r) => r.id), ['c', 'b']);
  });

  it('libellés', () => {
    assert.equal(ageRangeLabel({ min: 12, max: 13 }), '12 à 13 ans');
    assert.equal(ageRangeLabel({ min: 16, max: 16 }), '16 ans');
    assert.equal(ageRangeLabel(null), 'âge inconnu');
    assert.match(unresolvedLabel('PE06.parametre.limites.heuresSemaineParAge'), /heures de travail par âge pas encore validée/);
    assert.match(unresolvedLabel('PE06.parametre.limites.chargeKgParAgeEtSexe'), /charges par âge et sexe/);
    assert.match(unresolvedLabel('non_collecte.observation_agent'), /observation agent/);
    assert.equal(reasonError('court'), 'Expliquez la décision (au moins 10 caractères).');
    assert.equal(reasonError('Visite faite, rien constaté.'), null);
  });

  it('démo : décision motivée obligatoire, tracée, jamais de clôture automatique', async () => {
    const source = createDemoSource();
    await source.signIn('admin@demo.test', '');
    assert.equal((await source.protectionCounters(null)).confirmedByPerson, 0, 'rien n’est confirmé sans décision humaine');
    const [first] = await source.protectionQueue({ siteId: null, priority: null, status: 'A_QUALIFIER', completude: null });
    await assert.rejects(() => source.protectionQualify(first!.id, 'CONFIRME', 'ok'), /au moins 10/);
    const d = await source.protectionQualify(first!.id, 'CONFIRME', 'Constat confirmé lors de la visite.');
    assert.equal(d.status, 'CONFIRME');
    assert.equal(d.events[0]!.kind, 'qualification');
    assert.equal((await source.protectionCounters(null)).confirmedByPerson, 1);
  });
});
