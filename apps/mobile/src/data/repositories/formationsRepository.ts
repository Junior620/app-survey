import { getDatabase, newId, nowIso, runTransaction } from '../db';
import { enqueueOutboxInTx } from './outboxRepository';
import { listSiteCooperatives } from './siteCooperativesRepository';
import { computeTrainingRates, type TrainingRates } from '../../training/trainingStats';

export type AttendanceStatus = 'not_marked' | 'present' | 'absent' | 'excused';

export type FormationRow = {
  id: string;
  title: string;
  theme: string;
  status: string;
  objectives: string | null;
  lieu: string | null;
  formateur: string | null;
  starts_at: string | null;
  site_id: string;
};

export type SeanceRow = {
  id: string;
  formation_id: string;
  starts_at: string;
  ends_at: string | null;
  lieu: string | null;
  status: string;
  comment: string | null;
};

export type ParticipationRow = {
  id: string;
  seance_id: string;
  planteur_id: string;
  attendance: AttendanceStatus;
  marked_at: string | null;
  marked_by_agent_id: string | null;
  code: string;
  nom: string;
  prenoms: string;
};

export async function listFormations(accountId: string, siteId: string): Promise<FormationRow[]> {
  const db = await getDatabase();
  return db.getAllAsync<FormationRow>(
    `SELECT id, title, theme, status, objectives, lieu, formateur, starts_at, site_id
     FROM formations WHERE site_id = ? AND status != 'deleted'
     ORDER BY created_at DESC`,
    [siteId]
  );
}

export async function getFormation(
  accountId: string,
  formationId: string
): Promise<FormationRow | null> {
  const db = await getDatabase();
  return (
    (await db.getFirstAsync<FormationRow>(
      `SELECT id, title, theme, status, objectives, lieu, formateur, starts_at, site_id
       FROM formations WHERE id = ?`,
      [formationId]
    )) ?? null
  );
}

export async function createFormation(
  accountId: string,
  input: {
    siteId: string;
    title: string;
    theme: string;
    objectives?: string | null;
    lieu?: string | null;
    formateur?: string | null;
  }
) {
  const db = await getDatabase();
  const id = newId();
  const ts = nowIso();
  const payload = { id, ...input, status: 'planned', revision: 1 };
  await runTransaction(db, async (tx) => {
    await tx.runAsync(
      `INSERT INTO formations (
        id, account_id, site_id, title, theme, objectives, lieu, formateur,
        status, starts_at, ends_at, created_at, updated_at, revision
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'planned', ?, NULL, ?, ?, 1)`,
      [
        id,
        accountId,
        input.siteId,
        input.title.trim(),
        input.theme,
        input.objectives ?? null,
        input.lieu ?? null,
        input.formateur ?? null,
        ts,
        ts,
        ts,
      ]
    );
    await enqueueOutboxInTx(tx, accountId, 'formation', id, 'create', payload, 1);
  });
  return id;
}

export async function updateFormation(
  accountId: string,
  formationId: string,
  input: {
    title: string;
    theme: string;
    objectives?: string | null;
    lieu?: string | null;
    formateur?: string | null;
    startsAt?: string | null;
  }
) {
  const db = await getDatabase();
  const ts = nowIso();
  await runTransaction(db, async (tx) => {
    const row = await tx.getFirstAsync<{ revision: number; status: string }>(
      `SELECT revision, status FROM formations WHERE id = ?`,
      [formationId]
    );
    if (!row) throw new Error('Formation introuvable');
    if (row.status === 'cancelled') {
      throw new Error('Impossible de modifier une formation annulée.');
    }
    const revision = row.revision + 1;
    const payload = {
      id: formationId,
      title: input.title.trim(),
      theme: input.theme,
      objectives: input.objectives ?? null,
      lieu: input.lieu ?? null,
      formateur: input.formateur ?? null,
      startsAt: input.startsAt ?? null,
      revision,
    };
    await tx.runAsync(
      `UPDATE formations SET title = ?, theme = ?, objectives = ?, lieu = ?, formateur = ?,
       starts_at = COALESCE(?, starts_at), updated_at = ?, revision = ?
       WHERE id = ?`,
      [
        payload.title,
        payload.theme,
        payload.objectives,
        payload.lieu,
        payload.formateur,
        payload.startsAt,
        ts,
        revision,
        formationId,
      ]
    );
    await enqueueOutboxInTx(tx, accountId, 'formation', formationId, 'update', payload, revision);
  });
}

