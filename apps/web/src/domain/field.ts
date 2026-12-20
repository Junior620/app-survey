/**
 * Administration (lot 2): sites with their cooperatives and sectors, GPS mapping settings and
 * checks, trainings. Pure rules, no network. They repeat the mobile app's
 * (apps/mobile: mapping/mappingSettings.ts, mapping/qualityReport.ts, training/trainingStats.ts)
 * so both tools say the same thing; migration 022 enforces the writes again.
 */

// --- Sites ---------------------------------------------------------------------------------

export type AdminSite = {
  id: string;
  code: string;
  name: string;
  locality: string;
  status: 'active' | 'archived' | string;
  planters: number;
  agents: number;
  sectors: number;
  cooperatives: number;
  trainings: number;
};

/** A field agent working on a sector or a cooperative (migration 025). */
export type AssignedAgent = { id: string; fullName: string; isChef: boolean };

export type SiteCooperative = {
  id: string;
  code: string;
  name: string;
  status: string;
  planters: number;
  /** Agents who record for it: the chef of the sector and its own agents (025; absent before). */
  agents?: AssignedAgent[];
};
export type Sector = {
  id: string;
  code: string;
  name: string;
  status: string;
  /** Planters of the sector and its agents (025; absent before). */
  planters?: number;
  agents?: AssignedAgent[];
};
export type SiteDetail = {
  cooperatives: SiteCooperative[];
  sectors: Sector[];
  plantersWithoutCooperative: number;
};

export function siteInputError(input: { code: string; name: string }): string | null {
  if (!input.code.trim()) return 'Indiquez le code du site.';
  if (!input.name.trim()) return 'Indiquez le nom du site.';
  return null;
}

// --- GPS mapping settings -----------------------------------------------------------------

export type MappingSettings = {
  accuracyExcellentM: number;
  accuracyAcceptableM: number;
  accuracyWeakM: number;
  autoKind: 'distance' | 'time';
  autoDistanceM: number;
  autoIntervalS: number;
  pointMinS: number;
  overlapTolerancePct: number;
  areaGapPct: number;
  allowExternalGnss: boolean;
};

export const DEFAULT_MAPPING_SETTINGS: MappingSettings = {
  accuracyExcellentM: 5,
  accuracyAcceptableM: 10,
  accuracyWeakM: 20,
  autoKind: 'distance',
  autoDistanceM: 5,
  autoIntervalS: 10,
  pointMinS: 10,
  overlapTolerancePct: 2,
  areaGapPct: 30,
  allowExternalGnss: false,
};

const num = (v: unknown, fallback: number, min: number, max: number): number => {
  const n = typeof v === 'number' ? v : typeof v === 'string' && v.trim() ? Number(v.replace(',', '.')) : NaN;
  if (!Number.isFinite(n)) return fallback;
  return Math.min(max, Math.max(min, n));
};

/** Same bounds as the phone: unknown or out-of-range values fall back to sensible ones. */
export function resolveMappingSettings(raw: unknown): MappingSettings {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const d = DEFAULT_MAPPING_SETTINGS;
  const excellent = num(r.accuracyExcellentM, d.accuracyExcellentM, 1, 30);
  const acceptable = num(r.accuracyAcceptableM, d.accuracyAcceptableM, excellent, 50);
  const weak = num(r.accuracyWeakM, d.accuracyWeakM, acceptable, 100);
  return {
    accuracyExcellentM: excellent,
    accuracyAcceptableM: acceptable,
    accuracyWeakM: weak,
    autoKind: r.autoKind === 'time' ? 'time' : r.autoKind === 'distance' ? 'distance' : d.autoKind,
    autoDistanceM: num(r.autoDistanceM, d.autoDistanceM, 1, 50),
    autoIntervalS: num(r.autoIntervalS, d.autoIntervalS, 1, 120),
    pointMinS: num(r.pointMinS, d.pointMinS, 5, 120),
    overlapTolerancePct: num(r.overlapTolerancePct, d.overlapTolerancePct, 0, 50),
    areaGapPct: num(r.areaGapPct, d.areaGapPct, 5, 200),
    allowExternalGnss: r.allowExternalGnss === true,
  };
}

