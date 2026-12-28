import type { UserRole } from '@appsurvey/shared';

/** Accounts that can be given a case to follow (server: web_require_protection, migration 024). */
export const CASE_ROLES = ['RESPONSABLE_DURABILITE', 'REFERENT_PROTECTION', 'ADMIN'] as const satisfies readonly UserRole[];
export const followsCases = (role: string | null | undefined): boolean => (CASE_ROLES as readonly string[]).includes(role ?? '');