export async function updateSeance(
  accountId: string,
  seanceId: string,
  input: { startsAt: string; endsAt?: string | null; lieu?: string | null }
) {
  const db = await getDatabase();
  const ts = nowIso();
  await runTransaction(db, async (tx) => {
    const row = await tx.getFirstAsync<{ revision: number; status: string }>(
      `SELECT revision, status FROM seances WHERE id = ?`,
      [seanceId]
    );
    if (!row) throw new Error('Séance introuvable');
    if (row.status === 'closed') {
      throw new Error('Impossible de modifier une séance clôturée.');
    }
    const revision = row.revision + 1;
    const payload = {
      id: seanceId,
      startsAt: input.startsAt,
      endsAt: input.endsAt ?? null,
      lieu: input.lieu ?? null,
      revision,
    };
    await tx.runAsync(
      `UPDATE seances SET starts_at = ?, ends_at = COALESCE(?, ends_at), lieu = ?, updated_at = ?, revision = ?
       WHERE id = ?`,
      [payload.startsAt, payload.endsAt, payload.lieu, ts, revision, seanceId]
    );
    await enqueueOutboxInTx(tx, accountId, 'seance', seanceId, 'update', payload, revision);
  });
}

export async function cancelFormation(accountId: string, formationId: string) {
  const db = await getDatabase();
  const ts = nowIso();
  await runTransaction(db, async (tx) => {
    const row = await tx.getFirstAsync<{ revision: number }>(
      `SELECT revision FROM formations WHERE id = ?`,
      [formationId]
    );
    if (!row) throw new Error('Formation introuvable');
    // Refuse hard delete if participations exist
    const hasPresence = await tx.getFirstAsync<{ c: number }>(
      `SELECT COUNT(*) as c FROM participations p
       JOIN seances s ON s.id = p.seance_id
       WHERE s.formation_id = ? AND p.attendance != 'not_marked'`,
      [formationId]
    );
    if ((hasPresence?.c ?? 0) > 0) {
      const revision = row.revision + 1;
      await tx.runAsync(
        `UPDATE formations SET status = 'cancelled', updated_at = ?, revision = ? WHERE id = ?`,
        [ts, revision, formationId]
      );
      await enqueueOutboxInTx(
        tx,
        accountId,
        'formation',
        formationId,
        'archive',
        { id: formationId, status: 'cancelled' },
        revision
      );
      return;
    }
    const revision = row.revision + 1;
    await tx.runAsync(
      `UPDATE formations SET status = 'cancelled', updated_at = ?, revision = ? WHERE id = ?`,
      [ts, revision, formationId]
    );
    await enqueueOutboxInTx(
      tx,
      accountId,
      'formation',
      formationId,
      'archive',
      { id: formationId, status: 'cancelled' },
      revision
    );
  });
}

export async function listSeances(accountId: string, formationId: string): Promise<SeanceRow[]> {
  const db = await getDatabase();
  return db.getAllAsync<SeanceRow>(
    `SELECT id, formation_id, starts_at, ends_at, lieu, status, comment
     FROM seances WHERE formation_id = ? ORDER BY starts_at DESC`,
    [formationId]
  );
}

export async function getSeance(accountId: string, seanceId: string): Promise<SeanceRow | null> {
  const db = await getDatabase();
  return (
    (await db.getFirstAsync<SeanceRow>(
      `SELECT id, formation_id, starts_at, ends_at, lieu, status, comment
       FROM seances WHERE id = ?`,
      [seanceId]
    )) ?? null
  );
}

export async function createSeance(
  accountId: string,
  input: {
    formationId: string;
    startsAt: string;
    lieu?: string | null;
    /** Cooperative where the session takes place (kept in the synced payload). */
    siteCooperativeId?: string | null;
  }
) {
  const db = await getDatabase();
  const id = newId();
  const ts = nowIso();
  const payload = { id, ...input, status: 'planned', revision: 1 };
  await runTransaction(db, async (tx) => {
    await tx.runAsync(
      `INSERT INTO seances (
        id, account_id, formation_id, starts_at, ends_at, lieu, status, comment,
        created_at, updated_at, revision
      ) VALUES (?, ?, ?, ?, NULL, ?, 'planned', NULL, ?, ?, 1)`,
      [id, accountId, input.formationId, input.startsAt, input.lieu ?? null, ts, ts]
    );
    await enqueueOutboxInTx(tx, accountId, 'seance', id, 'create', payload, 1);
    // Move parent formation to in_progress when first seance created
    await tx.runAsync(
      `UPDATE formations SET status = CASE WHEN status = 'planned' THEN 'in_progress' ELSE status END,
       updated_at = ? WHERE id = ?`,
      [ts, input.formationId]
    );
  });
  return id;
}

