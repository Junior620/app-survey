import * as FileSystem from 'expo-file-system/legacy';
import { getDatabase } from '../db';
import { saveAttachmentFromUri } from './attachmentsRepository';

/**
 * The planter signs once, when registered. The signature is an attachment of the planter and
 * stands for the consent signature of every survey of that planter.
 */
export const PLANTER_SIGNATURE_ENTITY = 'planteur_signature';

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
