import { runTransaction } from '../data/sqliteQueue';
import { caseChanges, HIDDEN_CHANGE } from './caseView';
import { cleanEntry } from './entryRules';
import type { EntryContent, EntryStatus, FieldCase, FieldEntry } from './types';

/**
 * The cases and the entries of one person, in their own encrypted file (vault.ts). Nothing of this is
 * written in the main database, its sync queue or its activity log.
 * `db` is a serialised connection (data/sqliteQueue.ts); node:sqlite takes its place in the tests.
 */
export interface FieldDb {
  execAsync(sql: string): Promise<void>;
  runAsync(sql: string, params: (string | number | null)[]): Promise<unknown>;
  getFirstAsync<T>(sql: string, params: (string | number | null)[]): Promise<T | null>;
  getAllAsync<T>(sql: string, params: (string | number | null)[]): Promise<T[]>;
}

export const FIELD_SCHEMA = `
  CREATE TABLE IF NOT EXISTS cases (
    id TEXT PRIMARY KEY, version INTEGER NOT NULL, stamp TEXT NOT NULL, content TEXT NOT NULL
  );
  CREATE TABLE IF NOT EXISTS entries (
    key TEXT PRIMARY KEY, seq INTEGER NOT NULL, case_id TEXT NOT NULL, child_ref TEXT NOT NULL, type TEXT NOT NULL,
    item TEXT, item_id TEXT, data TEXT NOT NULL, base_version INTEGER NOT NULL, status TEXT NOT NULL,
    message TEXT, changes TEXT NOT NULL DEFAULT '[]', created_at TEXT NOT NULL
  );
  CREATE TABLE IF NOT EXISTS own_versions (
    case_id TEXT NOT NULL, from_version INTEGER NOT NULL, to_version INTEGER NOT NULL, PRIMARY KEY (case_id, from_version)
  );
  CREATE TABLE IF NOT EXISTS meta (key TEXT PRIMARY KEY, value TEXT NOT NULL);
`;

export type PulledCase = { id: string; stamp: string; content: FieldCase | null };
/** CHANGED: the case is not the one the person read. BUSY: this entry has just been sent. ALREADY: one is waiting. */
export type SaveResult = 'OK' | 'CHANGED' | 'GONE' | 'BUSY' | 'ALREADY';

type EntryRow = {
  key: string; case_id: string; child_ref: string; type: string; item_id: string | null; data: string;
  base_version: number; status: EntryStatus; message: string | null; changes: string; created_at: string;
};
const toEntry = (r: EntryRow): FieldEntry =>
  ({
    key: r.key, caseId: r.case_id, childRef: r.child_ref, type: r.type, itemId: r.item_id, data: JSON.parse(r.data), baseVersion: r.base_version,
    status: r.status, message: r.message, changes: JSON.parse(r.changes), createdAt: r.created_at,
  }) as FieldEntry;

/** The visit planned, the question or the measure an entry is about; null for a visit nobody had planned. */
const itemOf = (e: EntryContent) => (e.type === 'fact' ? e.data.key : e.itemId);

export class FieldStore {
  private constructor(private readonly db: FieldDb) {}

  static async open(db: FieldDb): Promise<FieldStore> {
    // A deleted case is overwritten in the file, not only forgotten.
    await db.getFirstAsync('PRAGMA secure_delete = ON', []);
    await db.execAsync(FIELD_SCHEMA);
    return new FieldStore(db);
  }

  async cases(): Promise<FieldCase[]> {
    const rows = await this.db.getAllAsync<{ content: string }>('SELECT content FROM cases', []);
    return rows.map((r) => JSON.parse(r.content) as FieldCase);
  }
  async entries(): Promise<FieldEntry[]> {
    return (await this.db.getAllAsync<EntryRow>('SELECT * FROM entries ORDER BY seq', [])).map(toEntry);
  }
  /** Written here and not on the server, whatever the reason. */
  async unsentCount(): Promise<number> {
    return (await this.db.getFirstAsync<{ n: number }>('SELECT count(*) AS n FROM entries', []))?.n ?? 0;
  }
  async known(): Promise<Record<string, string>> {
    const rows = await this.db.getAllAsync<{ id: string; stamp: string }>('SELECT id, stamp FROM cases', []);
    return Object.fromEntries(rows.map((r) => [r.id, r.stamp]));
  }
  async lastPullAt(): Promise<string | null> {
    return (await this.db.getFirstAsync<{ value: string }>(`SELECT value FROM meta WHERE key = 'last_pull_at'`, []))?.value ?? null;
  }

