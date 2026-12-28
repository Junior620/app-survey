import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { createDemoSource } from '../demo/demoSource';
import { protectionShareCsv } from '../lib/csv';
import {
  ageRangeLabel,
  boardSearch,
  caseDeadlines,
  isSpecialised,
  NEXT_STATUS,
  openQuestions,
  proposalsFor,
  readBoardQuery,
  reasonError,
  share,
  unresolvedLabel,
  viewCount,
  VIEWS,
  zoneText,
  type BoardView,
  type CaseAction,
  type ProtectionCaseDetail,
} from './protection';

const board = (search = '') => readBoardQuery(new URLSearchParams(search));

describe('protection : règles d’affichage', () => {
  it('le tableau tient dans l’adresse : relire donne les mêmes filtres', () => {
    const q = board('vue=RESOLUS&zone=village:1&retard=1&ref=E-1&page=3&date=2026-12-31');
    assert.deepEqual([q.view, q.filters.zone, q.filters.late, q.filters.q, q.page, q.ref], ['RESOLUS', 'village:1', true, 'E-1', 3, '2026-12-31']);
    assert.deepEqual([board('vue=AUTRE&page=-2&date=hier').view, board('page=-2').page, board('date=hier').ref], ['OUVERTS', 1, null]);
    assert.equal(boardSearch(new URLSearchParams('zone=a&page=3'), { statut: 'CONFIRME' }), 'zone=a&statut=CONFIRME', 'un filtre changé revient à la page 1');
    assert.equal(boardSearch(new URLSearchParams('zone=a&page=3'), { zone: null }), '');
    assert.deepEqual([board('campagne=c1&site=s1').filters.campaignId, board('campagne=c1&site=s1').filters.siteId], [null, null], 'la campagne en cours ne cache jamais un ancien cas');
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
    assert.equal(zoneText({ name: null }), 'Zone à préciser');
    assert.equal(zoneText({ name: 'Village 1', siteName: 'Site A' }), 'Village 1, Site A');
    assert.deepEqual([share(1, 4), share(0, 4), share(0, 0)], [0.25, 0, null], 'sans enfant évalué, pas de 0 %');
  });

  it('export partagé : ce que le serveur masque reste masqué, sans dossier ni nom', () => {
    const csv = protectionShareCsv({ referenceDate: '2026-12-31', threshold: 5, zones: [{ name: 'Zone A', toConfirm: null, open: 8, resolved: 0 }], total: { toConfirm: null, open: 8, resolved: 0 } });
    assert.match(csv, /Zone A;masqué;8;0/);
    assert.ok(!/E-|dossier/.test(csv));
  });
});

describe('protection : parcours sur la source de démonstration', () => {
  const open = async () => {
    const source = createDemoSource();
    await source.signIn('admin@demo.test', '');
    const save = async (c: ProtectionCaseDetail, a: CaseAction) => (await source.protectionSave(c.id, c.version, a))!;
    return { source, save };
  };

  it('chaque compteur est le total de sa liste', async () => {
    const { source } = await open();
    for (const view of Object.keys(VIEWS) as BoardView[]) {
      const b = await source.protectionBoard({ ...board(), view });
      assert.equal(b.total, viewCount(b.stock, view), view);
    }
  });

  it('confirmer : décision écrite, tracée, puis des mesures expliquées et jamais ajoutées toutes seules', async () => {
    const { source, save } = await open();
    const before = (await source.protectionBoard(board('vue=A_CONFIRMER'))).stock;
    const { items } = await source.protectionBoard(board('vue=A_CONFIRMER'));
    let c = await source.protectionCase(items[0]!.id);
    await assert.rejects(save(c, { type: 'decide', status: 'CONFIRME', reason: 'ok' }), /au moins 10/);
    c = await save(c, { type: 'decide', status: 'CONFIRME', reason: 'Constat confirmé lors de la visite.' });
    assert.equal(c.events[0]!.kind, 'qualification');
    assert.equal(c.measures.length, 0);
    const after = (await source.protectionBoard(board())).stock;
    assert.deepEqual([after.toConfirm, after.open, after.resolved], [before.toConfirm - 1, before.open + 1, before.resolved]);

    const proposals = proposalsFor(c, []);
    assert.ok(proposals.length > 0);
    for (const p of proposals) assert.ok(p.reasons.length > 0 && p.expectedOutcome, `${p.code} dit pourquoi et comment contrôler`);
    assert.ok(proposals.filter((p) => p.measure.service).every((p) => p.serviceAvailable === false), 'annuaire vide : partenaire à rechercher');
    const p = proposals.find((x) => !x.suspended)!;
    c = await save(c, { type: 'measure', id: null, data: { code: p.code, title: p.measure.action, policyVersion: p.policyVersion, status: 'PLANIFIEE', ownerId: '', dueOn: '' } });
    assert.ok(!proposalsFor(c, []).some((x) => x.code === p.code), 'déjà au plan : plus proposée');
    await assert.rejects(save(c, { type: 'decide', status: 'EN_REMEDIATION', reason: 'Plan prêt à démarrer.' }), /responsable et une échéance/);
    assert.ok(openQuestions(c).length > 0, 'ce qu’on ne sait pas devient une question');
    assert.ok(caseDeadlines(c).every((d) => d.source));
  });

  it('contrainte signalée : circuit spécialisé, pas de contact automatique avec la famille', async () => {
    const { source, save } = await open();
    const { items } = await source.protectionBoard(board('vue=A_CONFIRMER'));
    let c = await source.protectionCase(items[0]!.id);
    c = await save(c, { type: 'fact', data: { key: 'contrainte', value: 'OUI', factOn: c.today, origin: 'ADULTE', note: '' } });
    assert.equal(isSpecialised(c), true);
    const proposals = proposalsFor(c, []);
    assert.equal(proposals[0]!.measure.niveau, 'SECURITE');
    const family = proposals.find((p) => p.code === 'P02');
    assert.ok(!family || family.suspended, 'le contact avec la famille attend une évaluation de sécurité');
  });

  it('aucun raccourci vers « résolu »', () => {
    for (const [from, to] of Object.entries(NEXT_STATUS)) assert.equal(to.includes('RESOLU'), from === 'EN_SUIVI', from);
  });
});
