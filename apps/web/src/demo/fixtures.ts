/**
 * FICTIONAL data, for the demonstration mode and for the local database tests
 * (scripts/gen-seed.ts writes supabase/seed_web_test.sql from this file).
 * No real planter, site or account. Never load it into the production project.
 *
 * Test scenario « 5/8 »: site Nord has 8 targeted planters; 6 annual surveys are finalized
 * for 5 distinct planters (N-0001 twice) → coverage 5/8 = 62,5 %, counter 6, remaining 3.
 * Site Sud has no target list → « Cible non renseignée ».
 */

export const DEMO_COOP = 'coop-demo';
export const OTHER_COOP = 'coop-autre';

export type FixtureProfile = { id: string; email: string; fullName: string; role: string; cooperativeId: string; sites: string[] };
export type FixtureSite = { id: string; code: string; name: string; cooperativeId: string };
export type FixtureCampaign = { id: string; name: string; startsOn: string; endsOn: string; status: 'active' | 'closed'; cooperativeId: string };
export type FixturePlanter = {
  id: string;
  code: string;
  nom: string;
  prenoms: string;
  siteId: string;
  cooperativeId: string;
  /** Sensitive: must never leave the server through a web function. */
  telephone: string;
  idDocumentNumber: string;
};
export type FixtureResponse = {
  id: string;
  siteId: string;
  campaignId: string;
  templateKey: string;
  templateVersion: string;
  status: 'submitted' | 'in_progress' | 'draft';
  targetId: string;
  agentId: string;
  receivedAt: string;
  payload: Record<string, unknown>;
  cooperativeId: string;
};

const uuid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;

export const PROFILES: FixtureProfile[] = [
  { id: uuid(1), email: 'admin@demo.test', fullName: 'Admin Démo', role: 'ADMIN', cooperativeId: DEMO_COOP, sites: [] },
  { id: uuid(2), email: 'durabilite@demo.test', fullName: 'Durabilité Démo', role: 'RESPONSABLE_DURABILITE', cooperativeId: DEMO_COOP, sites: [] },
  { id: uuid(3), email: 'agent.nord@demo.test', fullName: 'Agent Nord Démo', role: 'AGENT_TERRAIN', cooperativeId: DEMO_COOP, sites: ['site-nord'] },
  { id: uuid(4), email: 'auditeur@demo.test', fullName: 'Auditeur Démo', role: 'AUDITEUR', cooperativeId: DEMO_COOP, sites: [] },
  { id: uuid(5), email: 'agent.sud@demo.test', fullName: 'Agent Sud Démo', role: 'AGENT_TERRAIN', cooperativeId: DEMO_COOP, sites: ['site-sud'] },
  { id: uuid(9), email: 'admin@autre.test', fullName: 'Admin Autre Coop', role: 'ADMIN', cooperativeId: OTHER_COOP, sites: [] },
];

export const SITES: FixtureSite[] = [
  { id: 'site-nord', code: 'DN', name: 'Site Démo Nord', cooperativeId: DEMO_COOP },
  { id: 'site-sud', code: 'DS', name: 'Site Démo Sud', cooperativeId: DEMO_COOP },
  { id: 'site-autre', code: 'XA', name: 'Site Autre Coop', cooperativeId: OTHER_COOP },
];

export const CAMPAIGNS: FixtureCampaign[] = [
  { id: 'camp-2026', name: 'Campagne 2026-2027', startsOn: '2026-10-01', endsOn: '2027-09-30', status: 'active', cooperativeId: DEMO_COOP },
  { id: 'camp-2025', name: 'Campagne 2025-2026', startsOn: '2025-10-01', endsOn: '2026-09-30', status: 'closed', cooperativeId: DEMO_COOP },
  { id: 'camp-autre', name: 'Campagne Autre Coop', startsOn: '2026-10-01', endsOn: '2027-09-30', status: 'active', cooperativeId: OTHER_COOP },
];

