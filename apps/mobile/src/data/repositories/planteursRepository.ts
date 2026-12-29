import { getDatabase, newId, nowIso, runTransaction } from '../db';
import { enqueueOutboxInTx } from './outboxRepository';
import { planteurCooperativeFilter } from '../cooperativeFilter';
import { sortByPlanterName } from '../../utils/planterSort';
import { parsePlantationPosition, type PlantationPosition } from '../../mapping/plantationPosition';
import { nextParcelleIndex, nextPlanteurCode, parcelleCode, parcelleName, planteurCodePrefix } from '../planteurCode';

export type PlanteurCreateInput = {
  code: string;
  nom: string;
  prenoms: string;
  telephone?: string | null;
  siteId: string;
  secteurId: string;
  /** Cooperative of the site the planter belongs to (site_cooperatives). */
  siteCooperativeId?: string | null;
  villageId?: string | null;
  idDocumentAvailability?: 'provided' | 'not_available' | 'not_collected';
  /** Age in years, given at registration. */
  age?: number | null;
  /** Education level code (see PLANTER_EDUCATION_LEVELS). */
  niveauScolarite?: string | null;
  /** Year of birth, e.g. 1978. */
  anneeNaissance?: number | null;
  /** Village typed by the agent. */
  villageNom?: string | null;
  /** Sex: 'M' (homme) or 'F' (femme). */
  sexe?: PlanterSex | null;
  /** National identity card (CNI) number, optional. */
  idDocumentNumber?: string | null;
};

export type PlanterSex = 'M' | 'F';

/** « Homme » / « Femme » shown for the stored sex code. */
export function planterSexLabel(sexe: string | null | undefined): string | null {
  if (sexe === 'M') return 'Homme';
  if (sexe === 'F') return 'Femme';
  return null;
}

export type PlanteurListItem = {
  id: string;
  code: string;
  nom: string;
  prenoms: string;
  telephone: string | null;
  siteId: string;
  secteurId: string;
  siteCooperativeId: string | null;
  status: string;
};

export type PlanteurDetail = PlanteurListItem & {
  villageId: string | null;
  idDocumentAvailability: string;
  idDocumentType: string | null;
  idDocumentNumber: string | null;
  age: number | null;
  niveauScolarite: string | null;
  anneeNaissance: number | null;
  villageNom: string | null;
  sexe: PlanterSex | null;
  createdAt: string;
  updatedAt: string;
  revision: number;
};

export type ParcelleListItem = {
  id: string;
  code: string;
  name: string;
  planteurId: string;
  siteId: string;
  superficieDeclareeHa: number | null;
  superficieMesureeHa: number | null;
  methodeMesure: string | null;
  anneePlantation: number | null;
  mappingStatus: string;
  status: string;
  /** Where the plantation is, taken with « Prendre ma position ici ». */
  position: PlantationPosition | null;
};

type PlanteurDbRow = {
  id: string;
  account_id: string;
  code: string;
  nom: string;
  prenoms: string;
  telephone: string | null;
  village_id: string | null;
  secteur_id: string;
  site_id: string;
  site_cooperative_id: string | null;
  id_document_type: string | null;
  id_document_number: string | null;
  id_document_availability: string;
  status: string;
  created_at: string;
  updated_at: string;
  revision: number;
  age?: number | null;
  niveau_scolarite?: string | null;
  annee_naissance?: number | null;
  village_nom?: string | null;
  sexe?: string | null;
};

type ParcelleDbRow = {
  id: string;
  account_id: string;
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
  position_json?: string | null;
  created_at: string;
  updated_at: string;
  revision: number;
};

function cleanText(value: string | null | undefined): string | null {
  const t = value?.trim();
  return t ? t : null;
}

function mapPlanteur(row: PlanteurDbRow): PlanteurDetail {
  return {
    id: row.id,
    code: row.code,
    nom: row.nom,
    prenoms: row.prenoms,
    telephone: row.telephone,
    siteId: row.site_id,
    secteurId: row.secteur_id,
    siteCooperativeId: row.site_cooperative_id ?? null,
    villageId: row.village_id,
    idDocumentAvailability: row.id_document_availability,
    idDocumentType: row.id_document_type,
    idDocumentNumber: row.id_document_number,
    age: row.age ?? null,
    niveauScolarite: row.niveau_scolarite ?? null,
    anneeNaissance: row.annee_naissance ?? null,
    villageNom: row.village_nom ?? null,
    sexe: row.sexe === 'M' || row.sexe === 'F' ? row.sexe : null,
    status: row.status,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    revision: row.revision,
  };
}

