import { adapterFor } from './adapters';
import { ageRangeDuring, last12Months, underAge } from './ageAtFacts';
import { activeRows, code, codes, type TreeLike } from './tree';
import type {
  ChildEvaluation,
  ChildFacts,
  Completeness,
  HouseholdSignal,
  ProtectionPriority,
  Reason,
  RuleCode,
  RuleSet,
  VisitEvaluation,
  WorkResult,
} from './types';

export const PROTECTION_ENGINE_VERSION = '2.0.0';

const PRIORITY_RANK: Record<ProtectionPriority, number> = { AUCUNE: 0, SOUTIEN_SCOLAIRE: 1, ELEVEE: 2, IMMEDIATE: 3 };

function urgencyOf(rules: RuleSet, code: RuleCode): ProtectionPriority {
  return rules.regles.find((r) => r.code === code)?.urgence ?? 'ELEVEE';
}

/** Non-cryptographic but stable 2×32-bit FNV-1a, enough to deduplicate identical submissions. */
export function stableHash(value: unknown): string {
  const raw = JSON.stringify(value, Object.keys(flatKeys(value)).sort());
  let a = 0x811c9dc5;
  let b = 0x01000193 ^ raw.length;
  for (let i = 0; i < raw.length; i++) {
    const c = raw.charCodeAt(i);
    a = Math.imul(a ^ c, 0x01000193) >>> 0;
    b = Math.imul(b ^ c, 0x5bd1e995) >>> 0;
  }
  return `pe-${a.toString(16).padStart(8, '0')}${b.toString(16).padStart(8, '0')}`;
}

function flatKeys(value: unknown, acc: Record<string, true> = {}): Record<string, true> {
  if (Array.isArray(value)) value.forEach((v) => flatKeys(v, acc));
  else if (value && typeof value === 'object') {
    for (const [k, v] of Object.entries(value)) {
      acc[k] = true;
      flatKeys(v, acc);
    }
  }
  return acc;
}

function ageText(r: Reason['ageAuxFaits']): string {
  if (!r) return 'âge inconnu';
  return r.min === r.max ? `${r.min} ans` : `entre ${r.min} et ${r.max} ans`;
}

/** « à 12 ans », « entre 11 et 12 ans », « âge inconnu »: to follow a comma. */
function atAge(r: Reason['ageAuxFaits']): string {
  return r && r.min === r.max ? `à ${r.min} ans` : ageText(r);
}

/**
 * Evaluates one child on the facts that concern them. Every rule is evaluated; every reason is
 * kept with its source and age at the time; the highest urgency wins (no points, no average).
 */