  /**
   * Keeps what the person wrote on the version they had on screen. `replaces`: the entry being corrected.
   * The key is made when the form opens, so that two taps on « Enregistrer » give one entry.
   */
  async save(input: { key: string; caseId: string; readVersion: number; content: EntryContent; replaces?: string; now: string }): Promise<SaveResult> {
    return runTransaction<FieldDb, SaveResult>(this.db, async (tx) => {
      if (await tx.getFirstAsync('SELECT key FROM entries WHERE key = ?', [input.key])) return 'OK';
      const c = await caseOf(tx, input.caseId);
      if (!c) return 'GONE';
      const content = cleanEntry(input.content);
      let seq = ((await tx.getFirstAsync<{ n: number | null }>('SELECT max(seq) AS n FROM entries', []))?.n ?? 0) + 1;
      if (input.replaces) {
        const old = await tx.getFirstAsync<{ seq: number; status: EntryStatus }>('SELECT seq, status FROM entries WHERE key = ? AND case_id = ?', [input.replaces, input.caseId]);
        if (!old || old.status === 'EN_ENVOI') return 'BUSY';
        seq = old.seq;
      } else if (itemOf(content) && (await tx.getFirstAsync('SELECT key FROM entries WHERE case_id = ? AND type = ? AND item = ?', [input.caseId, content.type, itemOf(content)]))) {
        return 'ALREADY';
      }
      // An earlier entry of this phone, sent while the form was open, moved the version: not a conflict.
      if ((await afterOwnEntries(tx, input.caseId, input.readVersion)) !== c.version) return 'CHANGED';
      if (input.replaces) await tx.runAsync('DELETE FROM entries WHERE key = ?', [input.replaces]);
      await tx.runAsync(
        `INSERT INTO entries (key, seq, case_id, child_ref, type, item, item_id, data, base_version, status, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'A_ENVOYER', ?)`,
        [input.key, seq, c.id, c.childRef, content.type, itemOf(content), content.itemId, JSON.stringify(content.data), c.version, input.now]
      );
      return 'OK';
    });
  }

  /** « Garder ma saisie »: the person has seen the changes, up to the version on screen. */
  async keep(key: string, readVersion: number): Promise<SaveResult> {
    return runTransaction<FieldDb, SaveResult>(this.db, async (tx) => {
      const e = await tx.getFirstAsync<EntryRow>('SELECT * FROM entries WHERE key = ?', [key]);
      if (!e || e.status === 'EN_ENVOI') return 'BUSY';
      const c = await caseOf(tx, e.case_id);
      if (!c) return 'GONE';
      if (c.version !== readVersion) return 'CHANGED';
      await tx.runAsync(`UPDATE entries SET base_version = ?, status = 'A_ENVOYER', message = NULL, changes = '[]' WHERE key = ?`, [c.version, key]);
      return 'OK';
    });
  }

  /** false: it is being sent, its fate must be known first. */
  async discard(key: string): Promise<boolean> {
    return runTransaction<FieldDb, boolean>(this.db, async (tx) => {
      const e = await tx.getFirstAsync<{ status: EntryStatus }>('SELECT status FROM entries WHERE key = ?', [key]);
      if (e?.status === 'EN_ENVOI') return false;
      await tx.runAsync('DELETE FROM entries WHERE key = ?', [key]);
      return true;
    });
  }

  // Sending ------------------------------------------------------------------------------------------
  /** One at a time, oldest first; an entry whose fate is unknown always goes first. */
  async nextToSend(): Promise<FieldEntry | null> {
    const r = await this.db.getFirstAsync<EntryRow>(`SELECT * FROM entries WHERE status IN ('EN_ENVOI', 'A_ENVOYER') ORDER BY status = 'A_ENVOYER', seq LIMIT 1`, []);
    return r ? toEntry(r) : null;
  }
  /** Read again in the same step: the person may have corrected or deleted it meanwhile. */
  async markSending(key: string): Promise<boolean> {
    return runTransaction<FieldDb, boolean>(this.db, async (tx) => {
      await tx.runAsync(`UPDATE entries SET status = 'EN_ENVOI' WHERE key = ? AND status IN ('A_ENVOYER', 'EN_ENVOI')`, [key]);
      return (await tx.getFirstAsync(`SELECT key FROM entries WHERE key = ? AND status = 'EN_ENVOI'`, [key])) !== null;
    });
  }
  async setStatus(key: string, status: EntryStatus, message: string | null = null): Promise<void> {
    await this.db.runAsync('UPDATE entries SET status = ?, message = ? WHERE key = ?', [status, message, key]);
  }

