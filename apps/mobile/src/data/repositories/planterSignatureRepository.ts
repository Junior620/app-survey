import * as FileSystem from 'expo-file-system/legacy';
import { getDatabase } from '../db';
import { absolutePathFor, saveAttachmentFromUri } from './attachmentsRepository';

/**
 * The planter signs and is photographed once, when registered. Both are attachments of the
 * planter and stand for the consent signature and photo of every survey of that planter.
 * When they were not taken at registration, the consent asks for them.
 */
export const PLANTER_SIGNATURE_ENTITY = 'planteur_signature';
export const PLANTER_PHOTO_ENTITY = 'planteur_photo';

export async function hasPlanterPhoto(planteurId: string): Promise<boolean> {
  const db = await getDatabase();
  const row = await db.getFirstAsync<{ n: number }>(
    `SELECT COUNT(*) AS n FROM attachments WHERE entity_type = ? AND entity_id = ?`,
    [PLANTER_PHOTO_ENTITY, planteurId]
  );
  return (row?.n ?? 0) > 0;
}

/** The planter's photo taken at registration (latest one), as a local file URI, or null. */
export async function getPlanterPhotoUri(planteurId: string): Promise<string | null> {
  const db = await getDatabase();
  const row = await db.getFirstAsync<{ relative_path: string | null }>(
    `SELECT relative_path FROM attachments WHERE entity_type = ? AND entity_id = ?
     ORDER BY added_at DESC LIMIT 1`,
    [PLANTER_PHOTO_ENTITY, planteurId]
  );
  if (!row?.relative_path) return null;
  const uri = absolutePathFor(row.relative_path);
  const info = await FileSystem.getInfoAsync(uri).catch(() => null);
  return info?.exists ? uri : null;
}

export async function savePlanterPhoto(accountId: string, planteurId: string, uri: string): Promise<void> {
  await saveAttachmentFromUri({
    accountId,
    authorId: accountId,
    entityType: PLANTER_PHOTO_ENTITY,
    entityId: planteurId,
    sourceUri: uri,
    mimeType: 'image/jpeg',
    caption: 'planteur-photo',
    accessLevel: 'restricted_protection',
  });
}

export async function hasPlanterSignature(planteurId: string): Promise<boolean> {
  const db = await getDatabase();
  const row = await db.getFirstAsync<{ n: number }>(
    `SELECT COUNT(*) AS n FROM attachments WHERE entity_type = ? AND entity_id = ?`,
    [PLANTER_SIGNATURE_ENTITY, planteurId]
  );
  return (row?.n ?? 0) > 0;
}

export async function savePlanterSignature(accountId: string, planteurId: string, svg: string): Promise<void> {
  const base = FileSystem.cacheDirectory ?? FileSystem.documentDirectory ?? '';
  const path = `${base}planteur-signature-${planteurId}.svg`;
  await FileSystem.writeAsStringAsync(path, svg);
  await saveAttachmentFromUri({
    accountId,
    authorId: accountId,
    entityType: PLANTER_SIGNATURE_ENTITY,
    entityId: planteurId,
    sourceUri: path,
    mimeType: 'image/svg+xml',
    caption: 'planteur-signature',
    accessLevel: 'restricted_protection',
  });
}
