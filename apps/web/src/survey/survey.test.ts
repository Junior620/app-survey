import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';
import type { QuestionnaireDefinitionSnapshot, SectionDefinition } from '@appsurvey/shared';
import { builtInSnapshots, knownVersions, snapshotFor } from './versionRegistry';
import { payloadTree, readResponse, type DisplayAnswer, type DisplayBlock } from './responseReader';
import { computeCompleteness } from './completeness';
import { RESPONSES } from '../demo/fixtures';

const countQuestions = (sections: SectionDefinition[]): number =>
  sections.reduce((n, s) => n + s.questions.length + countQuestions(s.sections ?? []), 0);

const allAnswers = (blocks: DisplayBlock[]): DisplayAnswer[] => blocks.flatMap((b) => [...b.answers, ...allAnswers(b.children)]);
const allBlocks = (blocks: DisplayBlock[]): DisplayBlock[] => blocks.flatMap((b) => [b, ...allBlocks(b.children)]);
const fixture = (id: string) => RESPONSES.find((r) => r.id === id)!;

describe('Registre des versions', () => {
  it('nombre de questions des snapshots publiés : v3 121, v4 168, v15 115', () => {
    const annual = 'enquete-annuelle-exploitation';
    assert.deepEqual(knownVersions(annual), [3, 4, 15]);
    assert.equal(countQuestions(snapshotFor(annual, 3)!.sections), 121);
    assert.equal(countQuestions(snapshotFor(annual, 4)!.sections), 168);
    assert.equal(countQuestions(snapshotFor(annual, '15')!.sections), 115);
  });

  it('une version inconnue ne retombe jamais sur une autre', () => {
    assert.equal(snapshotFor('enquete-annuelle-exploitation', 12), null);
    assert.equal(snapshotFor('enquete-menage', '4'), null);
    assert.equal(snapshotFor('enquete-menage', 'abc'), null);
  });
});

describe('Lecture d’une réponse avec sa propre version', () => {
  it('v15 : codes à zéros initiaux, « Ne sais pas » 9888, « Dans le village » 0777', () => {
    const r = fixture('rep-01');
    const read = readResponse(snapshotFor(r.templateKey, r.templateVersion), r.payload);
    assert.equal(read.kind, 'definition');
    if (read.kind !== 'definition') return;
    const answers = allAnswers(read.blocks);
    const by = (key: string) => answers.find((a) => a.key === key)!;
    assert.deepEqual(by('crop').codes, ['00003', '00004']);
    assert.match(by('crop').display, /Cacao \(00003\)/);
    assert.match(by('coop_km').display, /Dans le village \(0777\)/);
    assert.equal(by('cocoa_exp').display.startsWith('Ne sais pas (9888)'), true);
    assert.equal(by('parcel_pay').special, true);
    assert.equal(by('parcel_own').display, 'Oui (01)');
  });

  it('chemins de répétition et rowId tels que stockés (aucun identifiant inventé)', () => {
    const r = fixture('rep-01');
    const read = readResponse(snapshotFor(r.templateKey, r.templateVersion), r.payload);
    if (read.kind !== 'definition') throw new Error('definition attendue');
    const rows = allBlocks(read.blocks).filter((b) => b.row);
    assert.deepEqual(
      rows.map((b) => b.path),
      ['parcel_roster[ALL]', 'worker_roster[wk-1]', 'worker_roster[wk-2]', 'tree_roster[001]']
    );
    const inactive = rows.find((b) => b.row?.rowId === 'wk-2')!;
    assert.equal(inactive.row?.active, false);
    assert.ok(!JSON.stringify(read).includes('unknown-child'));
  });

  it('v3 est lue avec v3 (pas avec v15)', () => {
    const r = fixture('rep-03');
    const snapshot = snapshotFor(r.templateKey, r.templateVersion)!;
    assert.equal(snapshot.versionNumber, 3);
    const read = readResponse(snapshot, r.payload);
    if (read.kind !== 'definition') throw new Error('definition attendue');
    assert.deepEqual(allAnswers(read.blocks).find((a) => a.key === 'crop')?.codes, ['00003']);
  });

  it('version inconnue : affichage brut par clé, rien n’est perdu', () => {
    const r = fixture('rep-11');
    const read = readResponse(snapshotFor(r.templateKey, r.templateVersion), r.payload);
    assert.equal(read.kind, 'raw');
    if (read.kind === 'raw') assert.deepEqual(read.answers.map((a) => [a.key, a.display]), [['electricity', '01']]);
  });

  it('valeur masquée par le serveur affichée comme masquée', () => {
    const snapshot = snapshotFor('enquete-menage', 9);
    const tree = { answers: { min_inc: { value: { masked: 'revenu' }, activity: { active: true, reason: null } } }, rosters: {}, meta: { responseShape: 'hierarchical' } };
    const read = readResponse(snapshot, tree);
    if (read.kind !== 'definition') throw new Error('definition attendue');
    const a = allAnswers(read.blocks).find((x) => x.key === 'min_inc')!;
    assert.equal(a.masked, 'revenu');
    assert.match(a.display, /Masqué/);
  });

  it('ligne d’enfant au nom masqué : « ligne n », rowId gardé', () => {
    const snapshot = snapshotFor('enquete-menage', 9);
    const payload = {
      answers: {},
      rosters: { hh_roster: [{ rowId: 'm-1', sourceValue: null, nameMasked: 'enfant', activity: { active: true, reason: null }, answers: {}, rosters: {} }] },
      meta: { responseShape: 'hierarchical' },
    };
    const read = readResponse(snapshot, payload);
    if (read.kind !== 'definition') throw new Error('definition attendue');
    const block = allBlocks(read.blocks).find((b) => b.row)!;
    assert.equal(block.row?.rowId, 'm-1');
    assert.equal(block.row?.name, null);
    assert.match(block.title, /ligne 1/);
  });
});