const planter = (site: 'N' | 'S' | 'X', n: number): FixturePlanter => ({
  id: `pl-${site.toLowerCase()}-${n}`,
  code: `${site}-${String(n).padStart(4, '0')}`,
  nom: `PLANTEUR${site}`,
  prenoms: `Fictif ${n}`,
  siteId: site === 'N' ? 'site-nord' : site === 'S' ? 'site-sud' : 'site-autre',
  cooperativeId: site === 'X' ? OTHER_COOP : DEMO_COOP,
  telephone: `+237 6${site === 'N' ? '1' : '2'}0 00 00 0${n}`,
  idDocumentNumber: `CNI-TEST-${site}${n}`,
});

export const PLANTERS: FixturePlanter[] = [
  ...[1, 2, 3, 4, 5, 6, 7, 8, 9].map((n) => planter('N', n)),
  ...[1, 2, 3].map((n) => planter('S', n)),
  planter('X', 1),
];

/** Targets of campaign camp-2026: 8 planters of Nord; no list for Sud. */
export const TARGETS: Array<{ campaignId: string; siteId: string; planteurId: string; cooperativeId: string }> = [1, 2, 3, 4, 5, 6, 7, 8].map((n) => ({
  campaignId: 'camp-2026',
  siteId: 'site-nord',
  planteurId: `pl-n-${n}`,
  cooperativeId: DEMO_COOP,
}));

const active = { active: true, reason: null };
const a = (value: unknown) => ({ value, activity: active });

/** Annual survey v15: codes with leading zeros, « Ne sais pas » (9888), « Dans le village » (0777). */
function annualV15(seed: number): Record<string, unknown> {
  return {
    answers: {
      parcels: a(2),
      worker: a('0001'),
      worker_list: a(['Travailleur A', 'Travailleur B']),
      cocoa_exp: a({ kind: 'special', code: '9888' }),
      coop_km: a('0777'),
      ferment: a('01'),
      ferment_dys: a(5 + (seed % 2)),
    },
    rosters: {
      parcel_roster: [
        {
          rowId: 'ALL',
          sourceValue: 'Toutes vos parcelles',
          activity: active,
          answers: {
            parcel_own: a('01'),
            parcelown_doc: a('002'),
            parcel_pay: a({ kind: 'special', code: '9888' }),
            parcel_dis: a('0002'),
            crop: a(['00003', '00004']),
            inpused: a(['00']),
          },
          rosters: {},
        },
      ],
      worker_roster: [
        { rowId: 'wk-1', sourceValue: 'Travailleur A', activity: active, answers: { worker_arrange: a('001'), worker_pay: a('002'), worker_cash: a(150000) }, rosters: {} },
        { rowId: 'wk-2', sourceValue: 'Travailleur B', activity: { active: false, reason: 'roster_source_removed' }, answers: { worker_arrange: a('003') }, rosters: {} },
      ],
      tree_roster: [{ rowId: '001', sourceValue: 'Arbres fruitiers', activity: active, answers: { tree_nr: a(12), tree_rev: a(45000) }, rosters: {} }],
    },
    meta: { responseShape: 'hierarchical' },
  };
}

/** Annual survey v3 (old version): read with v3, never with v15. */
function annualV3(): Record<string, unknown> {
  return {
    answers: { parcels: a(1) },
    rosters: {
      parcel_roster: [{ rowId: 'P1', sourceValue: 'P1', activity: active, answers: { crop: a(['00003']) }, rosters: {} }],
    },
    meta: { responseShape: 'hierarchical' },
  };
}

/** Household v9: children in hh_roster (masked for the agent and the auditor). */
function householdV9(): Record<string, unknown> {
  return {
    answers: { children_nr: a(2), hhlist: a(['Enfant Fictif Un', 'Enfant Fictif Deux']), electricity: a('01'), min_inc: a(80000) },
    rosters: {
      hh_roster: [
        { rowId: 'm-1', sourceValue: 'Enfant Fictif Un', activity: active, answers: { age: a(9), sex: a('2'), child_school: a('1') }, rosters: {} },
        { rowId: 'm-2', sourceValue: 'Enfant Fictif Deux', activity: active, answers: { age: a(15), sex: a('1'), child_school: a('0') }, rosters: {} },
      ],
    },
    meta: { responseShape: 'hierarchical' },
  };
}

function childLabourV5(): Record<string, unknown> {
  return {
    answers: {},
    rosters: {
      hh_roster: [{ rowId: 'm-2', sourceValue: 'Enfant Fictif Deux', activity: active, answers: { cl_school_now: a('0'), cl_work_times_week: a(3) }, rosters: {} }],
    },
    meta: { responseShape: 'hierarchical' },
  };
}

