/**
 * Remplit automatiquement les enquêtes intégrées (ménage, scolarisation, annuelle)
 * comme le ferait un agent, avec des réponses tirées au hasard, puis signale
 * tout ce qui empêcherait de finir ou d'envoyer l'enquête.
 *
 *   npx tsx scripts/survey-monkey.ts [nombre_de_parcours]
 */
import type {
  QuestionDefinition,
  QuestionnaireDefinitionSnapshot,
  SectionDefinition,
  SurveyAnswerValue,
} from '@appsurvey/shared';
import { resolveLocalized } from '@appsurvey/shared/src/i18n/localizedString';
import {
  applyAnswer,
  collectBlockingMessages,
  collectDeveloperDiagnostics,
  collectUserFacing,
  contextFor,
  enablementOf,
  evaluateExpr,
  fillPlaceholders,
  isShown,
  questionSelf,
  resolveRoster,
  type EvalExtras,
} from '../src/survey/ruleEngine';
import {
  addRosterRow,
  emptyResponseTree,
  projectActiveAnswers,
  renameRosterRow,
  rosterRows,
  rowPath,
  setRosterRowActivity,
  treeFromPayload,
  type AnswerPath,
  type ResponseTree,
} from '../src/survey/responseTree';
import { specialAnswer } from '../src/survey/specialValues';
import { buildHouseholdSnapshot, HOUSEHOLD_QUESTIONNAIRE_ID } from '../src/survey/household/householdSurvey';
import { buildEducationSnapshot } from '../src/survey/household/educationSurvey';
import { householdMembers, selectHouseholdSource } from '../src/survey/household/householdLink';
import { withDerivedSignals } from '../src/survey/household/householdSignals';
import { seedPlanterRespondent } from '../src/survey/household/planterRespondent';
import { buildAnnualExploitationSnapshot } from '../src/survey/annual/exploitationAgricole';
import { findUnsupportedTypes, validateDefinitionForPublish } from '../src/survey/surveyEngine';

type Links = NonNullable<EvalExtras['linkedResponses']>;

/** Types que SurveyTreeForm sait afficher : tout autre type est impossible à remplir. */
const TREE_RENDERED = new Set(['list', 'short_text', 'long_text', 'integer', 'decimal', 'single_choice', 'multi_choice', 'linked_single_choice', 'info']);