/** The numbers of the form, with their unit and the bounds the phone applies. */
export const MAPPING_FIELDS: Array<{
  key: Exclude<keyof MappingSettings, 'autoKind' | 'allowExternalGnss'>;
  label: string;
  unit: string;
  min: number;
  max: number;
  help: string;
}> = [
  {
    key: 'accuracyExcellentM',
    label: 'Bonne précision jusqu’à',
    unit: 'm',
    min: 1,
    max: 30,
    help: 'En dessous, le point est accepté sans remarque.',
  },
  {
    key: 'accuracyAcceptableM',
    label: 'Précision acceptable jusqu’à',
    unit: 'm',
    min: 1,
    max: 50,
    help: 'Au-delà, le point demande une justification.',
  },
  {
    key: 'accuracyWeakM',
    label: 'Précision faible jusqu’à',
    unit: 'm',
    min: 1,
    max: 100,
    help: 'Au-delà, la capture est bloquée.',
  },
  {
    key: 'autoDistanceM',
    label: 'Point automatique tous les',
    unit: 'm',
    min: 1,
    max: 50,
    help: 'Contour marché, règle « distance ».',
  },
  {
    key: 'autoIntervalS',
    label: 'Point automatique toutes les',
    unit: 's',
    min: 1,
    max: 120,
    help: 'Contour marché, règle « temps ».',
  },
  {
    key: 'pointMinS',
    label: 'Durée minimale d’un point moyenné',
    unit: 's',
    min: 5,
    max: 120,
    help: 'L’agent arrête la mesure quand il veut après ce délai.',
  },
  {
    key: 'overlapTolerancePct',
    label: 'Chevauchement toléré',
    unit: '%',
    min: 0,
    max: 50,
    help: 'Part de la plus petite parcelle ignorée (bord commun).',
  },
  {
    key: 'areaGapPct',
    label: 'Écart de surface signalé au-delà de',
    unit: '%',
    min: 5,
    max: 200,
    help: 'Entre la surface mesurée et la surface déclarée.',
  },
];

/** Thresholds must go up: excellent ≤ acceptable ≤ weak. */
export function mappingSettingsError(s: MappingSettings): string | null {
  if (s.accuracyAcceptableM < s.accuracyExcellentM) return 'La précision acceptable doit être au moins égale à la bonne précision.';
  if (s.accuracyWeakM < s.accuracyAcceptableM) return 'La précision faible doit être au moins égale à la précision acceptable.';
  return null;
}

export type MappingQualityReport = {
  generatedAt: string;
  plotsMapped: number;
  polygons: number;
  areaGapPct: number;
  invalid: Array<{
    parcelleId: string;
    code: string | null;
    name: string | null;
    reason: string;
  }>;
  overlaps: Array<{
    aId: string;
    aCode: string | null;
    bId: string;
    bCode: string | null;
    overlapHa: number;
    overlapPct: number | null;
  }>;
  areaGaps: Array<{
    parcelleId: string;
    code: string | null;
    name: string | null;
    declaredHa: number;
    measuredHa: number;
    gapPct: number;
  }>;
};

const n = (v: unknown): number => (typeof v === 'number' ? v : Number(v ?? 0) || 0);
const s = (v: unknown): string | null => (typeof v === 'string' ? v : null);
const arr = (v: unknown): Array<Record<string, unknown>> => (Array.isArray(v) ? v : []);

/** Reads the server's answer (snake_case JSON of mapping_quality_report). */
export function parseMappingQualityReport(raw: unknown): MappingQualityReport {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  return {
    generatedAt: s(r.generated_at) ?? new Date().toISOString(),
    plotsMapped: n(r.plots_mapped),
    polygons: n(r.polygons),
    areaGapPct: n(r.area_gap_pct) || 30,
    invalid: arr(r.invalid).map((x) => ({
      parcelleId: String(x.parcelle_id ?? ''),
      code: s(x.code),
      name: s(x.name),
      reason: s(x.reason) ?? '',
    })),
    overlaps: arr(r.overlaps).map((x) => ({
      aId: String(x.a_id ?? ''),
      aCode: s(x.a_code),
      bId: String(x.b_id ?? ''),
      bCode: s(x.b_code),
      overlapHa: n(x.overlap_ha),
      overlapPct: x.overlap_pct == null ? null : n(x.overlap_pct),
    })),
    areaGaps: arr(r.area_gaps).map((x) => ({
      parcelleId: String(x.parcelle_id ?? ''),
      code: s(x.code),
      name: s(x.name),
      declaredHa: n(x.declared_ha),
      measuredHa: n(x.measured_ha),
      gapPct: n(x.gap_pct),
    })),
  };
}