export function evaluateChild(
  child: ChildFacts,
  rules: RuleSet,
  ctx: { responseId: string; responseRevision: number; templateKey: string; templateVersion: string; visitDate: string; contexte?: string[] }
): ChildEvaluation {
  const motifs: Reason[] = [];
  const unresolved = new Set<string>();
  const contradictions: string[] = [];
  const contexte = [...(ctx.contexte ?? [])];
  const adult = rules.ageMajorite;
  const add = (r: Omit<Reason, 'urgence'>) => motifs.push({ ...r, urgence: urgencyOf(rules, r.regle) });

  for (const e of child.episodes) {
    const minor = underAge(e.ageAuxFaits, adult);
    if (minor === 'FAUX') continue; // adult for the whole period: outside the child scope.
    const base = { source: e.source, questionRef: e.questionRef, ageAuxFaits: e.ageAuxFaits, periode: e.periode, participation: e.participation, activite: e.activite };

    if (e.dangerActuel) {
      add({ ...base, regle: 'PE01', statut: 'ETABLI', fait: `${e.libelle} : danger grave constaté en cours par l’agent (${ageText(e.ageAuxFaits)})` });
    }

    if (e.dangereuse) {
      const how =
        e.participation === 'tache_realisee'
          ? e.produits.length
            ? `Tâche réalisée : ${e.libelle} (${e.produits.join(', ')})`
            : `Tâche réalisée : ${e.libelle}`
          : e.participation === 'exposition'
            ? `Exposition à : ${e.libelle}`
            : e.participation === 'presence'
              ? `Présence pendant : ${e.libelle}`
              : `${e.libelle} : participation à préciser`;
      if (e.participation === 'presence' && !e.produits.length) {
        contexte.push(`PE08 · présence seule relevée pendant « ${e.libelle} » : pas un signal de travail.`);
      } else if (minor === 'VRAI') {
        add({ ...base, regle: 'PE02', statut: e.participation === 'inconnue' ? 'INCERTAIN' : 'ETABLI', fait: `${how}, ${atAge(e.ageAuxFaits)}` });
      } else {
        add({ ...base, regle: 'PE09', statut: 'ETABLI', fait: `${how} ; âge aux faits à vérifier (${ageText(e.ageAuxFaits)})` });
      }
      if (e.participation === 'inconnue') unresolved.add(`participation.${e.activite}`);
    }

    if (e.economique && e.participation === 'tache_realisee') {
      const under14 = underAge(e.ageAuxFaits, rules.ageMinimumEmploi);
      if (under14 !== 'FAUX') {
        add({
          ...base,
          regle: 'PE04',
          statut: under14 === 'VRAI' ? 'ETABLI' : 'INCERTAIN',
          fait: `${e.libelle}, ${atAge(e.ageAuxFaits)} (âge minimum : ${rules.ageMinimumEmploi} ans)`,
        });
        if (under14 === 'INCONNU') unresolved.add(`PE04.age.${e.activite}`);
      }
    } else if (e.economique && e.participation === 'inconnue') {
      unresolved.add(`participation.${e.activite}`);
    }

    // PE06 never invents a limit: without a validated limit the check stays unresolved.
    const hoursLimit = rules.limites.heuresSemaineParAge;
    if (e.limiteDeclaree === 'heures' || e.heuresSemaine != null) {
      const max = e.ageAuxFaits && hoursLimit ? hoursLimit[String(e.ageAuxFaits.max)] : undefined;
      if (max != null && e.heuresSemaine != null) {
        if (e.heuresSemaine > max) add({ ...base, regle: 'PE06', statut: 'ETABLI', fait: `${e.heuresSemaine} h par semaine (limite validée : ${max} h)` });
      } else {
        unresolved.add('PE06.heures');
      }
    }
    // Productive work with no comparable hours (v6 asks them day by day): hours to check.
    if (e.economique && e.participation === 'tache_realisee' && e.heuresSemaine == null && child.nonCollecte.length === 0) {
      unresolved.add('PE06.heures');
    }
    if (e.participation === 'presence' && !e.dangereuse) {
      contexte.push(`PE08 · présence seule relevée pendant « ${e.libelle} » : pas un signal de travail.`);
    }
    if (e.limiteDeclaree === 'charge' || e.chargeKg != null) unresolved.add('PE06.charge');
    if (e.source !== 'observation_agent' && e.dangereuse && e.enCours === 'INCONNU' && child.nonCollecte.length === 0) {
      unresolved.add(`poursuite.${e.activite}`);
    }
  }

  // A declared « none » never hides the observation branch.
  if (child.aucuneActiviteDeclaree) {
    const seen = child.episodes.filter((e) => e.source === 'observation_agent' && e.participation !== 'presence');
    if (seen.length) contradictions.push('Déclaration « aucune activité » contredite par l’observation de l’agent.');
  }

  // The school impact is asked about the activities of the last 12 months: the age is bounded over them.
  const year = last12Months(ctx.visitDate);
  for (const s of child.ecole) {
    if (s.empecheParActivite === 'VRAI') {
      add({ regle: 'PE05', statut: 'ETABLI', source: s.source, questionRef: s.questionRef, ageAuxFaits: ageRangeDuring(child.ageAVisite, ctx.visitDate, year), periode: year, fait: s.detail, participation: null, activite: null });
    } else if (s.empecheParActivite === 'INCONNU') {
      unresolved.add(`PE05.${s.questionRef}`);
    }
    if (s.difficulteSansLien) {
      add({ regle: 'PE07', statut: 'ETABLI', source: s.source, questionRef: s.questionRef, ageAuxFaits: null, periode: null, fait: s.detail, participation: null, activite: null });
    }
  }

  if (child.contrainte === 'VRAI') {
    add({ regle: 'PE03', statut: 'ETABLI', source: 'declaration_enfant', questionRef: child.contrainteRef ?? 'pe_coercion', ageAuxFaits: null, periode: null, fait: 'Contrainte, menace ou dette liée au travail déclarée', participation: null, activite: null });
  } else if (child.contrainte === 'INCONNU') {
    unresolved.add('PE03.contrainte');
  }

  if (child.activitesRenseignees !== 'oui') unresolved.add(`activites.${child.activitesRenseignees}`);
  for (const n of child.nonCollecte) unresolved.add(`non_collecte.${n}`);
  if (child.observation === 'indisponible' && child.nonCollecte.length === 0) unresolved.add('observation.non_renseignee');

  // Rules waiting for a parameter that this child's facts need keep the evaluation open.
  for (const r of rules.regles) {
    if (r.etat === 'EN_ATTENTE' && [...unresolved].some((u) => u.startsWith(`${r.code}.`))) {
      for (const p of r.parametresManquants) unresolved.add(`${r.code}.parametre.${p}`);
    }
  }

  const priority = motifs.reduce<ProtectionPriority>((p, m) => (PRIORITY_RANK[m.urgence] > PRIORITY_RANK[p] ? m.urgence : p), 'AUCUNE');
  const established = (codes: RuleCode[]) => motifs.some((m) => m.statut === 'ETABLI' && codes.includes(m.regle));
  const concerningActivity = established(['PE03', 'PE04', 'PE05', 'PE06']);
  const hazardousTask = motifs.some((m) => ['PE01', 'PE02', 'PE09'].includes(m.regle) && m.statut === 'ETABLI' && m.participation === 'tache_realisee');
  const exposureOnly = motifs.some((m) => ['PE01', 'PE02', 'PE09'].includes(m.regle) && m.participation !== 'tache_realisee');

  let completude: Completeness;
  let resultat: WorkResult;
  if (child.entretien === 'refuse' || child.entretien === 'arrete') {
    // The interview stopped: nothing is concluded about work. An agent observation of a grave
    // danger (PE01) still raises the protection priority.
    completude = 'NON_EVALUE';
    resultat = 'NON_EVALUE';
  } else {
    completude =
      child.activitesRenseignees === 'indisponible' || child.activitesRenseignees === 'inconnu' || child.activitesRenseignees === 'refuse'
        ? 'NON_EVALUABLE'
        : unresolved.size > 0
          ? 'PARTIEL'
          : 'COMPLET';
    if (concerningActivity || hazardousTask) resultat = 'INDICES_A_VERIFIER';
    else if (exposureOnly || unresolved.size > 0 || contradictions.length > 0 || motifs.some((m) => m.statut === 'INCERTAIN') || completude !== 'COMPLET')
      resultat = 'INDETERMINE';
    else resultat = 'AUCUN_INDICE_RELEVE';
  }

  const action =
    priority === 'IMMEDIATE'
      ? 'Appliquer sans délai la procédure de protection approuvée et informer le référent protection.'
      : resultat === 'INDICES_A_VERIFIER' && hazardousTask
        ? 'Vérifier si la tâche se poursuit et organiser un suivi sécurisé.'
        : resultat === 'INDICES_A_VERIFIER'
          ? 'Vérifier la situation de l’enfant lors d’une visite de suivi et qualifier le signal.'
          : exposureOnly
            ? 'Organiser une visite de protection : exposition à un danger, participation à préciser.'
            : resultat === 'NON_EVALUE'
              ? 'Entretien non mené : aucune conclusion. Proposer un nouvel entretien si les conditions le permettent.'
              : priority === 'SOUTIEN_SCOLAIRE'
                ? 'Orienter vers un soutien scolaire (sans lien établi avec un travail).'
                : resultat === 'INDETERMINE'
                  ? 'Compléter les informations manquantes lors d’une prochaine visite.'
                  : 'Aucune action requise par cette visite. Le dossier n’est pas clôturé pour autant.';

  const inputHash = stableHash({
    responseId: ctx.responseId,
    responseRevision: ctx.responseRevision,
    memberRowId: child.memberRowId,
    ruleSet: rules.version,
    engine: PROTECTION_ENGINE_VERSION,
    child,
    visitDate: ctx.visitDate,
  });

  return {
    memberRowId: child.memberRowId,
    enfantId: child.enfantId,
    ageAVisite: child.ageAVisite,
    responseId: ctx.responseId,
    responseRevision: ctx.responseRevision,
    templateKey: ctx.templateKey,
    templateVersion: ctx.templateVersion,
    ruleSetVersion: rules.version,
    engineVersion: PROTECTION_ENGINE_VERSION,
    resultatTravail: resultat,
    prioriteProtection: priority,
    completude,
    motifs,
    controlesNonResolus: [...unresolved].sort(),
    contradictions,
    contexte,
    action,
    qualificationHumaine: null,
    inputHash,
  };
}