function mapParcelle(row: ParcelleDbRow): ParcelleListItem {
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
    status: row.status,
    position: parsePlantationPosition(row.position_json ?? null),
  };
}

export async function findPlanteurDuplicates(
  accountId: string,
  input: { code: string; nom: string; prenoms: string; telephone?: string | null },
  excludeId?: string
) {
  const db = await getDatabase();
  return db.getAllAsync<{ id: string; code: string; nom: string; prenoms: string; match: string }>(
    `SELECT id, code, nom, prenoms,
      CASE
        WHEN lower(code) = lower(?) THEN 'code'
        WHEN telephone IS NOT NULL AND telephone = ? THEN 'telephone'
        WHEN lower(nom) = lower(?) AND lower(prenoms) = lower(?) THEN 'nom'
        ELSE 'other'
      END AS match
     FROM planteurs
     WHERE status = 'active'
       AND (? IS NULL OR id != ?)
       AND (
         lower(code) = lower(?)
         OR (telephone IS NOT NULL AND ? IS NOT NULL AND telephone = ?)
         OR (lower(nom) = lower(?) AND lower(prenoms) = lower(?))
       )
     LIMIT 10`,
    [
      input.code,
      input.telephone ?? null,
      input.nom,
      input.prenoms,
      excludeId ?? null,
      excludeId ?? null,
      input.code,
      input.telephone ?? null,
      input.telephone ?? null,
      input.nom,
      input.prenoms,
    ]
  );
}

export async function listPlanteursForSite(
  accountId: string,
  siteId: string | null,
  query?: string,
  /** Opened cooperative of the site (or NO_COOPERATIVE); null lists the whole site. */
  cooperativeId: string | null = null
): Promise<PlanteurListItem[]> {
  const db = await getDatabase();
  const q = query?.trim().toLowerCase() || null;
  const coop = planteurCooperativeFilter(siteId ? cooperativeId : null);
  const rows = siteId
    ? await db.getAllAsync<PlanteurDbRow>(
        `SELECT * FROM planteurs
         WHERE site_id = ? AND status = 'active' AND ${coop.sql}
           AND (? IS NULL OR lower(code) LIKE '%' || ? || '%'
             OR lower(nom) LIKE '%' || ? || '%'
             OR lower(prenoms) LIKE '%' || ? || '%')
         ORDER BY nom, prenoms`,
        [siteId, ...coop.params, q, q, q, q]
      )
    : await db.getAllAsync<PlanteurDbRow>(
        `SELECT * FROM planteurs
         WHERE status = 'active'
           AND (? IS NULL OR lower(code) LIKE '%' || ? || '%'
             OR lower(nom) LIKE '%' || ? || '%'
             OR lower(prenoms) LIKE '%' || ? || '%')
         ORDER BY nom, prenoms`,
        [q, q, q, q]
      );
  return sortByPlanterName(rows).map((r) => ({
    id: r.id,
    code: r.code,
    nom: r.nom,
    prenoms: r.prenoms,
    telephone: r.telephone,
    siteId: r.site_id,
    secteurId: r.secteur_id,
    siteCooperativeId: r.site_cooperative_id ?? null,
    status: r.status,
  }));
}

export async function getPlanteurById(
  accountId: string,
  planteurId: string
): Promise<PlanteurDetail | null> {
  const db = await getDatabase();
  const row = await db.getFirstAsync<PlanteurDbRow>(
    `SELECT * FROM planteurs WHERE id = ?`,
    [planteurId]
  );
  return row ? mapPlanteur(row) : null;
}