const AGENT_N = uuid(3);
const AGENT_S = uuid(5);

const response = (
  id: string,
  over: Partial<FixtureResponse> & Pick<FixtureResponse, 'targetId' | 'receivedAt'>
): FixtureResponse => ({
  id,
  siteId: 'site-nord',
  campaignId: 'camp-2026',
  templateKey: 'enquete-annuelle-exploitation',
  templateVersion: '15',
  status: 'submitted',
  agentId: AGENT_N,
  payload: annualV15(Number(id.replace(/\D/g, '')) || 0),
  cooperativeId: DEMO_COOP,
  ...over,
});

export const RESPONSES: FixtureResponse[] = [
  // Nord, campaign 2026: 6 finalized annual surveys for 5 planters (N-0001 twice), one of them in v3.
  response('rep-01', { targetId: 'pl-n-1', receivedAt: '2026-12-01T09:15:00Z' }),
  response('rep-02', { targetId: 'pl-n-1', receivedAt: '2026-12-03T10:00:00Z' }),
  response('rep-03', { targetId: 'pl-n-2', receivedAt: '2026-12-03T14:30:00Z', templateVersion: '3', payload: annualV3() }),
  response('rep-04', { targetId: 'pl-n-3', receivedAt: '2026-12-08T08:05:00Z' }),
  response('rep-05', { targetId: 'pl-n-4', receivedAt: '2026-12-10T16:45:00Z' }),
  // 23:30 UTC = 00:30 in Douala the next day: grouped on 16/12 in Douala.
  response('rep-06', { targetId: 'pl-n-5', receivedAt: '2026-12-15T23:30:00Z' }),
  // In progress for more than 7 days (« À traiter »).
  response('rep-07', { targetId: 'pl-n-6', receivedAt: '2026-12-02T11:00:00Z', status: 'in_progress' }),
  // Previous campaign: outside the scope of camp-2026.
  response('rep-08', { targetId: 'pl-n-9', receivedAt: '2026-12-12T09:00:00Z', campaignId: 'camp-2025' }),
  // Household and child labour (other questionnaires, not in the annual indicators).
  response('rep-09', { targetId: 'pl-n-1', receivedAt: '2026-12-01T09:40:00Z', templateKey: 'enquete-menage', templateVersion: '9', payload: householdV9() }),
  response('rep-10', { targetId: 'pl-n-1', receivedAt: '2026-12-01T10:10:00Z', templateKey: 'protection-enfant-travail', templateVersion: '5', payload: childLabourV5() }),
  // A version the portal does not know: shown raw.
  response('rep-11', { targetId: 'pl-n-7', receivedAt: '2026-12-09T12:00:00Z', templateKey: 'enquete-menage', templateVersion: '4', payload: { answers: { electricity: a('01') }, rosters: {}, meta: { responseShape: 'hierarchical' } } }),
  // Sud: 2 finalized, no target list.
  response('rep-21', { targetId: 'pl-s-1', siteId: 'site-sud', agentId: AGENT_S, receivedAt: '2026-12-05T09:00:00Z' }),
  response('rep-22', { targetId: 'pl-s-2', siteId: 'site-sud', agentId: AGENT_S, receivedAt: '2026-12-11T09:00:00Z' }),
  // Other cooperative: never visible to coop-demo accounts.
  response('rep-91', { targetId: 'pl-x-1', siteId: 'site-autre', campaignId: 'camp-autre', agentId: uuid(9), receivedAt: '2026-12-05T09:00:00Z', cooperativeId: OTHER_COOP }),
];

/** Fixed « now » for tests and demo: 17/12/2026 12:00 Douala. */
export const DEMO_NOW = new Date('2026-12-17T11:00:00Z');

/** Region shown on the accounts page (fictional). */
export const PROFILE_REGIONS: Record<string, string> = { [uuid(3)]: 'Nord', [uuid(5)]: 'Sud' };

export type FixtureActivity = {
  id: string;
  cooperativeId: string;
  accountId: string;
  agentName: string;
  entityType: string;
  entityId: string;
  operation: string;
  summary: string;
  occurredAt: string;
};

