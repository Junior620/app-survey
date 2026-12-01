import { getDatabase, newId, nowIso, runTransaction } from '../db';
import { enqueueOutboxInTx } from './outboxRepository';
import {
  mapFeatureInputError,
  parseMapFeatureGeometry,
  parseMapFeatureType,
  type MapFeature,
  type MapFeatureInput,
} from '../../mapping/mapFeatures';

type Row = {
  id: string;
  site_id: string | null;
  planteur_id: string | null;
  parcelle_id: string | null;
  feature_type: string;
  label: string;
  geojson: string;
  accuracy_m: number | null;
  altitude_m: number | null;
  captured_at: string | null;
  revision: number;
  created_at: string;
};

const COLUMNS = `id, site_id, planteur_id, parcelle_id, feature_type, label, geojson, accuracy_m, altitude_m,
  captured_at, revision, created_at`;

function mapRow(row: Row): MapFeature | null {
  const geometry = parseMapFeatureGeometry(row.geojson);
  if (!geometry) return null;
  return {
    id: row.id,
    siteId: row.site_id,
    planteurId: row.planteur_id,
    parcelleId: row.parcelle_id,
    featureType: parseMapFeatureType(row.feature_type),
    label: row.label,
    geometry,
    accuracyM: row.accuracy_m,
    altitudeM: row.altitude_m,
    capturedAt: row.captured_at,
    revision: row.revision,
    createdAt: row.created_at,
  };
}

/** Active points of interest and tracks of a site (shared by its agents), or of one planter. */
export async function listMapFeatures(filter: { siteId?: string | null; planteurId?: string | null }): Promise<MapFeature[]> {
  const db = await getDatabase();
  const where: string[] = [`status = 'active'`];
  const args: string[] = [];
  if (filter.planteurId) {
    where.push('planteur_id = ?');
    args.push(filter.planteurId);
  } else if (filter.siteId) {
    where.push('site_id = ?');
    args.push(filter.siteId);
  }
  const rows = await db.getAllAsync<Row>(
    `SELECT ${COLUMNS} FROM map_features WHERE ${where.join(' AND ')} ORDER BY created_at DESC`,
    args
  );
  return rows.map(mapRow).filter((f): f is MapFeature => f != null);
}

export async function getMapFeature(id: string): Promise<MapFeature | null> {
  const db = await getDatabase();
  const row = await db.getFirstAsync<Row>(`SELECT ${COLUMNS} FROM map_features WHERE id = ?`, [id]);
  return row ? mapRow(row) : null;
}

function outboxPayload(f: MapFeature, authorId: string, status: 'active' | 'archived' = 'active') {
  return {
    id: f.id,
    siteId: f.siteId,
    planteurId: f.planteurId,
    parcelleId: f.parcelleId,
    featureType: f.featureType,
    label: f.label,
    geometry: f.geometry,
    accuracyM: f.accuracyM,
    altitudeM: f.altitudeM,
    capturedAt: f.capturedAt,
    authorId,
    status,
    createdAt: f.createdAt,
  };
}

/** Creates a point of interest, or updates it when `id` is given. */
export async function saveMapFeature(accountId: string, input: MapFeatureInput, id?: string): Promise<MapFeature> {
  const error = mapFeatureInputError(input);
  if (error) throw new Error(error);
  const db = await getDatabase();
  const ts = nowIso();
  const existing = id ? await getMapFeature(id) : null;
  const feature: MapFeature = {
    id: existing?.id ?? newId(),
    siteId: input.siteId ?? existing?.siteId ?? null,
    planteurId: input.planteurId ?? null,
    parcelleId: input.parcelleId ?? null,
    featureType: input.featureType,
    label: input.label.trim(),
    geometry: input.geometry!,
    accuracyM: input.accuracyM ?? null,
    altitudeM: input.altitudeM ?? null,
    capturedAt: input.capturedAt ?? ts,
    revision: (existing?.revision ?? 0) + 1,
    createdAt: existing?.createdAt ?? ts,
  };
  await runTransaction(db, async (tx) => {
    await tx.runAsync(
      `INSERT INTO map_features (
        id, account_id, site_id, planteur_id, parcelle_id, feature_type, label, geojson, accuracy_m,
        altitude_m, captured_at, author_id, status, created_at, updated_at, revision
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'active', ?, ?, ?)
      ON CONFLICT(id) DO UPDATE SET
        site_id = excluded.site_id,
        planteur_id = excluded.planteur_id,
        parcelle_id = excluded.parcelle_id,
        feature_type = excluded.feature_type,
        label = excluded.label,
        geojson = excluded.geojson,
        accuracy_m = excluded.accuracy_m,
        altitude_m = excluded.altitude_m,
        captured_at = excluded.captured_at,
        status = 'active',
        updated_at = excluded.updated_at,
        revision = excluded.revision`,
      [
        feature.id,
        accountId,
        feature.siteId,
        feature.planteurId,
        feature.parcelleId,
        feature.featureType,
        feature.label,
        JSON.stringify(feature.geometry),
        feature.accuracyM,
        feature.altitudeM,
        feature.capturedAt,
        accountId,
        feature.createdAt,
        ts,
        feature.revision,
      ]
    );
    await enqueueOutboxInTx(
      tx,
      accountId,
      'map_feature',
      feature.id,
      existing ? 'update' : 'create',
      outboxPayload(feature, accountId),
      feature.revision
    );
  });
  return feature;
}

/** Archives a point of interest (kept on the server, hidden everywhere). */
export async function archiveMapFeature(accountId: string, id: string): Promise<void> {
  const existing = await getMapFeature(id);
  if (!existing) return;
  const db = await getDatabase();
  const ts = nowIso();
  const revision = existing.revision + 1;
  await runTransaction(db, async (tx) => {
    await tx.runAsync(`UPDATE map_features SET status = 'archived', updated_at = ?, revision = ? WHERE id = ?`, [
      ts,
      revision,
      id,
    ]);
    await enqueueOutboxInTx(
      tx,
      accountId,
      'map_feature',
      id,
      'archive',
      outboxPayload({ ...existing, revision }, accountId, 'archived'),
      revision
    );
  });
}
