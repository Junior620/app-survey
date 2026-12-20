import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  activeCampaign,
  activityAction,
  activityByDay,
  assignmentInputError,
  assignmentLabel,
  campaignInputError,
  displayLogin,
  matchesUser,
  newUserInputError,
  overlappingCampaigns,
  reportLines,
  resolveLoginEmail,
  userInputError,
  type ActivityLine,
} from './admin';
import { reportCsv } from '../lib/csv';
import { createDemoSource } from '../demo/demoSource';

describe('Identifiant de connexion (comme sur le téléphone)', () => {
  it('numéro de téléphone, nom court, e-mail', () => {
    assert.deepEqual(resolveLoginEmail('+225 07 01 02 03 04'), { ok: true, email: '0701020304@agent.scpb.invalid' });
    assert.deepEqual(resolveLoginEmail('Kouassi.T'), { ok: true, email: 'kouassi.t@agent.scpb.invalid' });
    assert.deepEqual(resolveLoginEmail('Chef@Coop.ci'), { ok: true, email: 'chef@coop.ci' });
  });
  it('refus lisibles', () => {
    assert.equal(resolveLoginEmail('').ok, false);
    assert.deepEqual(resolveLoginEmail('07 01'), { ok: false, message: 'Numéro de téléphone incomplet.' });
    assert.equal(resolveLoginEmail('a b').ok, false);
  });
  it("l'identifiant s'affiche sans le domaine réservé", () => {
    assert.equal(displayLogin('0701020304@agent.scpb.invalid'), '0701020304');
    assert.equal(displayLogin('chef@coop.ci'), 'chef@coop.ci');
  });
});

describe('Formulaire de compte', () => {
  const base = { fullName: 'Awa K.', role: 'AGENT_TERRAIN', region: '', siteIds: [] };
  it('nom, rôle, mot de passe', () => {
    assert.equal(userInputError(base), null);
    assert.equal(userInputError({ ...base, fullName: ' ' }), 'Indiquez un nom.');
    assert.equal(userInputError({ ...base, role: 'SUPER' }), 'Rôle non autorisé.');
    assert.equal(newUserInputError({ ...base, login: 'awa.k', password: 'court' }), 'Mot de passe : 8 caractères minimum.');
    assert.equal(newUserInputError({ ...base, login: 'awa.k', password: 'assez-long' }), null);
  });
  it('recherche sans accents sur nom, identifiant et région', () => {
    const user = { id: '1', email: '0701020304@agent.scpb.invalid', fullName: 'Agent Nord Démo', role: 'AGENT_TERRAIN', region: 'Nord', siteIds: [], createdAt: '' };
    assert.ok(matchesUser(user, 'demo'));
    assert.ok(matchesUser(user, '070102'));
    assert.ok(!matchesUser(user, 'sud'));
  });
});

describe('Campagnes', () => {
  const campaigns = [
    { id: 'a', name: '2025-2026', startsOn: '2025-10-01', endsOn: '2026-09-30', status: 'closed' as const },
    { id: 'b', name: '2026-2027', startsOn: '2026-10-01', endsOn: '2027-09-30', status: 'active' as const },
  ];
  it('dates et nom contrôlés', () => {
    assert.equal(campaignInputError({ name: 'X', startsOn: '2027-01-01', endsOn: '2026-01-01' }), 'La date de fin doit suivre la date de début.');
    assert.equal(campaignInputError({ name: '', startsOn: '2027-01-01', endsOn: '2028-01-01' }), 'Indiquez le nom de la campagne.');
    assert.equal(campaignInputError({ name: 'X', startsOn: '01/01/2027', endsOn: '2028-01-01' }), 'Dates au format AAAA-MM-JJ.');
  });
  it('la campagne du jour est ouverte et couvre la date ; une clôturée ne compte pas', () => {
    assert.equal(activeCampaign(campaigns, '2026-12-18')?.id, 'b');
    assert.equal(activeCampaign(campaigns, '2026-05-01'), null);
  });
  it('chevauchement signalé avec les campagnes ouvertes seulement', () => {
    assert.deepEqual(overlappingCampaigns(campaigns, '2027-06-01', '2028-05-31').map((c) => c.id), ['b']);
    assert.deepEqual(overlappingCampaigns(campaigns, '2026-01-01', '2026-03-01'), []);
  });
});

describe('Journal', () => {
  it('libellés comme sur le téléphone', () => {
    assert.equal(activityAction('planteur', 'create'), 'Planteur créé');
    assert.equal(activityAction('parcelle', 'update'), 'Parcelle modifiée');
    assert.equal(activityAction('survey_response', 'create'), 'Enquête commencée');
    assert.equal(activityAction('inconnu', 'create'), 'inconnu — créé');
  });
  it('regroupé par jour de Douala : 23:30 UTC le 15 compte pour le 16', () => {
    const line = (id: string, at: string): ActivityLine => ({ id, accountId: 'a', agentName: 'A', entityType: 'planteur', entityId: 'p', operation: 'create', summary: '', occurredAt: at });
    const days = activityByDay([line('1', '2026-12-15T10:00:00Z'), line('2', '2026-12-15T23:30:00Z')]);
    assert.deepEqual(days.map((d) => [d.day, d.lines.map((l) => l.id)]), [['2026-12-16', ['2']], ['2026-12-15', ['1']]]);
  });
});