/** Journal of the phones (activity_log), fictional. Newest last. */
export const ACTIVITY: FixtureActivity[] = [
  ['act-01', 3, 'planteur', 'pl-n-9', 'create', 'PLANTEURN Fictif 9', '2026-12-09T08:12:00Z'],
  ['act-02', 3, 'survey_response', 'rep-01', 'create', 'Enquête annuelle — PLANTEURN Fictif 1', '2026-12-10T07:40:00Z'],
  ['act-03', 3, 'survey_response', 'rep-01', 'update', 'Enquête annuelle — PLANTEURN Fictif 1, finalisée', '2026-12-10T09:05:00Z'],
  ['act-04', 3, 'parcelle', 'par-n-1', 'create', 'Parcelle P-N-0001-1', '2026-12-11T10:20:00Z'],
  ['act-05', 3, 'geometry_version', 'geo-n-1', 'create', 'Parcelle P-N-0001-1', '2026-12-11T10:48:00Z'],
  ['act-06', 5, 'planteur', 'pl-s-3', 'update', 'PLANTEURS Fictif 3', '2026-12-12T13:02:00Z'],
  ['act-07', 5, 'survey_response', 'rep-21', 'create', 'Enquête annuelle — PLANTEURS Fictif 1', '2026-12-13T08:30:00Z'],
  ['act-08', 3, 'survey_consent', 'pl-n-4', 'create', 'PLANTEURN Fictif 4', '2026-12-14T09:15:00Z'],
  ['act-09', 3, 'survey_response', 'rep-05', 'update', 'Enquête annuelle — PLANTEURN Fictif 4, finalisée', '2026-12-15T23:30:00Z'],
  ['act-10', 5, 'seance', 'sea-s-1', 'create', 'Bonnes pratiques agricoles', '2026-12-16T14:00:00Z'],
  ['act-11', 5, 'participation', 'par-s-1', 'create', 'Bonnes pratiques agricoles — 12 présents', '2026-12-16T16:10:00Z'],
  ['act-12', 3, 'survey_response', 'rep-09', 'create', 'Enquête annuelle — PLANTEURN Fictif 6', '2026-12-17T08:45:00Z'],
  ['act-13', 9, 'planteur', 'pl-x-1', 'create', 'Autre coopérative', '2026-12-17T09:00:00Z'],
].map(([id, n, entityType, entityId, operation, summary, occurredAt]) => {
  const profile = PROFILES.find((p) => p.id === uuid(n as number))!;
  return {
    id: id as string,
    cooperativeId: profile.cooperativeId,
    accountId: profile.id,
    agentName: profile.fullName,
    entityType: entityType as string,
    entityId: entityId as string,
    operation: operation as string,
    summary: summary as string,
    occurredAt: occurredAt as string,
  };
});

// --- Lot 2 (sites, GPS, trainings), fictional ------------------------------------------------

export const SITE_LOCALITIES: Record<string, string> = { 'site-nord': 'Localité Nord (fictive)', 'site-sud': 'Localité Sud (fictive)' };

export type FixtureSiteCoop = { id: string; siteId: string; code: string; name: string; status: 'active' | 'archived' };
export const SITE_COOPS: FixtureSiteCoop[] = [
  { id: 'sc-nord-a', siteId: 'site-nord', code: 'CNA', name: 'Coopérative Nord A (fictive)', status: 'active' },
  { id: 'sc-nord-b', siteId: 'site-nord', code: 'CNB', name: 'Coopérative Nord B (fictive)', status: 'active' },
  { id: 'sc-sud-a', siteId: 'site-sud', code: 'CSA', name: 'Coopérative Sud A (fictive)', status: 'active' },
];

/** Cooperative of each planter inside its site (planteurs.payload.siteCooperativeId). */
export const PLANTER_SITE_COOP: Record<string, string> = {
  'pl-n-1': 'sc-nord-a', 'pl-n-2': 'sc-nord-a', 'pl-n-3': 'sc-nord-a', 'pl-n-4': 'sc-nord-a',
  'pl-n-5': 'sc-nord-b', 'pl-n-6': 'sc-nord-b', 'pl-n-7': 'sc-nord-b',
  'pl-s-1': 'sc-sud-a', 'pl-s-2': 'sc-sud-a',
};

