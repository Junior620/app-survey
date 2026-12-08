import type { UserRole } from '@appsurvey/shared';
import { getDatabase, newId, nowIso, runTransaction, type DbTx } from '../db';
import { enqueueOutboxInTx } from './outboxRepository';
import {
  buildParcelFeature,
  evaluateCapture,
  isContourMode,
  mappingStatusAfterCapture,
  parseCaptureMode,
  parseParcelFeature,
  type CaptureDraft,
  type EvaluateOptions,
  type CaptureEvaluation,
  type CaptureMode,
  type ParcelFeature,
} from '../../mapping/geometry';
import { parsePlantationPosition, plantationPositionFeature } from '../../mapping/plantationPosition';

export type GeometryReviewStatus = 'not_submitted' | 'pending_validation' | 'validated';

export type GeometryVersion = {
  id: string;
  parcelleId: string;
  siteId: string | null;
  mode: CaptureMode;
  feature: ParcelFeature | null;
  areaHa: number | null;
  pointCount: number | null;
  accuracyM: number | null;
  flags: string[];
  reviewStatus: GeometryReviewStatus;
  validatedBy: string | null;
  validatedAt: string | null;
  createdAt: string;
  authorId: string;
  revision: number;
};

type GeometryDbRow = {
  id: string;
  account_id: string;
  parcelle_id: string;
  site_id: string | null;
  geojson: string;
  mode: string;
  area_ha: number | null;
  point_count: number | null;
  accuracy_m: number | null;
  flags_json: string | null;
  review_status: string;
  validated_by: string | null;
  validated_at: string | null;
  created_at: string;
  updated_at: string | null;
  author_id: string;
  revision: number;
};

type ParcelleRow = {
  id: string;
  planteur_id: string;
  site_id: string;
  code: string;
  name: string;
  annee_plantation: number | null;
  superficie_declaree_ha: number | null;
  superficie_mesuree_ha: number | null;
  methode_mesure: string | null;
  mapping_status: string;
  status: string;
  revision: number;
  position_json?: string | null;
};

/** Roles allowed to validate a plot mapping (also enforced by migration 013). */
export const MAPPING_VALIDATOR_ROLES: readonly UserRole[] = ['RESPONSABLE_SITE', 'ADMIN'];

export function canValidateMapping(role: UserRole | null | undefined): boolean {
  return !!role && MAPPING_VALIDATOR_ROLES.includes(role);
}

/** `methode_mesure` written on the plot. */
export const MEASUREMENT_METHOD: Record<CaptureMode, string> = {
  point: 'gps_point_moyenne',
  walked_contour: 'gps_contour_marche',
  drawn_contour: 'carte_satellite',
};

function parseFlags(raw: string | null): string[] {
  if (!raw) return [];
  try {
    const v = JSON.parse(raw) as unknown;
    return Array.isArray(v) ? v.map(String) : [];
  } catch {
    return [];
  }
}

function mapGeometry(row: GeometryDbRow): GeometryVersion {
  return {
    id: row.id,
    parcelleId: row.parcelle_id,
    siteId: row.site_id,
    mode: parseCaptureMode(row.mode),
    feature: parseParcelFeature(row.geojson),
    areaHa: row.area_ha,
    pointCount: row.point_count,
    accuracyM: row.accuracy_m,
    flags: parseFlags(row.flags_json),
    reviewStatus: (row.review_status as GeometryReviewStatus) ?? 'pending_validation',
    validatedBy: row.validated_by,
    validatedAt: row.validated_at,
    createdAt: row.created_at,
    authorId: row.author_id,
    revision: row.revision,
  };
}

/** Outbox / mirror payload of a geometry version (the GeoJSON travels as an object). */
function geometryPayload(row: GeometryDbRow): Record<string, unknown> {
  return {
    id: row.id,
    accountId: row.account_id,
    parcelleId: row.parcelle_id,
    siteId: row.site_id,
    mode: row.mode,
    geojson: parseParcelFeature(row.geojson),
    areaHa: row.area_ha,
    pointCount: row.point_count,
    accuracyM: row.accuracy_m,
    flags: parseFlags(row.flags_json),
    reviewStatus: row.review_status,
    validatedBy: row.validated_by,
    validatedAt: row.validated_at,
    authorId: row.author_id,
    createdAt: row.created_at,
    updatedAt: row.updated_at ?? row.created_at,
    revision: row.revision,
    status: 'active',
  };
}