export async function closeSeance(accountId: string, seanceId: string, comment: string | null) {
  const db = await getDatabase();
  const ts = nowIso();
  await runTransaction(db, async (tx) => {
    const row = await tx.getFirstAsync<{ revision: number }>(
      `SELECT revision FROM seances WHERE id = ?`,
      [seanceId]
    );
    if (!row) throw new Error('Séance introuvable');
    const revision = row.revision + 1;
    await tx.runAsync(
      `UPDATE seances SET status = 'closed', ends_at = ?, comment = ?, updated_at = ?, revision = ?
       WHERE id = ?`,
      [ts, comment, ts, revision, seanceId]
    );
    await enqueueOutboxInTx(
      tx,
      accountId,
      'seance',
      seanceId,
      'update',
      { id: seanceId, status: 'closed', comment },
      revision
    );
  });
}

export async function listParticipations(
  accountId: string,
  seanceId: string
): Promise<ParticipationRow[]> {
  const db = await getDatabase();
  return db.getAllAsync<ParticipationRow>(
    `SELECT p.id, p.seance_id, p.planteur_id, p.attendance, p.marked_at, p.marked_by_agent_id,
            pl.code, pl.nom, pl.prenoms
     FROM participations p
     JOIN planteurs pl ON pl.id = p.planteur_id
     WHERE p.seance_id = ? AND p.attendance = 'present'
     ORDER BY pl.nom, pl.prenoms`,
    [seanceId]
  );
}

/**
 * Pointage: selecting a planter marks them present. A planter removed earlier (back to
 * not_marked) is marked present again. Unique per seance+planteur.
 */
export async function addParticipant(
  accountId: string,
  seanceId: string,
  planteurId: string,
  agentId: string = accountId
): Promise<{ ok: true } | { ok: false; reason: 'duplicate' }> {
  const db = await getDatabase();
  const existing = await db.getFirstAsync<{ id: string; attendance: string }>(
    `SELECT id, attendance FROM participations WHERE seance_id = ? AND planteur_id = ?`,
    [seanceId, planteurId]
  );
  if (existing) {
    if (existing.attendance === 'present') return { ok: false, reason: 'duplicate' };
    await setAttendance(accountId, existing.id, 'present', agentId);
    return { ok: true };
  }

  const id = newId();
  const ts = nowIso();
  const payload = {
    id,
    seanceId,
    planteurId,
    attendance: 'present' as const,
    markedAt: ts,
    markedByAgentId: agentId,
    revision: 1,
  };
  await runTransaction(db, async (tx) => {
    await tx.runAsync(
      `INSERT INTO participations (
        id, account_id, seance_id, planteur_id, attendance, marked_at, marked_by_agent_id,
        created_at, updated_at, revision
      ) VALUES (?, ?, ?, ?, 'present', ?, ?, ?, ?, 1)`,
      [id, accountId, seanceId, planteurId, ts, agentId, ts, ts]
    );
    await enqueueOutboxInTx(tx, accountId, 'participation', id, 'create', payload, 1);
  });
  return { ok: true };
}

/** Undoes a selection made by mistake: the planter is no longer counted present. */
export async function removeParticipant(accountId: string, participationId: string, agentId: string) {
  await setAttendance(accountId, participationId, 'not_marked', agentId);
}

export async function setAttendance(
  accountId: string,
  participationId: string,
  attendance: AttendanceStatus,
  agentId: string
) {
  const db = await getDatabase();
  const ts = nowIso();
  await runTransaction(db, async (tx) => {
    const row = await tx.getFirstAsync<{ revision: number }>(
      `SELECT revision FROM participations WHERE id = ?`,
      [participationId]
    );
    if (!row) throw new Error('Participation introuvable');
    const revision = row.revision + 1;
    const markedAt = attendance === 'not_marked' ? null : ts;
    const markedBy = attendance === 'not_marked' ? null : agentId;
    await tx.runAsync(
      `UPDATE participations SET attendance = ?, marked_at = ?, marked_by_agent_id = ?,
       updated_at = ?, revision = ? WHERE id = ?`,
      [attendance, markedAt, markedBy, ts, revision, participationId]
    );
    await enqueueOutboxInTx(
      tx,
      accountId,
      'participation',
      participationId,
      'update',
      { id: participationId, attendance },
      revision
    );
  });
}