export type FixtureSector = { id: string; siteId: string; code: string; name: string; status: 'active' | 'archived' };
export const SECTORS: FixtureSector[] = [
  { id: 'sec-n-1', siteId: 'site-nord', code: 'S1', name: 'Secteur Nord 1 (fictif)', status: 'active' },
  { id: 'sec-n-2', siteId: 'site-nord', code: 'S2', name: 'Secteur Nord 2 (fictif)', status: 'active' },
  { id: 'sec-s-1', siteId: 'site-sud', code: 'S1', name: 'Secteur Sud 1 (fictif)', status: 'active' },
];

export type FixtureTraining = {
  id: string; siteId: string; theme: string; status: string; siteCooperativeId: string | null;
  lieu: string | null; formateur: string | null; createdAt: string; sessions: number; presentIds: string[];
};
export const TRAININGS: FixtureTraining[] = [
  { id: 'fo-n-1', siteId: 'site-nord', theme: 'Bonnes pratiques de récolte', status: 'submitted', siteCooperativeId: 'sc-nord-a', lieu: 'École du village (fictif)', formateur: 'Formateur fictif', createdAt: '2026-11-04T08:00:00Z', sessions: 2, presentIds: ['pl-n-1', 'pl-n-2', 'pl-n-3'] },
  { id: 'fo-n-2', siteId: 'site-nord', theme: 'Sensibilisation sur le travail des enfants', status: 'planned', siteCooperativeId: 'sc-nord-b', lieu: null, formateur: null, createdAt: '2026-12-01T08:00:00Z', sessions: 1, presentIds: ['pl-n-5'] },
  { id: 'fo-s-1', siteId: 'site-sud', theme: 'Gestion des déchets', status: 'submitted', siteCooperativeId: 'sc-sud-a', lieu: null, formateur: null, createdAt: '2026-11-20T08:00:00Z', sessions: 1, presentIds: ['pl-s-1'] },
];

/**
 * Mapped plots of the demonstration (web_parcel_map, migration 027): invented outlines, 14 plots like
 * QUALITY_REPORT, one captured as a single point (N-0008) and one outline that crosses itself (N-0007).
 * N-0009 and S-0003 have none.
 */
export type FixtureParcel = {
  id: string; code: string; name: string; siteId: string; planterId: string; cooperativeId: string; kind: 'contour' | 'point'; valid: boolean;
  measuredHa: number | null; capturedAt: string; geometry: { type: 'Point'; coordinates: [number, number] } | { type: 'Polygon'; coordinates: Array<Array<[number, number]>> };
};
export const PARCELS: FixtureParcel[] = (
  [
    ['pl-n-1', 1], ['pl-n-1', 2], ['pl-n-2', 1], ['pl-n-3', 1], ['pl-n-4', 1], ['pl-n-5', 1], ['pl-n-6', 1], ['pl-n-7', 1], ['pl-n-8', 1],
    ['pl-s-1', 1], ['pl-s-1', 2], ['pl-s-1', 3], ['pl-s-2', 1], ['pl-s-2', 2],
  ] as Array<[string, number]>
).map(([planterId, n], i) => {
  const planter = PLANTERS.find((p) => p.id === planterId)!;
  const nord = planter.siteId === 'site-nord';
  const lng = (nord ? 9.985 : 10.02) + (i % 4) * 0.0035;
  const lat = (nord ? 5.02 : 4.985) + Math.floor(i / 4) * 0.003;
  const size = 0.0008 + (i % 3) * 0.0003;
  const round = (v: number) => Math.round(v * 1e6) / 1e6;
  // Seven corners around the centre, at uneven distances: looks like a walked contour.
  const corners = Array.from({ length: 7 }, (_, k): [number, number] => {
    const angle = (k / 7) * 2 * Math.PI;
    const radius = size * (0.75 + ((i * 7 + k * 5) % 6) / 12);
    return [round(lng + radius * Math.cos(angle)), round(lat + radius * Math.sin(angle))];
  });
  const crossed = planterId === 'pl-n-7';
  if (crossed) [corners[2], corners[4]] = [corners[4], corners[2]];
  const point = planterId === 'pl-n-8';
  return {
    id: `par-${planterId.slice(3)}${n > 1 ? `-${n}` : ''}`,
    code: `P-${planter.code}-${n}`,
    name: `Parcelle ${n}`,
    siteId: planter.siteId,
    planterId,
    cooperativeId: planter.cooperativeId,
    kind: point ? 'point' : 'contour',
    valid: !crossed,
    measuredHa: point ? null : Math.round(size * size * 2.4 * 12_300 * 100 * 100) / 100,
    capturedAt: `2026-12-${String(3 + i).padStart(2, '0')}T0${7 + (i % 3)}:2${i % 6}:00Z`,
    geometry: point ? { type: 'Point', coordinates: [round(lng), round(lat)] } : { type: 'Polygon', coordinates: [[...corners, corners[0]]] },
  };
});