function rng(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

type Finding = { survey: string; kind: string; detail: string; seed: number };
const findings = new Map<string, Finding & { count: number }>();
function report(f: Finding) {
  const key = `${f.survey}|${f.kind}|${f.detail}`;
  const prev = findings.get(key);
  if (prev) prev.count += 1;
  else findings.set(key, { ...f, count: 1 });
}

const shownEver = new Map<string, Set<string>>();
function markShown(survey: string, key: string) {
  if (!shownEver.has(survey)) shownEver.set(survey, new Set());
  shownEver.get(survey)!.add(key);
}

function isBlank(value: SurveyAnswerValue): boolean {
  return value == null || value === '' || (Array.isArray(value) && value.length === 0);
}

type Ctx = {
  survey: string;
  definition: QuestionnaireDefinitionSnapshot;
  links: Links;
  rand: () => number;
  seed: number;
  /** Valeurs simulées pour les questions référencées mais absentes du questionnaire. */
  extras?: EvalExtras;
  /** Questions laissées vides exprès (liste de 0 ligne, choix multiple facultatif). */
  skipped: Set<string>;
};

function ex(ctx: Ctx, more: EvalExtras = {}): EvalExtras {
  const externalRosters = (ctx.definition as { externalRosters?: EvalExtras['externalRosters'] }).externalRosters;
  return { ...ctx.extras, linkedResponses: ctx.links, externalRosters, ...more };
}

function pick<T>(rand: () => number, items: T[]): T {
  return items[Math.floor(rand() * items.length)]!;
}

function label(ctx: Ctx, q: QuestionDefinition, tree: ResponseTree, path: AnswerPath) {
  return fillPlaceholders(resolveLocalized(q.label, 'fr'), ctx.definition, tree, path, q.referencePeriodKey, 'fr');
}

function numberCandidate(ctx: Ctx, q: QuestionDefinition, path: AnswerPath): SurveyAnswerValue {
  const { rand } = ctx;
  const specials = q.specialValues ?? [];
  if (specials.length && rand() < 0.12) return specialAnswer(pick(rand, specials).code);
  const min = q.validation.min ?? 0;
  // Âges réalistes : un ménage a au moins un adulte (le planteur).
  if (q.stableKey === 'age') {
    const planter = path.level === 'nested' && path.rowId === 'planteur';
    return planter ? 18 + Math.floor(rand() * 60) : Math.floor(rand() * 70);
  }
  const money = q.config.unit === 'FCFA';
  const max = q.validation.max ?? (money ? 500000 : rand() < 0.8 ? min + 6 : min + 15);
  const span = max - min;
  const raw = rand() < 0.3 ? min + Math.floor(rand() * Math.min(span, 5) + 0) : min + rand() * span;
  return q.type === 'integer' ? Math.round(raw) : Math.round(raw * 100) / 100;
}

function choiceCandidate(ctx: Ctx, q: QuestionDefinition): SurveyAnswerValue {
  const specials = q.specialValues ?? [];
  if (specials.length && ctx.rand() < 0.08) return specialAnswer(pick(ctx.rand, specials).code);
  if (!q.options.length) return null;
  return pick(ctx.rand, q.options).stableKey;
}

function multiCandidate(ctx: Ctx, q: QuestionDefinition): string[] {
  const { rand } = ctx;
  if (q.optionSource) {
    const members = (ctx.definition as { externalRosters?: Record<string, Array<Record<string, unknown>>> }).externalRosters?.[
      q.optionSource.rosterKey
    ] ?? [];
    const chosen = members.filter(() => rand() < 0.5);
    return (chosen.length ? chosen : members.slice(0, 1)).map((m) => String(m.member_code ?? ''));
  }
  const exclusive = q.options.filter((o) => o.isExclusive);
  if (exclusive.length && rand() < 0.2) return [pick(rand, exclusive).stableKey];
  const pool = q.options.filter((o) => !o.isExclusive);
  const max = Math.min(q.validation.maxSelections ?? pool.length, pool.length);
  const min = Math.max(1, q.validation.minSelections ?? 1);
  const count = Math.min(max, min + Math.floor(rand() * Math.min(16, pool.length)));
  const shuffled = pool.slice().sort(() => rand() - 0.5);
  return shuffled.slice(0, Math.max(min, count)).map((o) => o.stableKey);
}

function linkedCandidate(ctx: Ctx, q: QuestionDefinition, tree: ResponseTree, path: AnswerPath): SurveyAnswerValue {
  const source = q.optionSource ?? { type: 'roster' as const, rosterKey: 'hh_roster' };
  const external = (ctx.definition as { externalRosters?: Record<string, Array<Record<string, unknown>>> }).externalRosters?.[source.rosterKey];
  const options = resolveRoster({ tree, source, linkedResponses: ctx.links, externalMembers: external });
  const eligible = options.filter((option) => {
    if (!q.optionFilter) return true;
    return isShown(
      evaluateExpr(q.optionFilter, contextFor(ctx.definition, tree, path, null, ex(ctx, { optionCode: option.code, externalRosters: external ? { [source.rosterKey]: external } : undefined })))
    );
  });
  if (!eligible.length) return null;
  return pick(ctx.rand, eligible).code;
}

function listRosterKey(definition: QuestionnaireDefinitionSnapshot, stableKey: string): string {
  let found = 'parcel_roster';
  const visit = (section: SectionDefinition) => {
    if (section.repeat?.sourceQuestionKey === stableKey) found = section.repeat.rosterKey;
    section.sections?.forEach(visit);
  };
  definition.sections.forEach(visit);
  return found;
}

let rowCounter = 0;
function fillList(ctx: Ctx, q: QuestionDefinition, tree: ResponseTree): ResponseTree {
  // A random size first (a household usually has several members), then every size if a check refuses it.
  const first = 1 + Math.floor(ctx.rand() * 6);
  for (const wanted of [first, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 0]) {
    const next = fillListOnce(ctx, q, tree, wanted);
    if (!collectUserFacing(ctx.definition, next, { level: 'root' }, q, 'validationRules', 'fr', ex(ctx)).length) return next;
  }
  report({ survey: ctx.survey, kind: 'liste impossible à valider', detail: q.stableKey, seed: ctx.seed });
  return tree;
}

function fillListOnce(ctx: Ctx, q: QuestionDefinition, tree: ResponseTree, wanted: number): ResponseTree {
  const rosterKey = listRosterKey(ctx.definition, q.stableKey);
  let next = tree;
  const existing = rosterRows(next, { level: 'root' }, rosterKey).filter((r) => r.activity.active).length;
  for (let i = existing; i < wanted; i++) {
    const id = `row-${++rowCounter}`;
    next = addRosterRow(next, rosterKey, id, '');
    next = renameRosterRow(next, rosterKey, id, `${rosterKey === 'hh_roster' ? 'Membre' : 'Parcelle'} ${i + 1}`);
  }
  // Un agent retire parfois une ligne puis la rétablit.
  const rows = rosterRows(next, { level: 'root' }, rosterKey).filter((r) => r.activity.active && r.rowId !== 'planteur');
  if (rows.length > 1 && ctx.rand() < 0.15 && wanted > 99) {
    const victim = pick(ctx.rand, rows);
    next = setRosterRowActivity(next, rosterKey, victim.rowId, false);
    if (ctx.rand() < 0.5) next = setRosterRowActivity(next, rosterKey, victim.rowId, true);
  }
  return next;
}

function answerOne(ctx: Ctx, q: QuestionDefinition, tree: ResponseTree, path: AnswerPath): ResponseTree {
  if (q.type === 'list') return fillList(ctx, q, tree);
  let last = tree;
  let lastMessages: string[] = [];
  for (let attempt = 0; attempt < 25; attempt++) {
    let value: SurveyAnswerValue;
    switch (q.type) {
      case 'short_text':
      case 'long_text':
        value = 'Réponse test';
        break;
      case 'integer':
      case 'decimal':
        value = numberCandidate(ctx, q, path);
        break;
      case 'single_choice':
        value = choiceCandidate(ctx, q);
        break;
      case 'multi_choice': {
        const codes = multiCandidate(ctx, q);
        value = codes.length ? codes : null;
        break;
      }
      case 'linked_single_choice':
        value = linkedCandidate(ctx, q, tree, path);
        break;
      default:
        return tree;
    }
    if (value == null) {
      if (q.required) report({ survey: ctx.survey, kind: 'aucune option possible', detail: `${q.stableKey} — ${label(ctx, q, tree, path)}`, seed: ctx.seed });
      return tree;
    }
    const next = applyAnswer(ctx.definition, tree, path, q.stableKey, value);
    const messages = collectUserFacing(ctx.definition, next, path, q, 'validationRules', 'fr', ex(ctx));
    if (!messages.length) return next;
    last = next;
    lastMessages = messages;
  }
  // Un agent finirait par essayer chaque option : on vérifie qu'au moins une passe.
  const exhaustive: SurveyAnswerValue[] =
    q.type === 'single_choice' ? q.options.map((o) => o.stableKey)
    : q.type === 'integer' || q.type === 'decimal' ? Array.from({ length: 101 }, (_, i) => i)
    : q.type === 'multi_choice' && !q.optionSource
      ? Array.from({ length: q.options.length }, (_, i) => q.options.filter((o) => !o.isExclusive).slice(0, i + 1).map((o) => o.stableKey))
    : [];
  for (const value of exhaustive) {
    const next = applyAnswer(ctx.definition, tree, path, q.stableKey, value);
    if (!collectUserFacing(ctx.definition, next, path, q, 'validationRules', 'fr', ex(ctx)).length) return next;
  }
  // Un choix multiple peut rester vide (ex. 0 culture annoncée) : l'envoi le vérifiera.
  if (q.type === 'multi_choice') return tree;
  report({
    survey: ctx.survey,
    kind: 'contrôle impossible à satisfaire',
    detail: `${q.stableKey} — ${lastMessages[0]}`,
    seed: ctx.seed,
  });
  return last;
}

/** Parcourt l'écran comme SurveyTreeForm et remplit la première question vide visible. */
function step(ctx: Ctx, tree: ResponseTree): ResponseTree | null {
  const { definition } = ctx;
  let result: ResponseTree | null = null;
  const visitSection = (section: SectionDefinition, path: AnswerPath): boolean => {
    if (section.enablement) {
      const gate = evaluateExpr(section.enablement, contextFor(definition, tree, path, null, ex(ctx)));
      if (!isShown(gate)) return false;
    }
    const bodies = section.repeat
      ? rosterRows(tree, path, section.repeat.rosterKey)
          .filter((r) => r.activity.active)
          .map((r) => rowPath(path, section.repeat!.rosterKey, r.rowId))
      : [path];
    for (const body of bodies) {
      for (const q of section.questions) {
        const self = questionSelf(q, tree, body, definition);
        const shown = isShown(enablementOf(q, contextFor(definition, tree, body, self, ex(ctx))));
        if (!shown) continue;
        markShown(ctx.survey, q.stableKey);
        if (q.type === 'info') continue;
        if (!TREE_RENDERED.has(q.type)) {
          report({ survey: ctx.survey, kind: 'type non affiché par le formulaire', detail: `${q.stableKey} (${q.type})`, seed: ctx.seed });
          continue;
        }
        const doneKey = `${JSON.stringify(body)}|${q.stableKey}`;
        // A pre-filled list (the planter already in the household) is still completed once.
        if (!isBlank(self) && q.type !== 'list') continue;
        if (ctx.skipped.has(doneKey)) continue;
        if (q.type === 'list') ctx.skipped.add(doneKey);
        if (q.type === 'multi_choice' && !q.required && ctx.rand() < 0.3) {
          ctx.skipped.add(doneKey);
          continue;
        }
        const next = answerOne(ctx, q, tree, body);
        if (next !== tree) {
          result = next;
          return true;
        }
        ctx.skipped.add(doneKey);
      }
      for (const child of section.sections ?? []) if (visitSection(child, body)) return true;
    }
    return false;
  };
  for (const section of definition.sections) if (visitSection(section, { level: 'root' })) break;
  return result;
}

const attempted = new Set<string>();
function fill(ctx: Ctx, start: ResponseTree): ResponseTree {
  let tree = start;
  attempted.clear();
  for (let i = 0; i < 2000; i++) {
    let next: ResponseTree | null;
    try {
      next = step(ctx, tree);
    } catch (e) {
      report({ survey: ctx.survey, kind: 'plantage pendant la saisie', detail: (e as Error).stack?.split('\n').slice(0, 3).join(' | ') ?? String(e), seed: ctx.seed });
      return tree;
    }
    if (!next) return tree;
    const sig = JSON.stringify(next);
    if (attempted.has(sig)) {
      report({ survey: ctx.survey, kind: 'formulaire qui tourne en boucle', detail: 'la même réponse revient sans fin', seed: ctx.seed });
      return next;
    }
    attempted.add(sig);
    tree = next;
  }
  report({ survey: ctx.survey, kind: 'formulaire sans fin', detail: 'plus de 2000 réponses', seed: ctx.seed });
  return tree;
}

function finish(ctx: Ctx, tree: ResponseTree, signals = false) {
  try {
    const blocking = collectBlockingMessages(ctx.definition, tree, 'fr', ex(ctx));
    for (const message of blocking) {
      report({ survey: ctx.survey, kind: 'bloque l’envoi après remplissage complet', detail: message.replace(/\d+(\.\d+)?/g, 'N'), seed: ctx.seed });
    }
    for (const d of collectDeveloperDiagnostics(ctx.definition, tree, ex(ctx))) {
      if (ctx.survey.includes('simulées')) continue; // déjà signalé par le parcours « tel quel »
      report({
        survey: ctx.survey,
        kind: 'règle non résolue',
        detail: `${d.questionKey}/${d.ruleId}: ${d.evaluation.reason}${d.evaluation.dependency ? ` (${d.evaluation.dependency})` : ''}`,
        seed: ctx.seed,
      });
    }
    const submitted = signals ? withDerivedSignals(tree) : tree;
    const flat = projectActiveAnswers(submitted);
    const payload = JSON.parse(JSON.stringify({ ...flat, meta: { responseShape: 'hierarchical', answers: submitted.answers, rosters: submitted.rosters, ...submitted.meta } }));
    const reread = treeFromPayload(payload);
    if (!reread) report({ survey: ctx.survey, kind: 'brouillon illisible au rechargement', detail: 'treeFromPayload a renvoyé null', seed: ctx.seed });
    else if (JSON.stringify(reread.rosters) !== JSON.stringify(submitted.rosters)) {
      report({ survey: ctx.survey, kind: 'brouillon modifié au rechargement', detail: 'les listes (membres/parcelles) changent', seed: ctx.seed });
    }
  } catch (e) {
    report({ survey: ctx.survey, kind: 'plantage à l’envoi', detail: (e as Error).stack?.split('\n').slice(0, 3).join(' | ') ?? String(e), seed: ctx.seed });
  }
}

function checkDefinition(name: string, def: QuestionnaireDefinitionSnapshot) {
  for (const t of findUnsupportedTypes(def)) report({ survey: name, kind: 'type non supporté', detail: t, seed: 0 });
  for (const issue of validateDefinitionForPublish(def)) {
    report({ survey: name, kind: 'définition invalide', detail: `${issue.questionKey ?? issue.sectionId ?? ''} ${issue.code}: ${issue.message}`, seed: 0 });
  }
}

/**
 * Copie de test de l'enquête annuelle avec les questions que ses règles citent
 * mais qui n'existent pas encore (codes papier pris tels quels).
 */
function patchAnnual(def: QuestionnaireDefinitionSnapshot): QuestionnaireDefinitionSnapshot {
  const copy = JSON.parse(JSON.stringify(def)) as QuestionnaireDefinitionSnapshot;
  const missing = new Set(['parcel_use', 'parcel_arrange', 'hunting']);
  const fixMaps = (node: unknown) => {
    if (!node || typeof node !== 'object') return;
    const obj = node as Record<string, unknown>;
    if ((obj.kind === 'sourceEquals' || obj.kind === 'sourceInList') && missing.has(String(obj.field)) && !obj.codeMap) {
      const papers = obj.kind === 'sourceEquals' ? [obj.paperValue] : (obj.paperValues as unknown[]);
      obj.codeMap = Object.fromEntries(papers.map((p) => [String(p), String(p)]));
    }
    for (const value of Object.values(obj)) fixMaps(value);
  };
  fixMaps(copy.sections);
  const mk = (stableKey: string, type: QuestionDefinition['type'], sortOrder: number, options: string[] = [], extra: Partial<QuestionDefinition> = {}): QuestionDefinition => ({
    id: stableKey, stableKey, sectionId: '', type, label: `[TEST] ${stableKey}`, help: null, required: true, config: {}, validation: {}, visibility: null,
    options: options.map((k, i) => ({ stableKey: k, label: k, sortOrder: i + 1 })), sortOrder, ...extra,
  });
  const find = (id: string): SectionDefinition => {
    let found: SectionDefinition | null = null;
    const visit = (s: SectionDefinition) => { if (s.id === id) found = s; s.sections?.forEach(visit); };
    copy.sections.forEach(visit);
    if (!found) throw new Error(`section ${id} introuvable`);
    return found;
  };
  find('situation').questions.unshift(mk('parcel_arrange', 'single_choice', 0, ['1', '2', '3', '999']), mk('parcel_use', 'single_choice', 0, ['1', '2', '3', '4', '5']));
  find('production').questions.push(mk('crop_harvest', 'decimal', 99), mk('harvest_kg', 'decimal', 100));
  find('autres-activites').questions.push(
    mk('hunting', 'single_choice', 1, ['1', '0']),
    mk('hunt_type', 'multi_choice', 2, ['001', '002', '003', '004', '005'], { enablement: { kind: 'equals', field: 'hunting', value: '1' } })
  );
  return copy;
}

const runs = Number(process.argv[2] ?? 300);
const household = buildHouseholdSnapshot();
const education = buildEducationSnapshot();
const annual = buildAnnualExploitationSnapshot();
const annualPatched = patchAnnual(annual);
checkDefinition('Ménage', household);
checkDefinition('Scolarisation', education);
checkDefinition('Annuelle', annual);

for (let seed = 1; seed <= runs; seed++) {
  const rand = rng(seed);
  // 1. Ménage, le planteur est déjà le répondant.
  const hhCtx: Ctx = { survey: 'Ménage', definition: household, links: [], rand, seed, skipped: new Set() };
  const hhTree = fill(hhCtx, seedPlanterRespondent(emptyResponseTree(), 'Jean Mbarga'));
  finish(hhCtx, hhTree, true);

  // 2. Scolarisation, reliée au ménage qu'on vient de remplir.
  const prepared = selectHouseholdSource(emptyResponseTree(), [{ responseId: `hh-${seed}`, templateVersion: household.versionNumber, tree: withDerivedSignals(hhTree) }]);
  const eduLinks: Links = prepared.household
    ? [{ questionnaireId: HOUSEHOLD_QUESTIONNAIRE_ID, responseId: prepared.household.responseId, templateVersion: prepared.household.templateVersion, tree: prepared.household.tree }]
    : [];
  const eduCtx: Ctx = { survey: 'Scolarisation', definition: education, links: eduLinks, rand, seed, skipped: new Set() };
  const required = education.requiresRoster;
  const hasMembers = !required || rosterRows(prepared.tree, { level: 'root' }, required.rosterKey).some((r) => r.activity.active);
  if (!hasMembers) report({ survey: 'Scolarisation', kind: 'aucun membre repris du ménage', detail: 'l’écran affiche « ouvrir l’enquête ménage »', seed });
  else finish(eduCtx, fill(eduCtx, prepared.tree));

  // 3. Annuelle, telle qu'elle est aujourd'hui, avec les membres du ménage comme dans survey-run.
  const members = householdMembers(hhTree);
  const withMembers = <T extends QuestionnaireDefinitionSnapshot>(def: T): T => (members.length ? ({ ...def, externalRosters: { hh_roster: members } } as T) : def);
  const anCtx: Ctx = { survey: 'Annuelle', definition: withMembers(annual), links: [], rand, seed, skipped: new Set() };
  finish(anCtx, fill(anCtx, emptyResponseTree()));

  // 4. Annuelle, avec les questions manquantes ajoutées pour le test, pour vérifier le reste.
  const simCtx: Ctx = {
    survey: 'Annuelle (questions manquantes simulées)',
    definition: withMembers(annualPatched),
    links: [],
    rand,
    seed,
    skipped: new Set(),
  };
  finish(simCtx, fill(simCtx, emptyResponseTree()));
}

// Questions jamais affichées en N parcours : branche morte possible.
for (const [name, def] of [['Ménage', household], ['Scolarisation', education], ['Annuelle', annual], ['Annuelle (questions manquantes simulées)', annualPatched]] as const) {
  const shown = shownEver.get(name) ?? new Set();
  const walk = (sections: SectionDefinition[]): QuestionDefinition[] => sections.flatMap((s) => [...s.questions, ...walk(s.sections ?? [])]);
  const never = walk(def.sections).filter((q) => !shown.has(q.stableKey)).map((q) => q.stableKey);
  if (never.length) report({ survey: name, kind: `jamais affichées en ${runs} parcours`, detail: never.join(', '), seed: 0 });
  const total = walk(def.sections).length;
  console.log(`${name} : ${shown.size}/${total} questions vues au moins une fois`);
}

const sorted = [...findings.values()].sort((a, b) => a.survey.localeCompare(b.survey) || a.kind.localeCompare(b.kind));
const visible = sorted.filter((f) => f.kind !== 'règle non résolue');
const dev = sorted.filter((f) => f.kind === 'règle non résolue');
console.log(`\n${visible.length} problème(s) visibles par l'agent sur ${runs} parcours :\n`);
for (const f of visible) console.log(`[${f.survey}] ${f.kind} ×${f.count} (graine ${f.seed})\n    ${f.detail}`);
if (process.argv.includes('--dev')) {
  console.log(`\n${dev.length} règle(s) non résolue(s) (détail développeur) :\n`);
  for (const f of dev) console.log(`[${f.survey}] ×${f.count}  ${f.detail}`);
} else console.log(`\n(+ ${dev.length} règles non résolues ; --dev pour le détail)`);
