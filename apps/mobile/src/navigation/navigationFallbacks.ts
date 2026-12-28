import { Routes } from './routes';
import { destinationForRole } from './roleHome';
import type { WorkContextIds } from './types';

function lastSegment(pathname: string): string {
  const clean = pathname.replace(/^\//, '').split('?')[0] ?? '';
  const parts = clean.split('/').filter(Boolean);
  return (parts[parts.length - 1] ?? '').toLowerCase();
}

/**
 * Métier fallback when Expo Router has no history (deep link / cold open).
 * Never preferred over router.back().
 */
export function resolveFallback(
  pathname: string | null | undefined,
  ids: WorkContextIds | undefined,
  role: string | null | undefined
): string {
  const seg = lastSegment(pathname ?? '');
  const planteurId = ids?.planteurId;
  const siteId = ids?.siteId;

  switch (seg) {
    case 'planteur-detail':
    case 'planteur-form':
    case 'nouveau-planteur':
      return Routes.agentPlanteurs;

    case 'planteur-enquetes':
      return planteurId
        ? `${Routes.planteurDetail}?planteurId=${encodeURIComponent(planteurId)}`
        : Routes.agentPlanteurs;

    case 'planteur-categorie':
      return planteurId
        ? `${Routes.planteurEnquetes}?planteurId=${encodeURIComponent(planteurId)}`
        : Routes.agentPlanteurs;

    case 'parcelle-form':
    case 'parcelle-mapping':
      if (planteurId) {
        return `${Routes.planteurDetail}?planteurId=${encodeURIComponent(planteurId)}`;
      }
      return Routes.agentHome;

    case 'survey-consent':
    case 'survey-run':
      if (planteurId) {
        return `${Routes.planteurDetail}?planteurId=${encodeURIComponent(planteurId)}`;
      }
      if (siteId) {
        return `${Routes.enquetesDisponibles}?siteId=${encodeURIComponent(siteId)}`;
      }
      return Routes.agentHome;

    case 'enquetes-disponibles':
      return siteId
        ? `${Routes.siteDashboard}?siteId=${encodeURIComponent(siteId)}`
        : Routes.agentHome;

    case 'formation-detail':
    case 'seance-detail':
    case 'formations':
      return Routes.agentFormations;

    case 'mapping-info':
      return Routes.agentHome;

    case 'parcelles-carte':
    case 'cartes-hors-ligne':
      return Routes.mappingInfo;

    case 'geo-capture':
      return Routes.agentHome;

    case 'map-feature-form':
      return Routes.parcellesCarte;

    case 'infrastructures':
      return siteId
        ? `${Routes.siteDashboard}?siteId=${encodeURIComponent(siteId)}`
        : Routes.agentHome;

    case 'cooperative-planteurs':
      return siteId
        ? `${Routes.siteCooperatives}?siteId=${encodeURIComponent(siteId)}`
        : Routes.agentHome;

    case 'site-dashboard':
    case 'site-cooperatives':
    case 'site-form':
      return Routes.agentHome;

    case 's50-file-sync':
    case 's51-resolution-conflits':
      return Routes.agentSync;

    case 'protection-dossier':
    case 'protection-saisie':
      return Routes.protectionDossiers;

    default:
      if (seg.startsWith('s21') || seg.startsWith('s22') || seg.startsWith('s26')) {
        return Routes.agentHome;
      }
      return destinationForRole(role);
  }
}

/** Map origin hint → a safe route when stack is empty. */
export function routeForOrigin(
  origin: string | undefined,
  ids?: WorkContextIds
): string | null {
  switch (origin) {
    case 'home':
      return Routes.agentHome;
    case 'terrain':
      return Routes.agentHome;
    case 'activities':
      return Routes.agentHome;
    case 'formation':
      return Routes.agentFormations;
    case 'map':
      return Routes.mappingInfo;
    case 'site':
      return ids?.siteId
        ? `${Routes.siteDashboard}?siteId=${encodeURIComponent(ids.siteId)}`
        : Routes.agentHome;
    case 'sync':
      return Routes.agentSync;
    case 'search':
    case 'recent':
    case 'deep-link':
    default:
      return null;
  }
}
