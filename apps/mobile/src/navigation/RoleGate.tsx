import React from 'react';
import { Redirect } from 'expo-router';
import type { UserRole } from '@appsurvey/shared';
import { useAuthStore } from '../stores/useAuthStore';
import { CASE_ROLES } from '../protectionCases/roles';
import { destinationForRole } from './roleHome';

/**
 * Keeps deep links from opening another role's area.
 * Unauthenticated users are handled by the protected layout, so only a known role is checked here.
 */
export function RoleGate({
  allow,
  children,
}: {
  allow: readonly UserRole[];
  children: React.ReactNode;
}) {
  const userRole = useAuthStore((s) => s.userRole);
  if (userRole && !allow.includes(userRole)) {
    return <Redirect href={destinationForRole(userRole) as never} />;
  }
  return <>{children}</>;
}

export const ROLE_AREAS = {
  agent: ['AGENT_TERRAIN', 'RESPONSABLE_SITE', 'ADMIN'],
  durabilite: ['RESPONSABLE_DURABILITE', 'REFERENT_PROTECTION', 'ADMIN'],
  admin: ['ADMIN'],
  auditeur: ['AUDITEUR', 'ADMIN'],
  /** Child-protection cases given to the person. Agents and visitors never see them. */
  protectionCases: CASE_ROLES,
} as const satisfies Record<string, readonly UserRole[]>;