export async function getAttendanceSummary(accountId: string, seanceId: string) {
  const db = await getDatabase();
  const row = await db.getFirstAsync<{
    total: number;
    present: number;
    absent: number;
    excused: number;
    not_marked: number;
  }>(
    `SELECT
      COUNT(*) as total,
      SUM(CASE WHEN attendance = 'present' THEN 1 ELSE 0 END) as present,
      SUM(CASE WHEN attendance = 'absent' THEN 1 ELSE 0 END) as absent,
      SUM(CASE WHEN attendance = 'excused' THEN 1 ELSE 0 END) as excused,
      SUM(CASE WHEN attendance = 'not_marked' THEN 1 ELSE 0 END) as not_marked
     FROM participations WHERE seance_id = ?`,
    [seanceId]
  );
  return {
    total: row?.total ?? 0,
    present: row?.present ?? 0,
    absent: row?.absent ?? 0,
    excused: row?.excused ?? 0,
    notMarked: row?.not_marked ?? 0,
  };
}

export async function listPlanteursForSiteNotInSeance(
  accountId: string,
  siteId: string,
  seanceId: string
) {
  const db = await getDatabase();
  return db.getAllAsync<{ id: string; code: string; nom: string; prenoms: string }>(
    `SELECT id, code, nom, prenoms FROM planteurs
     WHERE site_id = ? AND status = 'active'
       AND id NOT IN (
         SELECT planteur_id FROM participations WHERE seance_id = ? AND attendance = 'present'
       )
     ORDER BY nom, prenoms`,
    [siteId, seanceId]
  );
}

/**
 * Participation rates of a site: overall, per cooperative and per theme. Counts the planters
 * marked present in at least one session of a training that was not cancelled.
 */
export async function getTrainingRates(siteId: string): Promise<TrainingRates> {
  const db = await getDatabase();
  const [planteurs, attendances, cooperatives] = await Promise.all([
    db.getAllAsync<{ id: string; site_cooperative_id: string | null }>(
      `SELECT id, site_cooperative_id FROM planteurs WHERE site_id = ? AND status = 'active'`,
      [siteId]
    ),
    db.getAllAsync<{ planteur_id: string; theme: string }>(
      `SELECT p.planteur_id, f.theme
       FROM participations p
       JOIN seances s ON s.id = p.seance_id
       JOIN formations f ON f.id = s.formation_id
       WHERE f.site_id = ? AND f.status <> 'cancelled' AND p.attendance = 'present'`,
      [siteId]
    ),
    listSiteCooperatives(siteId),
  ]);
  return computeTrainingRates(
    planteurs.map((p) => ({ id: p.id, cooperativeId: p.site_cooperative_id })),
    attendances.map((a) => ({ planteurId: a.planteur_id, theme: a.theme })),
    cooperatives.map((c) => ({ id: c.id, name: c.name }))
  );
}

export type PlanterTraining = {
  seanceId: string;
  siteId: string;
  formationTitle: string;
  theme: string;
  startsAt: string | null;
  seanceStatus: string;
};

/** Training sessions where the planter was marked present, most recent first. */
export async function listTrainingsForPlanteur(planteurId: string): Promise<PlanterTraining[]> {
  const db = await getDatabase();
  const rows = await db.getAllAsync<{
    seance_id: string;
    site_id: string;
    title: string;
    theme: string;
    starts_at: string | null;
    status: string;
  }>(
    `SELECT s.id AS seance_id, f.site_id, f.title, f.theme, s.starts_at, s.status
     FROM participations p
     JOIN seances s ON s.id = p.seance_id
     JOIN formations f ON f.id = s.formation_id
     WHERE p.planteur_id = ? AND p.attendance = 'present'
     ORDER BY s.starts_at DESC`,
    [planteurId]
  );
  return rows.map((r) => ({
    seanceId: r.seance_id,
    siteId: r.site_id,
    formationTitle: r.title,
    theme: r.theme,
    startsAt: r.starts_at,
    seanceStatus: r.status,
  }));
}