/** Full plot payload, as `updateParcelle` sends it (the server replaces the whole payload). */
function parcellePayload(row: ParcelleRow, geometryVersionId: string | null) {
  return {
    id: row.id,
    code: row.code,
    name: row.name,
    planteurId: row.planteur_id,
    siteId: row.site_id,
    superficieDeclareeHa: row.superficie_declaree_ha,
    superficieMesureeHa: row.superficie_mesuree_ha,
    methodeMesure: row.methode_mesure,
    anneePlantation: row.annee_plantation,
    mappingStatus: row.mapping_status,
    geometryVersionId,
    status: row.status,
    // The server stores the whole payload: keep the plantation position in every update.
    position: parsePlantationPosition(row.position_json ?? null),
  };
}

async function readParcelle(tx: DbTx, parcelleId: string): Promise<ParcelleRow> {
  const row = await tx.getFirstAsync<ParcelleRow>(
    `SELECT id, planteur_id, site_id, code, name, annee_plantation, superficie_declaree_ha,
            superficie_mesuree_ha, methode_mesure, mapping_status, status, revision, position_json
     FROM parcelles WHERE id = ?`,
    [parcelleId]
  );
  if (!row) throw new Error('Parcelle introuvable');
  if (row.status === 'archived') throw new Error('Parcelle archivée : relevé impossible.');
  return row;
}

export async function listGeometryVersions(parcelleId: string): Promise<GeometryVersion[]> {
  const db = await getDatabase();
  const rows = await db.getAllAsync<GeometryDbRow>(
    `SELECT * FROM geometry_versions WHERE parcelle_id = ? ORDER BY created_at DESC`,
    [parcelleId]
  );
  return rows.map(mapGeometry);
}

export async function getLatestGeometry(parcelleId: string): Promise<GeometryVersion | null> {
  const db = await getDatabase();
  const row = await db.getFirstAsync<GeometryDbRow>(
    `SELECT * FROM geometry_versions WHERE parcelle_id = ? ORDER BY created_at DESC LIMIT 1`,
    [parcelleId]
  );
  return row ? mapGeometry(row) : null;
}

export type SaveCaptureResult = {
  geometry: GeometryVersion;
  evaluation: CaptureEvaluation;
  mappingStatus: string;
};

/**
 * Stores one capture as a new geometry version and updates the plot (measured area, method,
 * mapping status), both queued for sync in the same transaction. Rules are evaluated again
 * here against the stored declared area, so the screen cannot bypass them.
 */