/** PostGIS reasons in plain French (the rest is shown as is). */
export function invalidReasonLabel(reason: string): string {
  if (reason === 'unreadable') return 'Contour illisible';
  if (/ring self-intersection/i.test(reason)) return 'Boucle dans le contour';
  if (/self-intersection/i.test(reason)) return 'Le contour se croise lui-même';
  if (/too few points/i.test(reason)) return 'Pas assez de points';
  return reason;
}

// --- Trainings ----------------------------------------------------------------------------

export const TRAINING_THEMES = [
  'Bonnes pratiques de récolte',
  'Bonnes pratiques d’entretien',
  'Lutte intégrée contre les ravageurs',
  'Sensibilisation sur RDUE',
  'Gestion des déchets',
  'Bonnes pratiques environnementales',
  'Bonnes pratiques sociales',
  'Sensibilisation sur le travail des enfants',
  'Sensibilisation sur la discrimination et l’égalité des genres',
  'Santé et sécurité au travail',
  'Farmer Business School (FBS)',
] as const;

export type Training = {
  id: string;
  title: string;
  theme: string;
  status: string;
  siteCooperativeId: string | null;
  lieu: string | null;
  formateur: string | null;
  createdAt: string;
  sessions: number;
  present: number;
};

export type TrainingData = {
  formations: Training[];
  planters: Array<{ id: string; cooperativeId: string | null }>;
  attendances: Array<{ planteurId: string; theme: string }>;
  cooperatives: Array<{ id: string; name: string }>;
};

export const TRAINING_STATUS: Record<string, { label: string; tone: string }> = {
  planned: { label: 'Prévue', tone: 'olive' },
  in_progress: { label: 'En cours', tone: 'wait' },
  submitted: { label: 'Terminée', tone: 'ok' },
  cancelled: { label: 'Annulée', tone: '' },
};

export type RateLine = {
  key: string;
  label: string;
  participants: number;
  total: number;
  percent: number;
};
export type TrainingRates = {
  overall: RateLine;
  byCooperative: RateLine[];
  byTheme: RateLine[];
};
export const NO_COOPERATIVE_LABEL = 'Sans coopérative';

function line(key: string, label: string, participants: number, total: number): RateLine {
  return {
    key,
    label,
    participants,
    total,
    percent: total > 0 ? Math.round((participants * 100) / total) : 0,
  };
}

/**
 * Same as the phone: a planter « took part » when ticked present at a session of a training
 * that was not cancelled. Overall and per cooperative: share of the planters who took part in
 * any training. Per theme: share of all the site's planters.
 */
export function computeTrainingRates(data: Pick<TrainingData, 'planters' | 'attendances' | 'cooperatives'>): TrainingRates {
  const known = new Set(data.planters.map((p) => p.id));
  const active = new Set(data.cooperatives.map((c) => c.id));
  const present = new Set<string>();
  const byTheme = new Map<string, Set<string>>();
  for (const a of data.attendances) {
    if (!known.has(a.planteurId)) continue;
    present.add(a.planteurId);
    if (!byTheme.has(a.theme)) byTheme.set(a.theme, new Set());
    byTheme.get(a.theme)!.add(a.planteurId);
  }
  const groupOf = (p: { cooperativeId: string | null }) => (p.cooperativeId && active.has(p.cooperativeId) ? p.cooperativeId : '');
  const totals = new Map<string, number>();
  const takers = new Map<string, number>();
  for (const p of data.planters) {
    const g = groupOf(p);
    totals.set(g, (totals.get(g) ?? 0) + 1);
    if (present.has(p.id)) takers.set(g, (takers.get(g) ?? 0) + 1);
  }
  const byCooperative = data.cooperatives.map((c) => line(c.id, c.name, takers.get(c.id) ?? 0, totals.get(c.id) ?? 0));
  if ((totals.get('') ?? 0) > 0) byCooperative.push(line('', NO_COOPERATIVE_LABEL, takers.get('') ?? 0, totals.get('') ?? 0));
  const themes = [...TRAINING_THEMES, ...[...byTheme.keys()].filter((t) => !(TRAINING_THEMES as readonly string[]).includes(t))];
  const total = data.planters.length;
  return {
    overall: line('all', 'Tout le site', present.size, total),
    byCooperative,
    byTheme: themes.filter((t) => byTheme.has(t)).map((t) => line(t, t, byTheme.get(t)!.size, total)),
  };
}
