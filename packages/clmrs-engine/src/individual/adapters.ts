import { ageRangeDuring, last12Months } from './ageAtFacts';
import { activeRows, allRows, code, codes, num, text, type RowLike, type TreeLike } from './tree';
import type { ChemicalUse, ChildFacts, Episode, FactSource, IdentityCheck, Participation, Period, SchoolFact, Tri } from './types';

/**
 * Questionnaire adapters: they turn one questionnaire version into facts, and nothing else.
 * No rule lives here (rules are in evaluateChildProtection.ts and the rule set). One adapter per
 * (questionnaire, version): a response is always read with the version it was collected with.
 */
export type AdapterInput = {
  childTree: TreeLike;
  householdTree: TreeLike | null;
  visitDate: string;
};

export type Adapter = {
  templateKey: string;
  versions: string[];
  /** false: the questionnaire documents no activity at all (education-only): never reassuring. */
  documenteActivites: boolean;
  extract(input: AdapterInput): { children: ChildFacts[]; identite: IdentityCheck[] };
};

export const CHILD_LABOUR_TEMPLATE = 'protection-enfant-travail';
export const EDUCATION_TEMPLATE = 'protection-enfant-education';

/** Hazardous field tasks of question C6 (codes H*), as worded in the questionnaire. */
export const HAZARD_TASKS: Record<string, { libelle: string; dangereuse: boolean; limite?: 'heures' | 'charge' }> = {
  HA: { libelle: 'Défrichage', dangereuse: true },
  HB: { libelle: 'Abattage des arbres', dangereuse: true },
  HC: { libelle: 'Brûlage des parcelles', dangereuse: true },
  HD: { libelle: 'Chasse aux gibiers avec une arme', dangereuse: true },
  HE: { libelle: 'Bûcheronnage', dangereuse: true },
  HF: { libelle: 'Production de charbon de bois', dangereuse: true },
  HG: { libelle: 'Dessouchage', dangereuse: true },
  HH: { libelle: 'Trouaison', dangereuse: true },
  HI: { libelle: 'Écabossage avec une machette ou un outil tranchant', dangereuse: true },
  HJ: { libelle: 'Récolte avec une machette ou une faucille', dangereuse: true },
  HK: { libelle: 'Manipulation de produits agrochimiques', dangereuse: true },
  HL: { libelle: 'Conduite d’engins motorisés', dangereuse: true },
  HM: { libelle: 'Travail de nuit (19 h à 7 h)', dangereuse: true },
  // The option states a threshold itself; the threshold is not validated (PE06 stays unresolved).
  HN: { libelle: 'Longues heures sur des tâches non dangereuses', dangereuse: false, limite: 'heures' },
  HO: { libelle: 'Port de charges lourdes', dangereuse: false, limite: 'charge' },
};

/** Draft v6: productive tasks that are not on the hazardous list. */
export const ECONOMIC_TASKS: Record<string, string> = {
  EA: 'Aide aux champs sans outil ni produit dangereux (ramassage, transport court…)',
  EB: 'Vente ou commerce de produits',
  EC: 'Autre activité en échange d’un revenu en espèces ou en nature',
};

export const CHORES: Record<string, string> = {
  MA: 'Aller chercher de l’eau',
  MB: 'Ramasser du bois pour la cuisine',
  MC: 'Faire les courses',
  MD: 'Cuisiner',
  ME: 'Vaisselle ou ménage',
  MF: 'Laver les vêtements',
  MG: 'S’occuper des enfants',
  MH: 'S’occuper d’une personne âgée ou malade',
  MI: 'Autres tâches ménagères',
};

const SPECIAL_UNKNOWN = new Set(['9999', '9888', '9998', '8888']);