/** Answer of mapping_quality_report for the demonstration (snake_case, as the server sends it). */
export const QUALITY_REPORT = {
  generated_at: '2026-12-17T10:30:00Z',
  plots_mapped: 14,
  polygons: 12,
  area_gap_pct: 30,
  invalid: [{ parcelle_id: 'par-n-7', code: 'P-N-0007-1', name: 'PLANTEURN Fictif 7', reason: 'Self-intersection[4.21 5.3]' }],
  overlaps: [{ a_id: 'par-n-1', a_code: 'P-N-0001-1', b_id: 'par-n-2', b_code: 'P-N-0002-1', overlap_ha: 0.12, overlap_pct: 6.5 }],
  area_gaps: [{ parcelle_id: 'par-n-4', code: 'P-N-0004-1', name: 'PLANTEURN Fictif 4', declared_ha: 2, measured_ha: 2.9, gap_pct: 45 }],
};

/** Phones of the demonstration (migration 023, web_devices): fictional models and accounts. */
export const DEVICES: Array<{
  installationId: string; cooperativeId: string; accountId: string; platform: string; osVersion: string; brand: string; model: string;
  appVersion: string; buildNumber: string; pendingCount: number; firstSeenAt: string; lastSeenAt: string; lastSyncAt: string | null;
}> = [
  { installationId: 'demo-dev-0001', cooperativeId: DEMO_COOP, accountId: uuid(3), platform: 'android', osVersion: '34', brand: 'samsung', model: 'SM-A155F', appVersion: '1.0.0', buildNumber: '5', pendingCount: 0, firstSeenAt: '2026-11-02T07:40:00Z', lastSeenAt: '2026-12-17T09:12:00Z', lastSyncAt: '2026-12-16T17:05:00Z' },
  { installationId: 'demo-dev-0002', cooperativeId: DEMO_COOP, accountId: uuid(5), platform: 'android', osVersion: '33', brand: 'TECNO', model: 'TECNO KJ5', appVersion: '1.0.0', buildNumber: '4', pendingCount: 6, firstSeenAt: '2026-11-03T08:00:00Z', lastSeenAt: '2026-12-16T15:30:00Z', lastSyncAt: '2026-12-12T16:45:00Z' },
  { installationId: 'demo-dev-0003', cooperativeId: DEMO_COOP, accountId: uuid(3), platform: 'android', osVersion: '30', brand: 'itel', model: 'itel A70', appVersion: '1.0.0', buildNumber: '3', pendingCount: 2, firstSeenAt: '2026-10-20T09:00:00Z', lastSeenAt: '2026-12-02T11:20:00Z', lastSyncAt: '2026-12-01T16:00:00Z' },
  { installationId: 'demo-dev-0004', cooperativeId: DEMO_COOP, accountId: uuid(1), platform: 'android', osVersion: '35', brand: 'samsung', model: 'SM-S938B', appVersion: '1.0.0', buildNumber: '5', pendingCount: 0, firstSeenAt: '2026-10-15T10:00:00Z', lastSeenAt: '2026-12-17T10:40:00Z', lastSyncAt: '2026-12-17T10:40:00Z' },
  { installationId: 'demo-dev-0099', cooperativeId: OTHER_COOP, accountId: uuid(9), platform: 'android', osVersion: '34', brand: 'samsung', model: 'SM-A256B', appVersion: '1.0.0', buildNumber: '5', pendingCount: 0, firstSeenAt: '2026-11-01T10:00:00Z', lastSeenAt: '2026-12-17T08:00:00Z', lastSyncAt: null },
];
