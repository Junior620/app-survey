/**
 * Training themes and participation rates.
 * A training's title is its theme. A planter "took part" when they were ticked present in
 * at least one session of a training that was not cancelled.
 */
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

export type RatePlanteur = { id: string; cooperativeId: string | null };
export type RateAttendance = { planteurId: string; theme: string };
export type RateCooperative = { id: string; name: string };

export type RateLine = { key: string; label: string; participants: number; total: number; percent: number };

export type TrainingRates = {
  overall: RateLine;
  byCooperative: RateLine[];
  byTheme: RateLine[];
};

export const NO_COOPERATIVE_LABEL = 'Sans coopérative';

function line(key: string, label: string, participants: number, total: number): RateLine {
  return { key, label, participants, total, percent: total > 0 ? Math.round((participants * 100) / total) : 0 };
}

/**
 * Rates for one site. Overall and per cooperative: share of the planters who took part in any
 * training. Per theme: share of all the site's planters who took part in a training of that theme.
 */
export function computeTrainingRates(
  planteurs: RatePlanteur[],
  attendances: RateAttendance[],
  cooperatives: RateCooperative[]
): TrainingRates {
  const known = new Set(planteurs.map((p) => p.id));
  const active = new Set(cooperatives.map((c) => c.id));
  const present = new Set<string>();
  const byTheme = new Map<string, Set<string>>();
  for (const a of attendances) {
    if (!known.has(a.planteurId)) continue;
    present.add(a.planteurId);
    if (!byTheme.has(a.theme)) byTheme.set(a.theme, new Set());
    byTheme.get(a.theme)!.add(a.planteurId);
  }

  const groupOf = (p: RatePlanteur) => (p.cooperativeId && active.has(p.cooperativeId) ? p.cooperativeId : '');
  const totals = new Map<string, number>();
  const takers = new Map<string, number>();
  for (const p of planteurs) {
    const g = groupOf(p);
    totals.set(g, (totals.get(g) ?? 0) + 1);
    if (present.has(p.id)) takers.set(g, (takers.get(g) ?? 0) + 1);
  }

  const byCooperative = cooperatives.map((c) => line(c.id, c.name, takers.get(c.id) ?? 0, totals.get(c.id) ?? 0));
  if ((totals.get('') ?? 0) > 0) {
    byCooperative.push(line('', NO_COOPERATIVE_LABEL, takers.get('') ?? 0, totals.get('') ?? 0));
  }

  const themes = [...TRAINING_THEMES, ...[...byTheme.keys()].filter((t) => !(TRAINING_THEMES as readonly string[]).includes(t))];
  const total = planteurs.length;
  return {
    overall: line('all', 'Tout le site', present.size, total),
    byCooperative,
    byTheme: themes
      .filter((t) => byTheme.has(t))
      .map((t) => line(t, t, byTheme.get(t)!.size, total)),
  };
}