/** Link every child block to one active member of the household list (hh_roster). */
function matchMembers(
  input: AdapterInput
): Array<{ row: RowLike; member: RowLike }> & { identite?: IdentityCheck[] } {
  const out: Array<{ row: RowLike; member: RowLike }> & { identite?: IdentityCheck[] } = [];
  const identite: IdentityCheck[] = [];
  for (const row of activeRows(input.childTree, 'hh_roster')) {
    if (!input.householdTree) {
      identite.push({ memberRowId: row.rowId, motif: 'MENAGE_INDISPONIBLE', detail: 'Réponse ménage de référence introuvable.' });
      continue;
    }
    const matches = allRows(input.householdTree, 'hh_roster').filter((m) => m.rowId === row.rowId);
    if (matches.length === 0) {
      identite.push({ memberRowId: row.rowId, motif: 'MEMBRE_ABSENT_DU_MENAGE', detail: 'La personne ne figure pas dans la liste du ménage.' });
    } else if (matches.length > 1) {
      identite.push({ memberRowId: row.rowId, motif: 'CORRESPONDANCE_AMBIGUE', detail: 'Plusieurs membres du ménage portent la même référence.' });
    } else if (matches[0]!.activity?.active === false) {
      identite.push({ memberRowId: row.rowId, motif: 'MEMBRE_INACTIF', detail: 'Le membre a été retiré de la liste du ménage.' });
    } else {
      out.push({ row, member: matches[0]! });
    }
  }
  out.identite = identite;
  return out;
}

function episode(
  base: Omit<Episode, 'enCours' | 'produits' | 'dangerActuel' | 'heuresSemaine' | 'chargeKg' | 'limiteDeclaree'> &
    Partial<Pick<Episode, 'enCours' | 'produits' | 'dangerActuel' | 'heuresSemaine' | 'chargeKg' | 'limiteDeclaree'>>
): Episode {
  return { enCours: 'INCONNU', produits: [], dangerActuel: false, heuresSemaine: null, chargeKg: null, limiteDeclaree: null, ...base };
}

// ── Version 5 (published) ────────────────────────────────────────────────────────────────
const V5_NOT_COLLECTED = [
  'observation_agent',
  'exposition_sans_tache',
  'date_et_poursuite_de_l_activite',
  'usage_des_produits',
  'horaires_comparables',
  'contrainte',
  'accord_de_l_enfant',
];

function childLabourV5(input: AdapterInput): { children: ChildFacts[]; identite: IdentityCheck[] } {
  const matched = matchMembers(input);
  const period = last12Months(input.visitDate);
  const children = matched.map(({ row, member }): ChildFacts => {
    const ageAVisite = num(member, 'age');
    const age = ageRangeDuring(ageAVisite, input.visitDate, period);
    const source: FactSource = 'declaration_enfant';
    const work = codes(row, 'cl_work_12m');
    const episodes: Episode[] = [];
    for (const c of work) {
      const task = HAZARD_TASKS[c];
      if (task) {
        episodes.push(
          episode({
            memberRowId: row.rowId, activite: c, libelle: task.libelle, participation: 'tache_realisee', source,
            periode: period, ageAuxFaits: age, questionRef: 'cl_work_12m', dangereuse: task.dangereuse,
            economique: true, limiteDeclaree: task.limite ?? null,
          })
        );
      } else if (CHORES[c]) {
        episodes.push(
          episode({
            memberRowId: row.rowId, activite: c, libelle: CHORES[c]!, participation: 'tache_realisee', source,
            periode: period, ageAuxFaits: age, questionRef: 'cl_work_12m', dangereuse: false, economique: false,
          })
        );
      }
    }
    const hurt = injuryEpisode(row, period, age, source);
    if (hurt) episodes.push(hurt);

    const ecole = schoolFactsV5(row, work, source);

    const anyAnswer = Object.keys(row.answers).some((k) => k.startsWith('cl_') && row.answers[k]?.activity?.active !== false);
    const rawWork = row.answers['cl_work_12m'];
    return {
      memberRowId: row.rowId,
      enfantId: member.rowId,
      ageAVisite,
      entretien: anyAnswer ? 'mene' : 'inconnu',
      activitesRenseignees: work.length > 0 ? (work.every((c) => SPECIAL_UNKNOWN.has(c)) ? 'refuse' : 'oui') : rawWork ? 'inconnu' : 'indisponible',
      aucuneActiviteDeclaree: work.includes('none'),
      observation: 'indisponible',
      episodes,
      ecole,
      contrainte: 'indisponible',
      contrainteRef: null,
      nonCollecte: [...V5_NOT_COLLECTED],
    };
  });
  return { children, identite: matched.identite ?? [] };
}