describe('Rapports', () => {
  it('comptes par site et questionnaire ; CSV avec BOM et point-virgule', () => {
    const lines = reportLines([
      { siteName: 'Nord', templateKey: 'q', status: 'submitted' },
      { siteName: 'Nord', templateKey: 'q', status: 'in_progress' },
      { siteName: 'Sud', templateKey: 'q', status: 'submitted' },
    ]);
    assert.deepEqual(lines, [
      { siteName: 'Nord', templateKey: 'q', finalized: 1, inProgress: 1, total: 2 },
      { siteName: 'Sud', templateKey: 'q', finalized: 1, inProgress: 0, total: 1 },
    ]);
    const csv = reportCsv({ sitesActive: 2, agents: 2, responses: 14, questionnairesPublished: 3 }, lines, () => 'Enquête', 'Tous les sites, 2026');
    assert.ok(csv.startsWith('﻿Coopérative;Valeur'));
    assert.ok(csv.includes('Nord;Enquête;1;1;2'));
  });
});

describe('Source de démonstration : administration', () => {
  it('réservée à l’administrateur', async () => {
    const demo = createDemoSource();
    // Durabilité opens the child-protection area only (024): administration stays refused.
    const dura = await demo.signIn('durabilite@demo.test', '');
    assert.equal(dura.profile, 'durabilite');
    await assert.rejects(() => demo.listUsers());
    await assert.rejects(() => demo.createCampaign({ name: 'X', startsOn: '2027-01-01', endsOn: '2028-01-01' }));
  });
  it('créer un compte, modifier ses sites, refuser son propre rôle', async () => {
    const demo = createDemoSource();
    const me = await demo.signIn('admin@demo.test', '');
    const before = (await demo.listUsers()).length;
    const created = await demo.createUser({ login: '07 11 22 33 44', password: 'assez-long', fullName: 'Nouvel Agent', role: 'AGENT_TERRAIN', region: '', siteIds: ['site-nord'] });
    assert.equal(displayLogin(created.email), '0711223344');
    assert.equal((await demo.listUsers()).length, before + 1);
    await assert.rejects(() => demo.createUser({ login: '0711223344', password: 'assez-long', fullName: 'Doublon', role: 'AGENT_TERRAIN', region: '', siteIds: [] }), /déjà utilisé/);
    const saved = await demo.saveUser(created.id, { fullName: 'Nouvel Agent', role: 'AGENT_TERRAIN', region: 'Nord', siteIds: ['site-nord', 'site-sud'] });
    assert.deepEqual(saved.siteIds, ['site-nord', 'site-sud']);
    await assert.rejects(() => demo.saveUser(created.id, { fullName: 'X', role: 'AGENT_TERRAIN', region: '', siteIds: ['site-autre'] }), /Site inconnu/);
    await assert.rejects(() => demo.saveUser(me.userId, { fullName: 'Admin', role: 'AUDITEUR', region: '', siteIds: [] }), /propre rôle/);
  });
  it('créer puis clôturer une campagne ; journal de la seule coopérative', async () => {
    const demo = createDemoSource();
    await demo.signIn('admin@demo.test', '');
    const c = await demo.createCampaign({ name: 'Campagne 2027-2028', startsOn: '2027-10-01', endsOn: '2028-09-30' });
    assert.equal((await demo.closeCampaign(c.id)).status, 'closed');
    assert.equal((await demo.listCampaigns()).find((x) => x.id === c.id)?.status, 'closed');
    const lines = await demo.activity(null, 300);
    assert.ok(lines.length > 0 && lines.every((l) => l.agentName !== 'Admin Autre Coop'));
    assert.ok(lines[0].occurredAt >= lines[lines.length - 1].occurredAt);
    const report = await demo.report();
    assert.equal(report.sitesActive, 2);
    assert.equal(report.agents, 2);
  });
});

describe('affectation des agents de terrain (secteur et coopératives)', () => {
  const base = { siteId: 'site-nord', secteurId: 'sec-n-1', isChef: false, siteCooperativeIds: ['sc-nord-a'] };
  it('demande le site, le secteur, puis une coopérative sauf pour un chef', () => {
    assert.equal(assignmentInputError({ ...base, siteId: '' }), 'Choisissez le site de l’agent.');
    assert.equal(assignmentInputError({ ...base, secteurId: '' }), 'Choisissez le secteur de l’agent.');
    assert.match(assignmentInputError({ ...base, siteCooperativeIds: [] }) ?? '', /au moins une coopérative/);
    assert.equal(assignmentInputError({ ...base, isChef: true, siteCooperativeIds: [] }), null);
    assert.equal(assignmentInputError(base), null);
  });
  it('résume l’affectation et la retrouve dans la recherche', () => {
    const assignment = { siteId: 'site-nord', siteName: 'Nord', secteurId: 'sec-n-1', secteurName: 'Secteur 1', isChef: false, cooperatives: [{ id: 'a', name: 'Coop A' }] };
    assert.equal(assignmentLabel(assignment), 'Secteur 1 · Coop A');
    assert.equal(assignmentLabel({ ...assignment, isChef: true }), 'Secteur 1 · Agent chef');
    const user = { id: 'u', email: 'x@agent.scpb.invalid', fullName: 'Agent X', role: 'AGENT_TERRAIN', region: null, siteIds: ['site-nord'], assignment, createdAt: '' };
    assert.equal(matchesUser(user, 'coop a'), true);
    assert.equal(matchesUser(user, 'secteur 1'), true);
  });
});
