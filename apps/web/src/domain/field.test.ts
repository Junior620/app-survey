import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  computeTrainingRates,
  DEFAULT_MAPPING_SETTINGS,
  invalidReasonLabel,
  mappingSettingsError,
  NO_COOPERATIVE_LABEL,
  parseMappingQualityReport,
  resolveMappingSettings,
  siteInputError,
} from './field';
import { createDemoSource } from '../demo/demoSource';

describe('Sites', () => {
  it('code puis nom obligatoires', () => {
    assert.equal(siteInputError({ code: ' ', name: 'Nord' }), 'Indiquez le code du site.');
    assert.equal(siteInputError({ code: 'N', name: '' }), 'Indiquez le nom du site.');
    assert.equal(siteInputError({ code: 'N', name: 'Nord' }), null);
  });
});

describe('Réglages de cartographie (mêmes bornes que le téléphone)', () => {
  it('valeurs par défaut quand rien n’est enregistré', () => {
    assert.deepEqual(resolveMappingSettings({}), DEFAULT_MAPPING_SETTINGS);
    assert.deepEqual(resolveMappingSettings(null), DEFAULT_MAPPING_SETTINGS);
  });

  it('les valeurs hors bornes sont ramenées dans les bornes ; les seuils montent', () => {
    const s = resolveMappingSettings({
      accuracyExcellentM: 99,
      accuracyAcceptableM: 2,
      accuracyWeakM: 500,
      pointMinS: 1,
      autoKind: 'x',
      allowExternalGnss: 'oui',
    });
    assert.equal(s.accuracyExcellentM, 30);
    assert.equal(s.accuracyAcceptableM, 30);
    assert.equal(s.accuracyWeakM, 100);
    assert.equal(s.pointMinS, 5);
    assert.equal(s.autoKind, 'distance');
    assert.equal(s.allowExternalGnss, false);
  });

  it('accepte « 4,5 » écrit avec une virgule', () => {
    assert.equal(resolveMappingSettings({ accuracyExcellentM: '4,5' }).accuracyExcellentM, 4.5);
  });

  it('refuse des seuils qui descendent', () => {
    assert.match(
      mappingSettingsError({
        ...DEFAULT_MAPPING_SETTINGS,
        accuracyAcceptableM: 3,
      }) ?? '',
      /acceptable/
    );
    assert.match(mappingSettingsError({ ...DEFAULT_MAPPING_SETTINGS, accuracyWeakM: 8 }) ?? '', /faible/);
    assert.equal(mappingSettingsError(DEFAULT_MAPPING_SETTINGS), null);
  });
});

describe('Contrôle qualité des contours', () => {
  it('lit la réponse du serveur (snake_case)', () => {
    const r = parseMappingQualityReport({
      generated_at: '2026-12-17T10:00:00Z',
      plots_mapped: '4',
      polygons: 3,
      area_gap_pct: 25,
      invalid: [
        {
          parcelle_id: 'p1',
          code: 'C1',
          name: null,
          reason: 'Self-intersection[1 2]',
        },
      ],
      overlaps: [
        {
          a_id: 'a',
          a_code: null,
          b_id: 'b',
          b_code: 'B',
          overlap_ha: 0.5,
          overlap_pct: null,
        },
      ],
      area_gaps: [
        {
          parcelle_id: 'p2',
          code: 'C2',
          name: 'X',
          declared_ha: 1,
          measured_ha: 1.5,
          gap_pct: 50,
        },
      ],
    });
    assert.equal(r.plotsMapped, 4);
    assert.equal(r.areaGapPct, 25);
    assert.equal(r.invalid[0].code, 'C1');
    assert.equal(r.overlaps[0].overlapPct, null);
    assert.equal(r.areaGaps[0].gapPct, 50);
  });

  it('une réponse vide ne casse pas la page', () => {
    const r = parseMappingQualityReport(null);
    assert.deepEqual([r.plotsMapped, r.invalid.length, r.overlaps.length, r.areaGaps.length, r.areaGapPct], [0, 0, 0, 0, 30]);
  });

  it('raisons en français simple', () => {
    assert.equal(invalidReasonLabel('Self-intersection[1 2]'), 'Le contour se croise lui-même');
    assert.equal(invalidReasonLabel('Ring Self-intersection[1 2]'), 'Boucle dans le contour');
    assert.equal(invalidReasonLabel('unreadable'), 'Contour illisible');
  });
});