function injuryEpisode(row: RowLike, period: Period, age: Episode['ageAuxFaits'], source: FactSource): Episode | null {
  const injury = code(row, 'cl_injury_times');
  if (!injury || !['1', '2', '3'].includes(injury)) return null;
  return episode({
    memberRowId: row.rowId, activite: 'BLESSURE', libelle: 'Blessure lors d’un travail agricole', participation: 'tache_realisee',
    source, periode: period, ageAuxFaits: age, questionRef: 'cl_injury_times', dangereuse: true, economique: true,
  });
}

/** School facts of the v5 questions B1, B4 and F4 (kept unchanged in the v6 draft). */
function schoolFactsV5(row: RowLike, work: string[], source: FactSource): SchoolFact[] {
    const ecole: SchoolFact[] = [];
    const affected = code(row, 'cl_school_affected');
    const fieldWork = work.some((c) => c in HAZARD_TASKS);
    if (affected === '1') {
      ecole.push({ memberRowId: row.rowId, empecheParActivite: 'VRAI', difficulteSansLien: false, questionRef: 'cl_school_affected', source, detail: 'Le travail aux champs a affecté la scolarité ou l’apprentissage (12 derniers mois).' });
    } else if (fieldWork) {
      ecole.push({
        memberRowId: row.rowId, empecheParActivite: affected === '0' ? 'FAUX' : 'INCONNU', difficulteSansLien: false,
        questionRef: 'cl_school_affected', source, detail: affected === '0' ? 'Pas d’effet déclaré sur l’école.' : 'Effet sur l’école non renseigné.',
      });
    }
    const missedWhy = codes(row, 'cl_missed_why');
    if (code(row, 'cl_missed') === '1') {
      const byWork = missedWhy.some((c) => c === '2' || c === '3');
      ecole.push({
        memberRowId: row.rowId, empecheParActivite: byWork ? 'VRAI' : 'FAUX', difficulteSansLien: !byWork,
        questionRef: 'cl_missed_why', source,
        detail: byWork ? 'Cours manqués pour aider aux champs ou aux tâches ménagères.' : 'Cours manqués pour une autre raison (maladie, transport…).',
      });
    }
    if (code(row, 'cl_school_now') === '0') {
      const why = codes(row, 'cl_noschool_why');
      const byWork = why.some((c) => c === '7' || c === '8');
      ecole.push({
        memberRowId: row.rowId, empecheParActivite: byWork ? 'VRAI' : 'FAUX', difficulteSansLien: !byWork,
        questionRef: 'cl_noschool_why', source,
        detail: byWork ? 'Pas inscrit(e) à l’école pour aider aux activités agricoles ou ménagères.' : 'Pas inscrit(e) à l’école cette année.',
      });
    }
    return ecole;
}

// ── Draft v6 (not published) ─────────────────────────────────────────────────────────────
const ROLE: Record<string, Participation> = { T: 'tache_realisee', P: 'presence', X: 'exposition' };
const CHEM: Record<string, ChemicalUse> = { MEL: 'melange', EPA: 'epandage', NET: 'nettoyage', PRO: 'proximite' };

function tri(v: string | null): Tri {
  return v === '1' ? 'VRAI' : v === '0' ? 'FAUX' : 'INCONNU';
}

function minutes(hhmm: string | null): number | null {
  const m = /^(\d{1,2}):(\d{2})$/.exec(hhmm ?? '');
  if (!m) return null;
  const v = Number(m[1]) * 60 + Number(m[2]);
  return v >= 0 && v < 24 * 60 ? v : null;
}

/**
 * Weekly hours from the « last week » rows (one per day, start, end, pause). A day ending after
 * midnight wraps; an unknown time makes the week not comparable (null), never zero.
 */
export function weeklyHours(rows: RowLike[]): number | null {
  if (rows.length === 0) return null;
  let total = 0;
  for (const day of rows) {
    const start = minutes(text(day, 'pe_day_start'));
    const end = minutes(text(day, 'pe_day_end'));
    const pause = num(day, 'pe_day_pause') ?? 0;
    if (start == null || end == null) return null;
    const span = end > start ? end - start : end + 24 * 60 - start;
    total += Math.max(0, span - pause);
  }
  return Math.round((total / 60) * 10) / 10;
}