/** Household-level signals: kept on the household, never copied onto a child. */
export function householdSignals(household: TreeLike | null): HouseholdSignal[] {
  if (!household) return [];
  const out: HouseholdSignal[] = [];
  for (const row of activeRows(household, 'shock_roster')) {
    const coping = codes(row, 'coping');
    if (coping.includes('008')) out.push({ code: 'CHOC_TRAVAIL_ENFANT', questionRef: 'coping', portee: 'menage' });
    if (coping.includes('009')) out.push({ code: 'CHOC_DESCOLARISATION', questionRef: 'coping', portee: 'menage' });
  }
  if (code(household, 'pov_school') === '0001') out.push({ code: 'DIFFICULTE_FRAIS_SCOLAIRES', questionRef: 'pov_school', portee: 'menage' });
  if (code(household, 'pov_schoolsupp') === '0001') out.push({ code: 'DIFFICULTE_FOURNITURES', questionRef: 'pov_schoolsupp', portee: 'menage' });
  return out;
}

/**
 * famlab_chem (annual survey) names members who applied chemical inputs. It may suggest an
 * authorised verification question for that member, never a reason: it does not prove use.
 */
function agriculturalHints(agricultural: TreeLike | null, memberRowId: string): string[] {
  if (!agricultural) return [];
  return codes(agricultural, 'famlab_chem').includes(memberRowId)
    ? ['Enquête annuelle : ce membre figure parmi ceux qui ont appliqué des intrants chimiques. Indice à vérifier, pas une preuve.']
    : [];
}

