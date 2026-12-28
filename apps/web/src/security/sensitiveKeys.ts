import type { QuestionnaireDefinitionSnapshot, SectionDefinition } from '@appsurvey/shared';
import type { PortalProfile } from '../domain/types';

/**
 * Sensitive data categories. The server (migration 020, web_mask_payload) removes them before a
 * response leaves the database; this file is the reference list and the demo-mode copy.
 * A unit test checks that the SQL seed of web_sensitive_keys matches sensitiveKeyList().
 */
export type SensitiveCategory = 'enfant' | 'revenu' | 'identite' | 'gps' | 'photo' | 'signature';

export const CATEGORY_LABELS: Record<SensitiveCategory, string> = {
  enfant: 'données des enfants',
  revenu: 'revenus et montants versés',
  identite: 'noms de personnes',
  gps: 'coordonnées précises',
  photo: 'photos',
  signature: 'signatures',
};

/** Questionnaires about children: their whole content is child data. */
export const CHILD_QUESTIONNAIRES = ['protection-enfant-travail', 'protection-enfant-education'] as const;

/** Rosters whose rows are children (row name = child's first name). */
export const CHILD_ROSTERS = ['hh_roster'] as const;

/** Rosters whose row names are other people (workers). */
export const NAMED_ROSTERS = ['worker_roster'] as const;

const NAMED_KEYS: Record<string, SensitiveCategory> = {
  // children
  hhlist: 'enfant',
  // incomes and amounts paid to people
  tree_rev: 'revenu',
  hunting_rev: 'revenu',
  min_inc: 'revenu',
  worker_cash: 'revenu',
  worker_inkind: 'revenu',
  worker_othvalue: 'revenu',
  // names of other people
  worker_list: 'identite',
};

const TYPE_CATEGORY: Record<string, SensitiveCategory> = {
  photo: 'photo',
  geopoint: 'gps',
  geotrace: 'gps',
  geoshape: 'gps',
};

/** Category of each sensitive answer key: named keys plus every photo and GPS question of the snapshots. */
export function sensitiveKeyList(snapshots: QuestionnaireDefinitionSnapshot[]): Array<{ key: string; category: SensitiveCategory }> {
  const out = new Map<string, SensitiveCategory>(Object.entries(NAMED_KEYS));
  const walk = (sections: SectionDefinition[]) => {
    for (const section of sections) {
      for (const question of section.questions) {
        const category = TYPE_CATEGORY[question.type];
        if (category && !out.has(question.stableKey)) out.set(question.stableKey, category);
      }
      if (section.sections) walk(section.sections);
    }
  };
  for (const snapshot of snapshots) walk(snapshot.sections);
  return [...out.entries()].map(([key, category]) => ({ key, category })).sort((a, b) => a.key.localeCompare(b.key));
}

/** Every row of the server table web_sensitive_keys (migration 020), in the same order. */
export function sensitiveEntries(
  snapshots: QuestionnaireDefinitionSnapshot[]
): Array<{ kind: 'answer' | 'roster' | 'questionnaire'; key: string; category: SensitiveCategory }> {
  return [
    ...sensitiveKeyList(snapshots).map((e) => ({ kind: 'answer' as const, ...e })),
    ...CHILD_ROSTERS.map((key) => ({ kind: 'roster' as const, key, category: 'enfant' as const })),
    ...NAMED_ROSTERS.map((key) => ({ kind: 'roster' as const, key, category: 'identite' as const })),
    ...CHILD_QUESTIONNAIRES.map((key) => ({ kind: 'questionnaire' as const, key, category: 'enfant' as const })),
  ].sort((a, b) => a.kind.localeCompare(b.kind) || a.key.localeCompare(b.key));
}

/** What each portal profile may read. Photos and signatures are never shown in the portal. */
export const ALLOWED_CATEGORIES: Record<PortalProfile, ReadonlySet<SensitiveCategory>> = {
  admin: new Set<SensitiveCategory>(['enfant', 'revenu', 'identite', 'gps']),
  durabilite: new Set<SensitiveCategory>(['enfant', 'revenu', 'identite']),
  protection: new Set<SensitiveCategory>(['enfant', 'revenu', 'identite']),
  utilisateur: new Set<SensitiveCategory>(['enfant', 'revenu', 'identite', 'gps']),
  agent: new Set<SensitiveCategory>(['identite']),
  auditeur: new Set<SensitiveCategory>(),
};

export function mayRead(profile: PortalProfile, category: SensitiveCategory): boolean {
  return ALLOWED_CATEGORIES[profile].has(category);
}

/** Planter names in lists: everyone but the auditor. CNI and phone numbers are never sent. */
export function mayReadPlanterName(profile: PortalProfile): boolean {
  return profile !== 'auditeur';
}

/** Downloads: surveys and planters. « Utilisateur » reads on screen only. */
export function mayExport(profile: PortalProfile): boolean {
  return profile === 'admin' || profile === 'durabilite' || profile === 'auditeur';
}

/** Works on the child protection files (migration 024): administrator, Durabilité et traçabilité, Référent protection. */
export function mayProtect(profile: PortalProfile): boolean {
  return profile === 'admin' || profile === 'durabilite' || profile === 'protection';
}

/** Opens the child protection area; « Utilisateur » reads it and changes nothing (migration 031). */
export function mayReadProtection(profile: PortalProfile): boolean {
  return mayProtect(profile) || profile === 'utilisateur';
}

/** The Référent protection opens nothing but the protection area; the server enforces the same. */
export function protectionOnly(profile: PortalProfile): boolean {
  return profile === 'protection';
}

/** Planters and mapped plots, read-only (migrations 027, 028 and 031). */
export function mayReadField(profile: PortalProfile): boolean {
  return profile === 'admin' || profile === 'durabilite' || profile === 'utilisateur';
}

/** Surveys received and their detail, list of the accounts; « Utilisateur » changes nothing there (migration 031). */
export function mayReadSurveysAndAccounts(profile: PortalProfile): boolean {
  return profile === 'admin' || profile === 'utilisateur';
}

/** Changes to accounts, and campaigns, sites, settings, activity log and reports: administrator only. */
export function mayAdminister(profile: PortalProfile): boolean {
  return profile === 'admin';
}