function periodFor(row: RowLike, visitDate: string): Period {
  const last = text(row, 'pe_last_date');
  const t = last && !Number.isNaN(Date.parse(last)) ? new Date(Date.parse(last)).toISOString() : null;
  return t && t <= visitDate ? { debut: t, fin: t } : last12Months(visitDate);
}

function labelOf(c: string): { libelle: string; dangereuse: boolean; economique: boolean; limite?: 'heures' | 'charge' } | null {
  if (HAZARD_TASKS[c]) return { ...HAZARD_TASKS[c]!, economique: true };
  if (ECONOMIC_TASKS[c]) return { libelle: ECONOMIC_TASKS[c]!, dangereuse: false, economique: true };
  if (CHORES[c]) return { libelle: CHORES[c]!, dangereuse: false, economique: false };
  return null;
}

function childLabourV6(input: AdapterInput): { children: ChildFacts[]; identite: IdentityCheck[] } {
  const matched = matchMembers(input);
  const children = matched.map(({ row, member }): ChildFacts => {
    const ageAVisite = num(member, 'age');
    const assent = code(row, 'pe_assent');
    const entretien = assent === '1' ? 'mene' : assent === '0' ? 'refuse' : assent === '2' ? 'arrete' : 'inconnu';
    const source: FactSource = code(row, 'pe_respondent') === '2' ? 'declaration_adulte' : 'declaration_enfant';
    const declared = codes(row, 'cl_work_12m');
    const episodes: Episode[] = [];
    const ecole: SchoolFact[] = schoolFactsV5(row, declared, source);
    const hurt = injuryEpisode(row, last12Months(input.visitDate), ageRangeDuring(ageAVisite, input.visitDate, last12Months(input.visitDate)), source);
    if (hurt) episodes.push(hurt);

    for (const actRow of activeRows(row, 'pe_act_roster')) {
      const info = labelOf(actRow.rowId);
      if (!info) continue;
      const periode = periodFor(actRow, input.visitDate);
      const role = code(actRow, 'pe_role');
      const produits = codes(actRow, 'pe_chem_use').map((c) => CHEM[c]).filter((c): c is ChemicalUse => !!c);
      const hours = weeklyHours(activeRows(actRow, 'pe_day_roster'));
      episodes.push(
        episode({
          memberRowId: row.rowId, activite: actRow.rowId, libelle: info.libelle, participation: role ? ROLE[role] ?? 'inconnue' : 'inconnue',
          source, periode, ageAuxFaits: ageRangeDuring(ageAVisite, input.visitDate, periode), questionRef: 'pe_act_roster',
          dangereuse: info.dangereuse || produits.some((p) => p !== 'proximite') || (produits.includes('proximite') && role === 'X'),
          economique: info.economique, enCours: tri(code(actRow, 'pe_ongoing')), produits,
          heuresSemaine: hours, chargeKg: num(actRow, 'pe_load_kg'), limiteDeclaree: info.limite ?? null,
        })
      );
      const impact = codes(actRow, 'pe_impact');
      if (impact.length) {
        const prevented = impact.filter((c) => ['CLASSE', 'DEVOIRS', 'EXAMEN', 'REPOS'].includes(c));
        ecole.push({
          memberRowId: row.rowId,
          empecheParActivite: prevented.length ? 'VRAI' : impact.includes('none') ? 'FAUX' : 'INCONNU',
          difficulteSansLien: false, questionRef: 'pe_impact', source,
          detail: prevented.length ? `${info.libelle} : a empêché ${prevented.map((p) => IMPACT[p]).join(', ')}.` : `${info.libelle} : pas d’effet déclaré sur l’école ou le repos.`,
        });
      } else if (info.economique) {
        ecole.push({ memberRowId: row.rowId, empecheParActivite: 'INCONNU', difficulteSansLien: false, questionRef: 'pe_impact', source, detail: `${info.libelle} : effet sur l’école non renseigné.` });
      }
    }

    // Agent observation: its own branch, always reachable, even after a declared « none ».
    const obs = code(row, 'pe_obs');
    const obsDate = text(row, 'pe_obs_date');
    const obsAt = obsDate && !Number.isNaN(Date.parse(obsDate)) ? new Date(Date.parse(obsDate)).toISOString() : input.visitDate;
    const obsPeriod: Period = { debut: obsAt, fin: obsAt };
    const obsAge = ageRangeDuring(ageAVisite, input.visitDate, obsPeriod);
    const dangerNow = code(row, 'pe_obs_danger_now') === '1';
    if (obs === '1') {
      const obsRole = ROLE[code(row, 'pe_obs_role') ?? ''] ?? 'inconnue';
      for (const c of codes(row, 'pe_obs_acts')) {
        const info = labelOf(c);
        if (!info) continue;
        episodes.push(
          episode({
            memberRowId: row.rowId, activite: c, libelle: info.libelle, participation: obsRole, source: 'observation_agent',
            periode: obsPeriod, ageAuxFaits: obsAge, questionRef: 'pe_obs_acts', dangereuse: info.dangereuse, economique: info.economique,
            enCours: 'VRAI', dangerActuel: dangerNow,
          })
        );
      }
      if (dangerNow && !codes(row, 'pe_obs_acts').length) {
        episodes.push(
          episode({
            memberRowId: row.rowId, activite: 'DANGER', libelle: 'Danger grave constaté par l’agent', participation: obsRole,
            source: 'observation_agent', periode: obsPeriod, ageAuxFaits: obsAge, questionRef: 'pe_obs_danger_now',
            dangereuse: true, economique: false, enCours: 'VRAI', dangerActuel: true,
          })
        );
      }
    }

    const safe = code(row, 'pe_safe') === '1';
    const coercion = code(row, 'pe_coercion');
    const answered = declared.length > 0;
    return {
      memberRowId: row.rowId,
      enfantId: member.rowId,
      ageAVisite,
      entretien,
      activitesRenseignees: answered ? (declared.every((c) => SPECIAL_UNKNOWN.has(c)) ? 'refuse' : 'oui') : entretien === 'mene' ? 'inconnu' : 'indisponible',
      aucuneActiviteDeclaree: declared.includes('none'),
      observation: obs === '1' ? 'constat' : obs === '0' ? 'constat_negatif' : obs === '2' ? 'non_observe' : 'indisponible',
      episodes,
      ecole,
      contrainte: !safe ? 'indisponible' : coercion === '1' ? 'VRAI' : coercion === '0' ? 'FAUX' : 'INCONNU',
      contrainteRef: safe ? 'pe_coercion' : null,
      nonCollecte: [],
    };
  });
  return { children, identite: matched.identite ?? [] };
}