export type VisitInput = {
  templateKey: string;
  templateVersion: string;
  responseId: string;
  responseRevision: number;
  visitDate: string;
  childTree: TreeLike;
  householdTree: TreeLike | null;
  /** Same household, same campaign; used only for context hints. */
  agriculturalTree?: TreeLike | null;
  ruleSet: RuleSet;
};

export function evaluateVisit(input: VisitInput): VisitEvaluation {
  const head = {
    responseId: input.responseId,
    responseRevision: input.responseRevision,
    templateKey: input.templateKey,
    templateVersion: input.templateVersion,
    ruleSetVersion: input.ruleSet.version,
    engineVersion: PROTECTION_ENGINE_VERSION,
  };
  const adapter = adapterFor(input.templateKey, input.templateVersion);
  if (!adapter) {
    return {
      ...head,
      diagnostic: { evaluable: false, message: 'Questionnaire non pris en charge par la protection de l’enfant : aucune évaluation.', faitsManquants: [] },
      enfants: [],
      signauxMenage: [],
      verificationsIdentite: [],
      factsSnapshot: { visitDate: input.visitDate, children: [] },
    };
  }
  const { children, identite } = adapter.extract({ childTree: input.childTree, householdTree: input.householdTree, visitDate: input.visitDate });
  const enfants = children.map((c) =>
    evaluateChild(c, input.ruleSet, { ...head, visitDate: input.visitDate, contexte: agriculturalHints(input.agriculturalTree ?? null, c.memberRowId) })
  );
  return {
    ...head,
    diagnostic: adapter.documenteActivites
      ? { evaluable: true, message: null, faitsManquants: [] }
      : {
          evaluable: false,
          message: 'Données insuffisantes pour évaluer le travail des enfants.',
          faitsManquants: ['activités des 12 derniers mois', 'tâches dangereuses', 'exposition', 'horaires', 'effet sur l’école ou le repos', 'observation de l’agent'],
        },
    enfants,
    signauxMenage: householdSignals(input.householdTree),
    verificationsIdentite: identite,
    factsSnapshot: { visitDate: input.visitDate, children },
  };
}