export async function createPlanteur(accountId: string, input: PlanteurCreateInput) {
  const db = await getDatabase();
  const id = newId();
  const ts = nowIso();
  const payload = {
    id,
    accountId,
    ...input,
    telephone: input.telephone ?? null,
    villageId: input.villageId ?? null,
    siteCooperativeId: input.siteCooperativeId ?? null,
    idDocumentAvailability: cleanText(input.idDocumentNumber)
      ? ('provided' as const)
      : input.idDocumentAvailability ?? 'not_collected',
    age: input.age ?? null,
    niveauScolarite: input.niveauScolarite ?? null,
    anneeNaissance: input.anneeNaissance ?? null,
    villageNom: cleanText(input.villageNom),
    sexe: input.sexe ?? null,
    idDocumentType: cleanText(input.idDocumentNumber) ? 'CNI' : null,
    idDocumentNumber: cleanText(input.idDocumentNumber),
    status: 'active' as const,
    revision: 1,
    createdAt: ts,
    updatedAt: ts,
  };

  try {
    await runTransaction(db, async (tx) => {
      await tx.runAsync(
        `INSERT INTO planteurs (
          id, account_id, code, nom, prenoms, telephone, village_id, secteur_id, site_id,
          cooperative_id, site_cooperative_id, id_document_type, id_document_number,
          id_document_availability, age, niveau_scolarite, annee_naissance, village_nom, sexe,
          status, created_at, updated_at, revision
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'active', ?, ?, 1)`,
        [
          id,
          accountId,
          input.code.trim(),
          input.nom.trim(),
          input.prenoms.trim(),
          input.telephone ?? null,
          input.villageId ?? null,
          input.secteurId,
          input.siteId,
          payload.siteCooperativeId,
          payload.idDocumentType,
          payload.idDocumentNumber,
          payload.idDocumentAvailability,
          payload.age,
          payload.niveauScolarite,
          payload.anneeNaissance,
          payload.villageNom,
          payload.sexe,
          ts,
          ts,
        ]
      );
      await enqueueOutboxInTx(tx, accountId, 'planteur', id, 'create', payload, 1);
    });
  } catch (e: unknown) {
    const msg = e instanceof Error ? e.message : String(e);
    if (/UNIQUE|unique/i.test(msg)) {
      throw new Error('Ce code planteur existe déjà pour ce compte.');
    }
    throw new Error(`Échec enregistrement du planteur : ${msg}`);
  }
  return payload;
}

export async function updatePlanteur(
  accountId: string,
  planteurId: string,
  input: {
    code: string;
    nom: string;
    prenoms: string;
    telephone?: string | null;
    secteurId: string;
    /** Omitted: the planter keeps their cooperative. */
    siteCooperativeId?: string | null;
    idDocumentAvailability?: 'provided' | 'not_available' | 'not_collected';
    /** Omitted: the stored value is kept. */
    age?: number | null;
    niveauScolarite?: string | null;
    anneeNaissance?: number | null;
    villageNom?: string | null;
    sexe?: PlanterSex | null;
    idDocumentNumber?: string | null;
  }
): Promise<PlanteurDetail> {
  const db = await getDatabase();
  const ts = nowIso();
  let updated: PlanteurDetail | null = null;

  try {
    await runTransaction(db, async (tx) => {
      const row = await tx.getFirstAsync<PlanteurDbRow>(
        `SELECT * FROM planteurs WHERE id = ?`,
        [planteurId]
      );
      if (!row) throw new Error('Planteur introuvable');
      if (row.status === 'archived') {
        throw new Error('Impossible de modifier un planteur archivé.');
      }

      const revision = row.revision + 1;
      const cni = input.idDocumentNumber === undefined ? row.id_document_number : cleanText(input.idDocumentNumber);
      const idType = cni ? row.id_document_type || 'CNI' : null;
      const idAvail = cni ? 'provided' : input.idDocumentAvailability ?? row.id_document_availability;
      const anneeNaissance = input.anneeNaissance === undefined ? row.annee_naissance ?? null : input.anneeNaissance;
      const villageNom = input.villageNom === undefined ? row.village_nom ?? null : cleanText(input.villageNom);
      const stored = row.sexe === 'M' || row.sexe === 'F' ? row.sexe : null;
      const sexe = input.sexe === undefined ? stored : input.sexe;
      const siteCoop =
        input.siteCooperativeId === undefined ? row.site_cooperative_id ?? null : input.siteCooperativeId;
      const age = input.age === undefined ? row.age ?? null : input.age;
      const niveau = input.niveauScolarite === undefined ? row.niveau_scolarite ?? null : input.niveauScolarite;
      await tx.runAsync(
        `UPDATE planteurs SET code = ?, nom = ?, prenoms = ?, telephone = ?, secteur_id = ?,
         site_cooperative_id = ?, id_document_availability = ?, age = ?, niveau_scolarite = ?,
         id_document_type = ?, id_document_number = ?, annee_naissance = ?, village_nom = ?, sexe = ?,
         updated_at = ?, revision = ?
         WHERE id = ?`,
        [
          input.code.trim(),
          input.nom.trim(),
          input.prenoms.trim(),
          input.telephone ?? null,
          input.secteurId,
          siteCoop,
          idAvail,
          age,
          niveau,
          idType,
          cni,
          anneeNaissance,
          villageNom,
          sexe,
          ts,
          revision,
          planteurId,
        ]
      );

      updated = {
        id: planteurId,
        code: input.code.trim(),
        nom: input.nom.trim(),
        prenoms: input.prenoms.trim(),
        telephone: input.telephone ?? null,
        siteId: row.site_id,
        secteurId: input.secteurId,
        siteCooperativeId: siteCoop,
        villageId: row.village_id,
        idDocumentAvailability: idAvail,
        idDocumentType: idType,
        idDocumentNumber: cni,
        age,
        niveauScolarite: niveau,
        anneeNaissance,
        villageNom,
        sexe,
        status: 'active',
        createdAt: row.created_at,
        updatedAt: ts,
        revision,
      };
      await enqueueOutboxInTx(tx, accountId, 'planteur', planteurId, 'update', updated, revision);
    });
  } catch (e: unknown) {
    if (
      e instanceof Error &&
      (e.message.includes('introuvable') || e.message.includes('archivé'))
    ) {
      throw e;
    }
    const msg = e instanceof Error ? e.message : String(e);
    if (/UNIQUE|unique/i.test(msg)) {
      throw new Error('Ce code planteur existe déjà pour ce compte.');
    }
    throw new Error(`Échec modification du planteur : ${msg}`);
  }
  if (!updated) throw new Error('Échec de la mise à jour');
  return updated;
}