describe('Complétude : requises, actives et évaluables seulement', () => {
  const q = (key: string, extra: Record<string, unknown> = {}) => ({
    id: key, stableKey: key, sectionId: 's', type: 'integer', label: key, required: true,
    config: {}, validation: {}, visibility: null, options: [], sortOrder: 0, ...extra,
  });
  const definition = {
    questionnaireId: 'test', versionNumber: 1, title: 'T', description: null, usage: 'questionnaire', category: 'autre',
    subjectType: 'planteur', instructions: null, confidentiality: 'standard',
    sections: [
      {
        id: 's', title: 'S', sortOrder: 0, visibility: null,
        questions: [
          q('a'),
          q('b'),
          q('opt', { required: false }),
          q('info', { type: 'info' }),
          q('gated', { enablement: { kind: 'equals', field: 'a', value: 99 } }),
          q('review', { enablementReview: 'règle papier à relire' }),
        ],
      },
      {
        id: 'rows', title: 'R', sortOrder: 1, visibility: null, repeat: { rosterKey: 'r', sourceQuestionKey: 'a' },
        questions: [q('in_row')],
      },
    ],
  } as unknown as QuestionnaireDefinitionSnapshot;
  const act = { active: true, reason: null };

  it('compte a et b et la ligne active ; ignore facultative, info, condition fausse ; met à part le non évaluable', () => {
    const tree = payloadTree({
      answers: { a: { value: 1, activity: act } },
      rosters: {
        r: [
          { rowId: 'x', sourceValue: 'X', activity: act, answers: { in_row: { value: 3, activity: act } }, rosters: {} },
          { rowId: 'y', sourceValue: 'Y', activity: { active: false, reason: 'roster_source_removed' }, answers: {}, rosters: {} },
        ],
      },
      meta: { responseShape: 'hierarchical' },
    });
    const c = computeCompleteness(definition, tree);
    assert.equal(c.required, 3);
    assert.equal(c.answered, 2);
    assert.deepEqual(c.missing.map((m) => m.key), ['b']);
    assert.equal(c.notEvaluable, 1);
  });

  it('une réponse v15 réelle se calcule sans erreur', () => {
    const r = fixture('rep-01');
    const c = computeCompleteness(snapshotFor(r.templateKey, r.templateVersion)!, payloadTree(r.payload));
    assert.ok(c.required >= c.answered);
  });
});

describe('Réutilisation du code mobile sans React Native', () => {
  it('les modules importés du mobile ne tirent ni react-native ni expo', () => {
    const here = dirname(fileURLToPath(import.meta.url));
    const mobileSurvey = resolve(here, '../../../mobile/src/survey');
    const entries = [
      'responseTree.ts', 'ruleEngine.ts', 'specialValues.ts',
      'annual/exploitationAgricole.ts', 'household/householdSurvey.ts', 'household/educationSurvey.ts', 'household/childLabourSurvey.ts',
    ].map((f) => resolve(mobileSurvey, f));
    const seen = new Set<string>();
    const visit = (file: string) => {
      if (seen.has(file)) return;
      seen.add(file);
      const source = readFileSync(file, 'utf8');
      for (const m of source.matchAll(/from\s+'([^']+)'/g)) {
        const spec = m[1];
        assert.ok(!/^(react-native|expo|@expo|react$)/.test(spec), `${file} importe ${spec}`);
        if (spec.startsWith('.')) {
          const base = resolve(dirname(file), spec);
          visit(base.endsWith('.json') ? base : `${base}.ts`);
        }
      }
    };
    entries.forEach(visit);
    assert.ok(seen.size >= entries.length);
  });

  it('les snapshots intégrés se construisent', () => {
    assert.equal(builtInSnapshots().length, 6);
  });
});

describe('Libellés comme sur le téléphone', () => {
  it('les jetons %refperiod% sont remplacés par la période de référence de la version', () => {
    const r = fixture('rep-01');
    const read = readResponse(snapshotFor(r.templateKey, r.templateVersion), r.payload);
    assert.equal(read.kind, 'definition');
    if (read.kind !== 'definition') return;
    const labels = allAnswers(read.blocks).map((a) => a.label);
    assert.ok(labels.every((l) => !/%[a-zA-Z0-9_]+%/.test(l)), 'aucun jeton brut');
    assert.ok(labels.some((l) => l.includes('la période de référence')));
  });
});