export async function saveParcelCapture(
  accountId: string,
  parcelleId: string,
  draft: CaptureDraft,
  options: EvaluateOptions = {}
): Promise<SaveCaptureResult> {
  const db = await getDatabase();
  const ts = nowIso();
  const id = newId();
  let result: SaveCaptureResult | null = null;

  await runTransaction(db, async (tx) => {
    const parcelle = await readParcelle(tx, parcelleId);
    const evaluation = evaluateCapture(draft, parcelle.superficie_declaree_ha, options);
    if (!evaluation.storable) {
      const first = evaluation.issues.find((i) => i.severity === 'error');
      throw new Error(first?.message ?? 'Relevé inutilisable.');
    }
    const feature = buildParcelFeature(draft, evaluation, { parcelleId, capturedAt: ts });
    const mappingStatus = mappingStatusAfterCapture(draft.mode, evaluation);
    const reviewStatus: GeometryReviewStatus = evaluation.ready ? 'pending_validation' : 'not_submitted';
    const pointCount = draft.mode === 'point' ? draft.point?.sampleCount ?? null : draft.vertices.length;
    const areaHa =
      isContourMode(draft.mode) && evaluation.areaHa != null
        ? Math.round(evaluation.areaHa * 10_000) / 10_000
        : null;

    const geometryRow: GeometryDbRow = {
      id,
      account_id: accountId,
      parcelle_id: parcelleId,
      site_id: parcelle.site_id,
      geojson: JSON.stringify(feature),
      mode: draft.mode,
      area_ha: areaHa,
      point_count: pointCount,
      accuracy_m: evaluation.accuracyM == null ? null : Math.round(evaluation.accuracyM * 10) / 10,
      flags_json: JSON.stringify(evaluation.issues.map((i) => i.code)),
      review_status: reviewStatus,
      validated_by: null,
      validated_at: null,
      created_at: ts,
      updated_at: ts,
      author_id: accountId,
      revision: 1,
    };
    await tx.runAsync(
      `INSERT INTO geometry_versions (
        id, account_id, parcelle_id, site_id, geojson, mode, area_ha, point_count, accuracy_m,
        flags_json, review_status, validated_by, validated_at, created_at, updated_at,
        author_id, revision
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, NULL, ?, ?, ?, 1)`,
      [
        id,
        accountId,
        parcelleId,
        parcelle.site_id,
        geometryRow.geojson,
        draft.mode,
        areaHa,
        pointCount,
        geometryRow.accuracy_m,
        geometryRow.flags_json,
        reviewStatus,
        ts,
        ts,
        accountId,
      ]
    );

    // A point measures no area: the measured area is the latest capture's, so it is cleared.
    const revision = parcelle.revision + 1;
    const updatedParcelle: ParcelleRow = {
      ...parcelle,
      superficie_mesuree_ha: areaHa,
      methode_mesure: MEASUREMENT_METHOD[draft.mode],
      mapping_status: mappingStatus,
      revision,
    };
    await tx.runAsync(
      `UPDATE parcelles SET superficie_mesuree_ha = ?, methode_mesure = ?, mapping_status = ?,
         updated_at = ?, revision = ?
       WHERE id = ?`,
      [areaHa, updatedParcelle.methode_mesure, mappingStatus, ts, revision, parcelleId]
    );

    await enqueueOutboxInTx(
      tx,
      accountId,
      'geometry_version',
      id,
      'create',
      geometryPayload(geometryRow),
      1
    );
    await enqueueOutboxInTx(
      tx,
      accountId,
      'parcelle',
      parcelleId,
      'update',
      parcellePayload(updatedParcelle, id),
      revision
    );

    result = { geometry: mapGeometry(geometryRow), evaluation, mappingStatus };
  });

  if (!result) throw new Error('Échec de l’enregistrement du relevé.');
  return result;
}

/**
 * Marks the plot's latest geometry as validated. Only for RESPONSABLE_SITE / ADMIN, only on
 * the version that is pending validation (a newer capture has to be validated on its own).
 */
export async function validateParcelMapping(
  accountId: string,
  role: UserRole | null | undefined,
  parcelleId: string,
  geometryId: string
): Promise<void> {
  if (!canValidateMapping(role)) {
    throw new Error('Seuls le responsable de site et l’administrateur peuvent valider un relevé.');
  }
  const db = await getDatabase();
  const ts = nowIso();

  await runTransaction(db, async (tx) => {
    const parcelle = await readParcelle(tx, parcelleId);
    const latest = await tx.getFirstAsync<GeometryDbRow>(
      `SELECT * FROM geometry_versions WHERE parcelle_id = ? ORDER BY created_at DESC LIMIT 1`,
      [parcelleId]
    );
    if (!latest || latest.id !== geometryId) {
      throw new Error('Un relevé plus récent existe : rouvrez la parcelle.');
    }
    if (latest.review_status !== 'pending_validation' || parcelle.mapping_status !== 'pending_validation') {
      throw new Error('Ce relevé n’est pas en attente de validation.');
    }

    const geoRevision = latest.revision + 1;
    const validatedRow: GeometryDbRow = {
      ...latest,
      review_status: 'validated',
      validated_by: accountId,
      validated_at: ts,
      updated_at: ts,
      revision: geoRevision,
    };
    await tx.runAsync(
      `UPDATE geometry_versions
       SET review_status = 'validated', validated_by = ?, validated_at = ?, updated_at = ?, revision = ?
       WHERE id = ?`,
      [accountId, ts, ts, geoRevision, geometryId]
    );

    const revision = parcelle.revision + 1;
    await tx.runAsync(
      `UPDATE parcelles SET mapping_status = 'validated', updated_at = ?, revision = ? WHERE id = ?`,
      [ts, revision, parcelleId]
    );

    await enqueueOutboxInTx(
      tx,
      accountId,
      'geometry_version',
      geometryId,
      'update',
      geometryPayload(validatedRow),
      geoRevision
    );
    await enqueueOutboxInTx(
      tx,
      accountId,
      'parcelle',
      parcelleId,
      'update',
      parcellePayload({ ...parcelle, mapping_status: 'validated', revision }, geometryId),
      revision
    );
  });
}