export async function getPlanteurDependencies(accountId: string, planteurId: string) {
  const db = await getDatabase();
  const row = await db.getFirstAsync<{ parcelles: number }>(
    `SELECT COUNT(*) AS parcelles FROM parcelles
     WHERE planteur_id = ? AND status = 'active'`,
    [planteurId]
  );
  return { parcelles: row?.parcelles ?? 0 };
}

export async function archivePlanteur(accountId: string, planteurId: string): Promise<void> {
  const db = await getDatabase();
  const ts = nowIso();

  await runTransaction(db, async (tx) => {
    const row = await tx.getFirstAsync<PlanteurDbRow>(
      `SELECT * FROM planteurs WHERE id = ?`,
      [planteurId]
    );
    if (!row) throw new Error('Planteur introuvable');
    if (row.status === 'archived') throw new Error('Ce planteur est déjà archivé.');

    const revision = row.revision + 1;
    await tx.runAsync(
      `UPDATE planteurs SET status = 'archived', updated_at = ?, revision = ?
       WHERE id = ?`,
      [ts, revision, planteurId]
    );
    await enqueueOutboxInTx(
      tx,
      accountId,
      'planteur',
      planteurId,
      'archive',
      { id: planteurId, status: 'archived' },
      revision
    );
  });
}

export async function listParcellesForPlanteur(
  accountId: string,
  planteurId: string
): Promise<ParcelleListItem[]> {
  const db = await getDatabase();
  const rows = await db.getAllAsync<ParcelleDbRow>(
    `SELECT * FROM parcelles
     WHERE planteur_id = ? AND status = 'active'
     ORDER BY code`,
    [planteurId]
  );
  return rows.map(mapParcelle);
}

export async function getParcelleById(
  accountId: string,
  parcelleId: string
): Promise<ParcelleListItem | null> {
  const db = await getDatabase();
  const row = await db.getFirstAsync<ParcelleDbRow>(
    `SELECT * FROM parcelles WHERE id = ?`,
    [parcelleId]
  );
  return row ? mapParcelle(row) : null;
}

