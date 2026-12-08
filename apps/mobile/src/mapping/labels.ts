import type { StatusType } from '../components/common/StatusChip';

/** French labels for `parcelles.mapping_status`. */
export const MAPPING_STATUS_LABEL: Record<string, string> = {
  not_started: 'Non cartographiée',
  point_only: 'Cartographiée (point)',
  contour_draft: 'Contour en cours',
  contour_complete: 'Cartographiée (contour)',
  // Plots captured before the validation step was removed.
  pending_validation: 'Cartographiée',
  validated: 'Cartographiée',
};

export function mappingStatusLabel(status: string | null | undefined): string {
  return MAPPING_STATUS_LABEL[status ?? 'not_started'] ?? String(status);
}

/** StatusChip tone for a mapping status. */
export function mappingStatusChip(status: string | null | undefined): StatusType {
  switch (status) {
    case 'validated':
    case 'pending_validation':
    case 'point_only':
    case 'contour_complete':
      return 'valide';
    case 'contour_draft':
      return 'incomplet';
    default:
      return 'brouillon';
  }
}

export const MEASUREMENT_METHOD_LABEL: Record<string, string> = {
  gps_point_moyenne: 'Point GPS moyenné',
  gps_contour_marche: 'Contour GPS marché',
  carte_satellite: 'Contour dessiné sur la carte',
};

export const CAPTURE_FLAG_LABEL: Record<string, string> = {
  accuracy_too_low: 'Précision GPS insuffisante',
  accuracy_unknown: 'Précision GPS inconnue',
  polygon_required: 'Contour requis (≥ 4 ha)',
  area_gap: 'Écart important avec la surface estimée',
  drawn_on_map: 'Sommets placés à la main sur la carte',
  weak_accuracy: 'Précision faible justifiée',
  overlaps_neighbour: 'Chevauche une parcelle voisine',
  external_receiver: 'Récepteur GNSS externe',
};

export function formatHa(value: number | null | undefined, digits = 2): string {
  if (value == null) return '—';
  return `${value.toFixed(digits).replace('.', ',')} ha`;
}