  /** The server has it (now or from an earlier attempt). `content` null: the case is someone else's since. */
  async recorded(entry: FieldEntry, version: number, received: PulledCase | null): Promise<void> {
    await runTransaction<FieldDb, void>(this.db, async (tx) => {
      await tx.runAsync('DELETE FROM entries WHERE key = ?', [entry.key]);
      await tx.runAsync('INSERT OR REPLACE INTO own_versions (case_id, from_version, to_version) VALUES (?, ?, ?)', [entry.caseId, entry.baseVersion, version]);
      // The other entries were written on the version this one has just replaced.
      await tx.runAsync(`UPDATE entries SET base_version = ? WHERE case_id = ? AND base_version = ? AND status = 'A_ENVOYER'`, [version, entry.caseId, entry.baseVersion]);
      // Nobody else changed it: what this person has just written is not a change to show them.
      if (received?.content) await putCase(tx, { ...received, content: received.content }, received.content.version === version);
      else await dropCase(tx, entry.caseId);
    });
  }
  /** Nothing was written: the case had changed. The entry stays here until the person decides. */
  async conflicted(entry: FieldEntry, received: PulledCase): Promise<void> {
    await runTransaction<FieldDb, void>(this.db, async (tx) => {
      await tx.runAsync(`UPDATE entries SET status = 'A_ENVOYER' WHERE key = ?`, [entry.key]);
      if (received.content) await putCase(tx, { ...received, content: received.content });
      // Same version already here (it came with a download): still a conflict.
      await tx.runAsync(`UPDATE entries SET status = 'CONFLIT', changes = ? WHERE key = ? AND status = 'A_ENVOYER'`, [JSON.stringify([HIDDEN_CHANGE]), entry.key]);
    });
  }
  async released(caseId: string): Promise<void> {
    await runTransaction<FieldDb, void>(this.db, (tx) => dropCase(tx, caseId));
  }

  /** The list of the server is complete: a case that is not in it leaves the phone. */
  async applyPull(received: readonly PulledCase[], now: string): Promise<void> {
    await runTransaction<FieldDb, void>(this.db, async (tx) => {
      const ids = new Set(received.map((r) => r.id));
      const mine = await tx.getAllAsync<{ id: string }>('SELECT id FROM cases UNION SELECT DISTINCT case_id FROM entries', []);
      for (const { id } of mine) if (!ids.has(id)) await dropCase(tx, id);
      for (const r of received) if (r.content) await putCase(tx, { ...r, content: r.content });
      await tx.runAsync(`INSERT OR REPLACE INTO meta (key, value) VALUES ('last_pull_at', ?)`, [now]);
    });
  }
}

async function caseOf(tx: FieldDb, id: string): Promise<FieldCase | null> {
  const r = await tx.getFirstAsync<{ content: string }>('SELECT content FROM cases WHERE id = ?', [id]);
  return r ? (JSON.parse(r.content) as FieldCase) : null;
}

async function afterOwnEntries(tx: FieldDb, caseId: string, version: number): Promise<number> {
  let at = version;
  for (;;) {
    const next = await tx.getFirstAsync<{ to_version: number }>('SELECT to_version FROM own_versions WHERE case_id = ? AND from_version = ?', [caseId, at]);
    if (!next || next.to_version <= at) return at;
    at = next.to_version;
  }
}

/** New content of a case; what was written on an older version waits for a decision. */
async function putCase(tx: FieldDb, r: { id: string; stamp: string; content: FieldCase }, ownChange = false): Promise<void> {
  const before = await caseOf(tx, r.id);
  await tx.runAsync('INSERT OR REPLACE INTO cases (id, version, stamp, content) VALUES (?, ?, ?, ?)', [r.id, r.content.version, r.stamp, JSON.stringify(r.content)]);
  if (ownChange || before?.version === r.content.version) return;
  const found = before ? caseChanges(before, r.content) : ['Ce dossier vous est de nouveau confié'];
  const stale = await tx.getAllAsync<{ key: string; changes: string }>(
    `SELECT key, changes FROM entries WHERE case_id = ? AND ((status IN ('A_ENVOYER', 'PLUS_CONFIE') AND base_version <> ?) OR status IN ('CONFLIT', 'PLUS_CONFIE'))`,
    [r.id, r.content.version]
  );
  for (const e of stale) {
    const all = [...new Set([...(JSON.parse(e.changes) as string[]), ...found])].filter((c) => c !== HIDDEN_CHANGE);
    await tx.runAsync(`UPDATE entries SET status = 'CONFLIT', changes = ? WHERE key = ?`, [JSON.stringify(all.length ? all : [HIDDEN_CHANGE]), e.key]);
  }
}

/** The case leaves the phone. What this person wrote and could not send stays until they deal with it. */
async function dropCase(tx: FieldDb, id: string): Promise<void> {
  await tx.runAsync('DELETE FROM cases WHERE id = ?', [id]);
  await tx.runAsync('DELETE FROM own_versions WHERE case_id = ?', [id]);
  await tx.runAsync(`UPDATE entries SET status = 'PLUS_CONFIE', message = NULL, changes = '[]' WHERE case_id = ?`, [id]);
}