export async function createParcelle(
  accountId: string,
  input: {
    planteurId: string;
    siteId: string;
    code: string;
    name: string;
    superficieDeclareeHa?: number | null;
    anneePlantation?: number | null;
  }
) {
  const db = await getDatabase();
  const id = newId();
  const ts = nowIso();
  const payload = {
    id,
    accountId,
    ...input,
    mappingStatus: 'not_started',
    status: 'active',
    revision: 1,
    createdAt: ts,
    updatedAt: ts,
  };

  try {
    await runTransaction(db, async (tx) => {
      await tx.runAsync(
        `INSERT INTO parcelles (
          id, account_id, planteur_id, site_id, code, name, locality, culture_principale,
          cultures_associees, annee_plantation, superficie_declaree_ha, superficie_mesuree_ha,
          methode_mesure, mapping_status, status, created_at, updated_at, revision
        ) VALUES (?, ?, ?, ?, ?, ?, NULL, 'cacao', NULL, ?, ?, NULL, NULL, 'not_started', 'active', ?, ?, 1)`,
        [
          id,
          accountId,
          input.planteurId,
          input.siteId,
          input.code.trim(),
          input.name.trim(),
          input.anneePlantation ?? null,
          input.superficieDeclareeHa ?? null,
          ts,
          ts,
        ]
      );
      await enqueueOutboxInTx(tx, accountId, 'parcelle', id, 'create', payload, 1);
    });
  } catch (e: unknown) {
    const msg = e instanceof Error ? e.message : String(e);
    if (/UNIQUE|unique/i.test(msg)) {
      throw new Error('Ce code parcelle existe déjà pour ce compte.');
    }
    throw new Error(`Échec enregistrement de la parcelle : ${msg}`);
  }
  return payload;
}

export async function updateParcelle(
  accountId: string,
  parcelleId: string,
  input: {
    code: string;
    name: string;
    superficieDeclareeHa?: number | null;
    anneePlantation?: number | null;
  }
): Promise<ParcelleListItem> {
  const db = await getDatabase();
  const ts = nowIso();
  let updated: ParcelleListItem | null = null;

  try {
    await runTransaction(db, async (tx) => {
      const row = await tx.getFirstAsync<ParcelleDbRow>(
        `SELECT * FROM parcelles WHERE id = ?`,
        [parcelleId]
      );
      if (!row) throw new Error('Parcelle introuvable');
      if (row.status === 'archived') {
        throw new Error('Impossible de modifier une parcelle archivée.');
      }

      const revision = row.revision + 1;
      await tx.runAsync(
        `UPDATE parcelles SET code = ?, name = ?, superficie_declaree_ha = ?, annee_plantation = ?,
         updated_at = ?, revision = ? WHERE id = ?`,
        [
          input.code.trim(),
          input.name.trim(),
          input.superficieDeclareeHa ?? null,
          input.anneePlantation ?? null,
          ts,
          revision,
          parcelleId,
        ]
      );

      updated = {
        id: parcelleId,
        code: input.code.trim(),
        name: input.name.trim(),
        planteurId: row.planteur_id,
        siteId: row.site_id,
        superficieDeclareeHa: input.superficieDeclareeHa ?? null,
        superficieMesureeHa: row.superficie_mesuree_ha,
        methodeMesure: row.methode_mesure,
        anneePlantation: input.anneePlantation ?? null,
        mappingStatus: row.mapping_status,
        status: 'active',
        position: parsePlantationPosition(row.position_json ?? null),
      };
      // The server keeps a validated status only while this id is unchanged (migration 013).
      const geometry = await tx.getFirstAsync<{ id: string }>(
        `SELECT id FROM geometry_versions WHERE parcelle_id = ? ORDER BY created_at DESC LIMIT 1`,
        [parcelleId]
      );
      await enqueueOutboxInTx(
        tx,
        accountId,
        'parcelle',
        parcelleId,
        'update',
        { ...updated, geometryVersionId: geometry?.id ?? null },
        revision
      );
    });
  } catch (e: unknown) {
    if (
      e instanceof Error &&
      (e.message.includes('introuvable') || e.message.includes('archivée'))
    ) {
      throw e;
    }
    const msg = e instanceof Error ? e.message : String(e);
    if (/UNIQUE|unique/i.test(msg)) {
      throw new Error('Ce code parcelle existe déjà pour ce compte.');
    }
    throw new Error(`Échec modification de la parcelle : ${msg}`);
  }
  if (!updated) throw new Error('Échec de la mise à jour');
  return updated;
}

export async function archiveParcelle(accountId: string, parcelleId: string): Promise<void> {
  const db = await getDatabase();
  const ts = nowIso();

  await runTransaction(db, async (tx) => {
    const row = await tx.getFirstAsync<ParcelleDbRow>(
      `SELECT * FROM parcelles WHERE id = ?`,
      [parcelleId]
    );
    if (!row) throw new Error('Parcelle introuvable');
    if (row.status === 'archived') throw new Error('Cette parcelle est déjà archivée.');

    const revision = row.revision + 1;
    await tx.runAsync(
      `UPDATE parcelles SET status = 'archived', updated_at = ?, revision = ?
       WHERE id = ?`,
      [ts, revision, parcelleId]
    );
    await enqueueOutboxInTx(
      tx,
      accountId,
      'parcelle',
      parcelleId,
      'archive',
      { id: parcelleId, status: 'archived' },
      revision
    );
  });
}