describe('Taux de formation (comme sur le téléphone)', () => {
  const planters = [
    { id: 'p1', cooperativeId: 'c1' },
    { id: 'p2', cooperativeId: 'c1' },
    { id: 'p3', cooperativeId: 'c2' },
    { id: 'p4', cooperativeId: null },
    { id: 'p5', cooperativeId: 'retiree' },
  ];
  const cooperatives = [
    { id: 'c1', name: 'Coop 1' },
    { id: 'c2', name: 'Coop 2' },
  ];

  it('global, par coopérative (avec « Sans coopérative ») et par thème', () => {
    const r = computeTrainingRates({
      planters,
      cooperatives,
      attendances: [
        { planteurId: 'p1', theme: 'Gestion des déchets' },
        { planteurId: 'p1', theme: 'Bonnes pratiques de récolte' },
        { planteurId: 'p4', theme: 'Gestion des déchets' },
        { planteurId: 'inconnu', theme: 'Gestion des déchets' },
      ],
    });
    assert.deepEqual([r.overall.participants, r.overall.total, r.overall.percent], [2, 5, 40]);
    assert.deepEqual(
      r.byCooperative.map((l) => [l.label, l.participants, l.total]),
      [
        ['Coop 1', 1, 2],
        ['Coop 2', 0, 1],
        [NO_COOPERATIVE_LABEL, 1, 2],
      ]
    );
    assert.deepEqual(
      r.byTheme.map((l) => [l.label, l.participants]),
      [
        ['Bonnes pratiques de récolte', 1],
        ['Gestion des déchets', 2],
      ]
    );
  });

  it('aucun planteur : 0 %, pas de division par zéro', () => {
    const r = computeTrainingRates({
      planters: [],
      cooperatives: [],
      attendances: [],
    });
    assert.equal(r.overall.percent, 0);
    assert.deepEqual(r.byCooperative, []);
  });
});

describe('Source de démonstration : terrain', () => {
  it('refusé sans session', async () => {
    const demo = createDemoSource();
    await assert.rejects(() => demo.adminSites());
    await assert.rejects(() => demo.mappingSettings());
  });

  it('site : créer, code unique, archiver (il disparaît du sélecteur)', async () => {
    const demo = createDemoSource();
    await demo.signIn('admin@demo.test', '');
    const before = (await demo.adminSites()).length;
    await demo.saveSite(null, {
      code: 'E',
      name: 'Site Est (fictif)',
      locality: '',
    });
    await assert.rejects(() => demo.saveSite(null, { code: 'e', name: 'Doublon', locality: '' }), /existe déjà/);
    const sites = await demo.adminSites();
    assert.equal(sites.length, before + 1);
    const est = sites.find((s) => s.code === 'E')!;
    await demo.archiveSite(est.id);
    assert.ok(!(await demo.listSites()).some((s) => s.id === est.id));
    await assert.rejects(() => demo.saveSector(null, est.id, { code: '', name: 'X' }), /archivé/);
  });

  it('coopérative avec planteurs : retrait refusé ; secteur : ajout puis archivage', async () => {
    const demo = createDemoSource();
    await demo.signIn('admin@demo.test', '');
    await assert.rejects(() => demo.archiveSiteCooperative('sc-nord-a'), /planteurs/);
    await assert.rejects(
      () =>
        demo.saveSiteCooperative(null, 'site-nord', {
          code: '',
          name: 'coopérative nord a (fictive)',
        }),
      /déjà/
    );
    await demo.saveSector(null, 'site-nord', { code: 'S3', name: 'Secteur 3' });
    const d = await demo.siteDetail('site-nord');
    const s3 = d.sectors.find((x) => x.name === 'Secteur 3')!;
    await demo.archiveSector(s3.id);
    assert.equal((await demo.siteDetail('site-nord')).sectors.find((x) => x.id === s3.id)!.status, 'archived');
  });

  it('formations : taux, création, annulation', async () => {
    const demo = createDemoSource();
    await demo.signIn('admin@demo.test', '');
    const data = await demo.trainings('site-nord');
    assert.equal(computeTrainingRates(data).overall.participants, 4);
    await demo.createTraining('site-nord', 'Gestion des déchets', null);
    const after = await demo.trainings('site-nord');
    assert.equal(after.formations.length, data.formations.length + 1);
    await demo.cancelTraining('fo-n-1');
    assert.equal(computeTrainingRates(await demo.trainings('site-nord')).overall.participants, 1);
    await assert.rejects(() => demo.cancelTraining('fo-n-1'));
  });

  it('réglages GPS enregistrés puis relus', async () => {
    const demo = createDemoSource();
    await demo.signIn('admin@demo.test', '');
    assert.deepEqual(resolveMappingSettings(await demo.mappingSettings()), DEFAULT_MAPPING_SETTINGS);
    await demo.saveMappingSettings({
      ...DEFAULT_MAPPING_SETTINGS,
      accuracyExcellentM: 4,
    });
    assert.equal(resolveMappingSettings(await demo.mappingSettings()).accuracyExcellentM, 4);
    const q = await demo.mappingQualityReport();
    assert.equal(q.overlaps.length, 1);
  });
});
