/**
 * Activity log (admin only): how an agent operation is written and shown.
 * Pure functions, no database or network.
 */

export type ActivityLine = {
  id: string;
  agentName: string;
  accountId: string;
  entityType: string;
  entityId: string;
  operation: string;
  summary: string;
  occurredAt: string;
};

const ENTITY: Record<string, { one: string; feminine?: boolean }> = {
  site: { one: 'Site' },
  site_cooperative: { one: 'Coopérative du site', feminine: true },
  secteur: { one: 'Secteur' },
  village: { one: 'Village' },
  planteur: { one: 'Planteur' },
  parcelle: { one: 'Parcelle', feminine: true },
  formation: { one: 'Formation', feminine: true },
  seance: { one: 'Séance', feminine: true },
  participation: { one: 'Présence à une séance', feminine: true },
  mission: { one: 'Mission', feminine: true },
  survey_response: { one: 'Enquête', feminine: true },
  survey_consent: { one: 'Consentement' },
  questionnaire: { one: 'Questionnaire' },
  questionnaire_version: { one: 'Version de questionnaire', feminine: true },
  questionnaire_assignment: { one: 'Attribution de questionnaire', feminine: true },
  attachment: { one: 'Photo ou fichier' },
  geometry_version: { one: 'Relevé GPS de parcelle' },
  campaign: { one: 'Campagne', feminine: true },
  map_feature: { one: 'Infrastructure', feminine: true },
  mapping_settings: { one: 'Réglages de cartographie' },
};

const VERB: Record<string, [string, string]> = {
  create: ['créé', 'créée'],
  update: ['modifié', 'modifiée'],
  delete: ['supprimé', 'supprimée'],
  archive: ['archivé', 'archivée'],
};

/** « Planteur créé », « Enquête modifiée »… */
export function activityAction(entityType: string, operation: string): string {
  const entity = ENTITY[entityType];
  const verb = VERB[operation];
  if (!entity) return `${entityType} — ${verb?.[0] ?? operation}`;
  if (entityType === 'survey_response' && operation === 'create') return 'Enquête commencée';
  if (entityType === 'geometry_version' && operation === 'create') return 'Parcelle cartographiée (GPS)';
  if (!verb) return `${entity.one} — ${operation}`;
  return `${entity.one} ${entity.feminine ? verb[1] : verb[0]}`;
}

function text(value: unknown): string {
  return typeof value === 'string' ? value.trim() : typeof value === 'number' ? String(value) : '';
}

/** Names read on the phone when the line is written (the payload alone does not carry them). */
export type ActivityContext = {
  planterName?: string | null;
  questionnaireTitle?: string | null;
  businessStatus?: string | null;
};

/** A title stored as plain text or as localized JSON ({"fr": "...", "en": "..."}). */
export function plainTitle(raw: string | null | undefined): string {
  const value = (raw ?? '').trim();
  if (!value.startsWith('{')) return value;
  try {
    const parsed = JSON.parse(value) as Record<string, unknown>;
    return text(parsed.fr) || text(parsed.en) || '';
  } catch {
    return value;
  }
}

/** Short detail: the planter's name, the questionnaire, the plot code, the training title… */
export function activitySummary(
  entityType: string,
  payload: Record<string, unknown>,
  context: ActivityContext = {}
): string {
  const pick = (...keys: string[]) => keys.map((k) => text(payload[k])).find(Boolean) ?? '';
  const planter = text(context.planterName);
  const join = (...parts: string[]) => parts.filter(Boolean).join(' — ').slice(0, 160);
  if (entityType === 'planteur') {
    const name = [pick('nom'), pick('prenoms')].filter(Boolean).join(' ');
    const code = pick('code');
    return [name, code && `(${code})`].filter(Boolean).join(' ');
  }
  if (entityType === 'survey_response') {
    const status = text(context.businessStatus);
    const done = status === 'submitted' || status === 'completed' || status === 'validated';
    return join(plainTitle(context.questionnaireTitle), planter, done ? 'terminée' : '');
  }
  if (entityType === 'survey_consent') {
    const status = pick('status');
    return join(planter, status === 'accepted' ? 'accepté' : status === 'declined' ? 'refusé' : '');
  }
  return join(pick('name', 'nom', 'title', 'titre', 'label', 'code'), planter);
}

/** Phone time shown to the admin, in the phone's time zone: « mer. 10 déc. 2026 à 14 h 32 ». */
export function formatActivityTime(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  const day = d.toLocaleDateString('fr-FR', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' });
  const hh = String(d.getHours()).padStart(2, '0');
  const mm = String(d.getMinutes()).padStart(2, '0');
  return `${day} à ${hh} h ${mm}`;
}

/** Day key (local date) used to group the log by day. */
export function activityDay(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso.slice(0, 10);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

/** Server row → screen line. */
export function parseActivityRow(row: Record<string, unknown>): ActivityLine {
  return {
    id: text(row.id),
    agentName: text(row.agent_name),
    accountId: text(row.account_id),
    entityType: text(row.entity_type),
    entityId: text(row.entity_id),
    operation: text(row.operation),
    summary: text(row.summary),
    occurredAt: text(row.occurred_at),
  };
}
