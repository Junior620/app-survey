import { prepareEncryptedDatabase, tmpNameFor, backupNameFor, type CipherHost, type DatabaseKeyStore } from '../data/dbEncryption';

/**
 * Life of the encrypted file of the protection cases, free of Expo imports (tests in vault.test.ts).
 *
 * - Its own file and its own key: erasing it never touches the surveys, and the reverse.
 * - Never a plain file: without SQLCipher nothing is downloaded at all.
 * - One owner, the account that signed in. Another account finds nothing.
 * - Erasing starts with the key: from then on the file cannot be read, even if the phone stops before
 *   the file itself is deleted. The erasure is finished at the next start.
 */
export const PROTECTION_DB = 'scpb_protection.db';
/** Owner value while an erasure is under way. Never an account id. */
export const ERASING = 'EFFACER';

export interface Mark {
  /** Resolves null only when nothing is stored; any storage failure must reject. */
  get(): Promise<string | null>;
  set(value: string): Promise<void>;
  remove(): Promise<void>;
}
export type VaultMarks = { key: DatabaseKeyStore & Mark; owner: Mark };

export class VaultUnavailable extends Error {
  constructor() {
    super('Ce téléphone ne peut pas protéger les dossiers par chiffrement : rien n’y est enregistré.');
  }
}

/** The connection must be closed first. Throws if the key could not be removed: to be tried again. */
export async function eraseVault(host: CipherHost, marks: VaultMarks): Promise<void> {
  await marks.owner.set(ERASING);
  await marks.key.remove();
  for (const name of [PROTECTION_DB, tmpNameFor(PROTECTION_DB), backupNameFor(PROTECTION_DB)]) await host.remove(name);
  await marks.owner.remove();
}

/** At start-up: ends an erasure the phone did not have time to finish. */
export async function finishErasure(host: CipherHost, marks: VaultMarks): Promise<boolean> {
  if ((await marks.owner.get()) !== ERASING) return false;
  await eraseVault(host, marks);
  return true;
}

/**
 * Key to open the file of this account. `lost`: the phone had lost its key, so the file could not be
 * read any more; entries that were not sent are gone and the person must be told.
 */
export async function openVault(host: CipherHost, marks: VaultMarks, accountId: string): Promise<{ keyHex: string; lost: boolean }> {
  const owner = await marks.owner.get();
  if (owner !== accountId) {
    if (owner !== null || (await marks.key.get()) !== null || (await host.exists(PROTECTION_DB))) await eraseVault(host, marks);
    await marks.owner.set(accountId);
  }
  const { keyHex, status } = await prepareEncryptedDatabase(host, PROTECTION_DB, marks.key);
  if (keyHex === null || status.mode !== 'encrypted') {
    await eraseVault(host, marks);
    throw new VaultUnavailable();
  }
  const lost = status.detail === 'recreated_after_key_loss';
  if (lost && status.quarantinedAs) await host.remove(status.quarantinedAs);
  return { keyHex, lost };
}