/**
 * Suggested code for a new planter of the site: site code then the next number (NKG-0008).
 * Every planter of the phone is counted, archived ones too, since codes stay unique.
 */
export async function suggestPlanteurCode(siteCode: string): Promise<string> {
  const db = await getDatabase();
  const prefix = planteurCodePrefix(siteCode);
  const rows = await db.getAllAsync<{ code: string }>(
    `SELECT code FROM planteurs WHERE upper(code) LIKE ? || '-%'`,
    [prefix]
  );
  return nextPlanteurCode(siteCode, rows.map((r) => r.code));
}

/**
 * Name and code for a new plot of the planter: the next P-number (P3 after P1 and P2) and a code
 * made from the planter code, kept unique among every plot of the phone.
 */
export async function suggestParcelle(planteurId: string): Promise<{ name: string; code: string }> {
  const db = await getDatabase();
  const planteur = await db.getFirstAsync<{ code: string }>(`SELECT code FROM planteurs WHERE id = ?`, [planteurId]);
  const plots = await db.getAllAsync<{ name: string }>(`SELECT name FROM parcelles WHERE planteur_id = ?`, [planteurId]);
  let index = nextParcelleIndex(plots.map((p) => p.name));
  const base = planteur?.code ?? 'PARCELLE';
  for (;;) {
    const code = parcelleCode(base, index);
    const taken = await db.getFirstAsync<{ n: number }>(`SELECT 1 AS n FROM parcelles WHERE code = ?`, [code]);
    if (!taken) return { name: parcelleName(index), code };
    index += 1;
  }
}

/**
 * Records where the plantation is (one GPS reading on the spot). The plot payload carries it,
 * so the server and the other phones of the site receive it with the plot.
 */
export async function setParcellePosition(
  accountId: string,
  parcelleId: string,
  position: PlantationPosition
): Promise<void> {
  const db = await getDatabase();
  const ts = nowIso();
  await runTransaction(db, async (tx) => {
    const row = await tx.getFirstAsync<ParcelleDbRow>(`SELECT * FROM parcelles WHERE id = ?`, [parcelleId]);
    if (!row) throw new Error('Parcelle introuvable');
    if (row.status === 'archived') throw new Error('Parcelle archivée : position impossible.');
    const revision = row.revision + 1;
    await tx.runAsync(
      `UPDATE parcelles SET position_json = ?, updated_at = ?, revision = ? WHERE id = ?`,
      [JSON.stringify(position), ts, revision, parcelleId]
    );
    const geometry = await tx.getFirstAsync<{ id: string }>(
      `SELECT id FROM geometry_versions WHERE parcelle_id = ? ORDER BY created_at DESC LIMIT 1`,
      [parcelleId]
    );
    await enqueueOutboxInTx(
      tx,
      accountId,
      'parcelle',
      parcelleId,
      'update',
      { ...mapParcelle({ ...row, position_json: JSON.stringify(position) }), geometryVersionId: geometry?.id ?? null },
      revision
    );
  });
}

/**
 * Adds what is missing on an imported planter (phone, CNI, year of birth), keeping everything else
 * (sent like any edit). The age follows the year of birth when it was not known.
 */
export async function completePlanteur(
  accountId: string,
  planteurId: string,
  added: { telephone?: string; idDocumentNumber?: string; anneeNaissance?: number }
): Promise<PlanteurDetail> {
  const p = await getPlanteurById(accountId, planteurId);
  if (!p) throw new Error('Planteur introuvable');
  return updatePlanteur(accountId, planteurId, {
    code: p.code,
    nom: p.nom,
    prenoms: p.prenoms,
    telephone: added.telephone ?? p.telephone,
    secteurId: p.secteurId,
    idDocumentNumber: added.idDocumentNumber,
    anneeNaissance: added.anneeNaissance,
    age: added.anneeNaissance != null && p.age == null ? new Date().getFullYear() - added.anneeNaissance : undefined,
  });
}