const IMPACT: Record<string, string> = { CLASSE: 'd’aller en classe', DEVOIRS: 'de faire ses devoirs', EXAMEN: 'de passer un examen', REPOS: 'de se reposer' };

// ── Education-only questionnaire (retired) ───────────────────────────────────────────────
export const EDUCATION_ONLY_KEYS = ['read', 'school_ever', 'edu', 'school_now', 'edu_attain'];

function educationOnly(input: AdapterInput): { children: ChildFacts[]; identite: IdentityCheck[] } {
  const matched = matchMembers(input);
  return {
    identite: matched.identite ?? [],
    children: matched.map(({ row, member }) => ({
      memberRowId: row.rowId,
      enfantId: member.rowId,
      ageAVisite: num(member, 'age'),
      entretien: 'mene' as const,
      activitesRenseignees: 'indisponible' as const,
      aucuneActiviteDeclaree: false,
      observation: 'indisponible' as const,
      episodes: [],
      ecole: [],
      contrainte: 'indisponible' as const,
      contrainteRef: null,
      nonCollecte: ['activites', 'taches_dangereuses', 'exposition', 'horaires', 'effet_sur_l_ecole', 'contrainte', 'observation_agent'],
    })),
  };
}

export const ADAPTERS: Adapter[] = [
  { templateKey: CHILD_LABOUR_TEMPLATE, versions: ['5'], documenteActivites: true, extract: childLabourV5 },
  { templateKey: CHILD_LABOUR_TEMPLATE, versions: ['6-draft'], documenteActivites: true, extract: childLabourV6 },
  { templateKey: EDUCATION_TEMPLATE, versions: ['1', '2', '3', '4', '5', '6'], documenteActivites: false, extract: educationOnly },
];

export function adapterFor(templateKey: string, version: string): Adapter | null {
  return ADAPTERS.find((a) => a.templateKey === templateKey && a.versions.includes(version)) ?? null;
}