export type MappingListItem = {
  id: string;
  code: string;
  name: string;
  planteurId: string;
  planteurName: string;
  siteId: string;
  superficieDeclareeHa: number | null;
  superficieMesureeHa: number | null;
  mappingStatus: string;
};

/** Active plots of a site with their mapping status, the ones waiting for action first. */
export async function listParcellesForMapping(siteId: string | null): Promise<MappingListItem[]> {
  const db = await getDatabase();
  const rows = await db.getAllAsync<{
    id: string;
    code: string;
    name: string;
    planteur_id: string;
    nom: string | null;
    prenoms: string | null;
    site_id: string;
    superficie_declaree_ha: number | null;
    superficie_mesuree_ha: number | null;
    mapping_status: string;
  }>(
    `SELECT p.id, p.code, p.name, p.planteur_id, pl.nom, pl.prenoms, p.site_id,
            p.superficie_declaree_ha, p.superficie_mesuree_ha, p.mapping_status
     FROM parcelles p
     LEFT JOIN planteurs pl ON pl.id = p.planteur_id
     WHERE p.status = 'active' AND (? IS NULL OR p.site_id = ?)
     ORDER BY CASE p.mapping_status
                WHEN 'pending_validation' THEN 0
                WHEN 'not_started' THEN 1
                WHEN 'point_only' THEN 2
                WHEN 'contour_draft' THEN 2
                WHEN 'contour_complete' THEN 2
                ELSE 3
              END, p.code`,
    [siteId, siteId]
  );
  return rows.map((r) => ({
    id: r.id,
    code: r.code,
    name: r.name,
    planteurId: r.planteur_id,
    planteurName: [r.prenoms, r.nom].filter(Boolean).join(' ').trim(),
    siteId: r.site_id,
    superficieDeclareeHa: r.superficie_declaree_ha,
    superficieMesureeHa: r.superficie_mesuree_ha,
    mappingStatus: r.mapping_status,
  }));
}

export type SiteMapPlot = MappingListItem & {
  feature: ParcelFeature | null;
  geometryMode: CaptureMode | null;
  geometryAreaHa: number | null;
  accuracyM: number | null;
  capturedAt: string | null;
  reviewStatus: GeometryReviewStatus | null;
};

/**
 * Active plots of a site (all sites when null) with their latest geometry, for the site map
 * and the GeoJSON / KML export. Plots never mapped come back with `feature: null`.
 */
export async function listSiteMapPlots(siteId: string | null): Promise<SiteMapPlot[]> {
  const items = await listParcellesForMapping(siteId);
  if (items.length === 0) return [];
  const db = await getDatabase();
  const rows = await db.getAllAsync<GeometryDbRow>(
    `SELECT g.* FROM geometry_versions g
     JOIN parcelles p ON p.id = g.parcelle_id
     WHERE p.status = 'active' AND (? IS NULL OR p.site_id = ?)
       AND g.created_at = (SELECT MAX(g2.created_at) FROM geometry_versions g2 WHERE g2.parcelle_id = g.parcelle_id)`,
    [siteId, siteId]
  );
  const latest = new Map<string, GeometryVersion>();
  for (const row of rows) latest.set(row.parcelle_id, mapGeometry(row));
  // Plots not mapped yet still show where the plantation is, when its position was taken.
  const positionRows = await db.getAllAsync<{ id: string; position_json: string | null }>(
    `SELECT id, position_json FROM parcelles
     WHERE status = 'active' AND position_json IS NOT NULL AND (? IS NULL OR site_id = ?)`,
    [siteId, siteId]
  );
  const positions = new Map(positionRows.map((r) => [r.id, parsePlantationPosition(r.position_json)]));
  return items.map((item) => {
    const g = latest.get(item.id) ?? null;
    const position = g?.feature ? null : positions.get(item.id) ?? null;
    return {
      ...item,
      feature: g?.feature ?? (position ? plantationPositionFeature(position) : null),
      geometryMode: g?.mode ?? null,
      geometryAreaHa: g?.areaHa ?? null,
      accuracyM: g?.accuracyM ?? position?.accuracyM ?? null,
      capturedAt: g?.createdAt ?? (position?.capturedAt || null),
      reviewStatus: g?.reviewStatus ?? null,
    };
  });
}
