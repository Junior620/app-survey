import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { CipherConnection, CipherHost } from '../data/dbEncryption';
import { ERASING, eraseVault, finishErasure, openVault, PROTECTION_DB, VaultUnavailable, type Mark, type VaultMarks } from './vault';

/** Files are { key }: null for a plain file. Reading one needs its key, as with SQLCipher. */
class FakeHost implements CipherHost {
  files = new Map<string, { key: string | null }>();
  cipher = true;
  stopBefore: string | null = null;
  random = 0;
  absolutePath = (name: string) => `/data/${name}`;
  exists = async (name: string) => this.files.has(name);
  now = () => 1700000000000;
  warn = () => undefined;
  async move(from: string, to: string) {
    this.files.set(to, this.files.get(from)!);
    this.files.delete(from);
  }
  async remove(name: string) {
    if (this.stopBefore === name) throw new Error('téléphone éteint');
    this.files.delete(name);
  }
  async open(name: string): Promise<CipherConnection> {
    let used: string | null = null;
    const first = async <T>(sql: string): Promise<T | null> => {
      if (sql.includes('cipher_version')) return (this.cipher ? { cipher_version: '4' } : null) as T | null;
      if (sql.includes('randomblob')) return { k: String((this.random += 1)).padStart(64, '0') } as T;
      const file = this.files.get(name);
      if (file && file.key !== used) throw new Error('file is not a database');
      return { n: 0 } as T;
    };
    return { exec: async (sql) => void (used = /x'([0-9a-f]{64})'/.exec(sql)?.[1] ?? used), getFirst: first, getAll: async () => [], close: async () => undefined };
  }
}
const mark = (log: string[], name: string): Mark & { value: string | null } => ({
  value: null,
  async get() { return this.value; },
  async set(v) { log.push(`${name}=${v}`); this.value = v; },
  async remove() { log.push(`${name} supprimé`); this.value = null; },
});
const phone = () => {
  const log: string[] = [];
  const marks = { key: mark(log, 'clé'), owner: mark(log, 'propriétaire') };
  const host = new FakeHost();
  /** What the device does after openVault: SQLite creates the file with the key. */
  const use = async (account: string) => {
    const opened = await openVault(host, marks satisfies VaultMarks, account);
    host.files.set(PROTECTION_DB, { key: opened.keyHex });
    return opened;
  };
  return { host, marks, log, use };
};

describe('Dossiers sur le téléphone : fichier chiffré et effacement', () => {
  it('le fichier est chiffré avec une clé à lui, gardée hors du fichier', async () => {
    const { host, marks, use } = phone();
    const { keyHex, lost } = await use('compte-a');
    assert.match(keyHex, /^[0-9a-f]{64}$/);
    assert.equal(lost, false);
    assert.equal(marks.key.value, keyHex);
    assert.equal(host.files.get(PROTECTION_DB)?.key, keyHex, 'jamais un fichier en clair');
    assert.equal((await use('compte-a')).keyHex, keyHex, 'même compte : mêmes dossiers');
  });

  it('sans chiffrement disponible, rien n’est enregistré', async () => {
    const { host, marks, use } = phone();
    host.cipher = false;
    await assert.rejects(use('compte-a'), VaultUnavailable);
    assert.deepEqual([host.files.size, marks.key.value, marks.owner.value], [0, null, null]);
  });

  it('un autre compte ne trouve rien : fichier et clé remplacés', async () => {
    const { host, marks, use } = phone();
    const first = await use('compte-a');
    const second = await openVault(host, marks, 'compte-b');
    assert.notEqual(second.keyHex, first.keyHex);
    assert.equal(host.files.has(PROTECTION_DB), false, 'l’ancien fichier est supprimé');
    assert.equal(marks.owner.value, 'compte-b');
  });

  it('effacer commence par la clé, puis le fichier', async () => {
    const { host, marks, log, use } = phone();
    await use('compte-a');
    log.length = 0;
    await eraseVault(host, marks);
    assert.deepEqual(log, [`propriétaire=${ERASING}`, 'clé supprimé', 'propriétaire supprimé']);
    assert.equal(host.files.size, 0);
  });

  it('un effacement interrompu est terminé au démarrage suivant, et le fichier est déjà illisible', async () => {
    const { host, marks, use } = phone();
    await use('compte-a');
    host.stopBefore = PROTECTION_DB;
    await assert.rejects(eraseVault(host, marks));
    assert.equal(marks.key.value, null, 'la clé n’existe plus');
    assert.equal(marks.owner.value, ERASING);
    host.stopBefore = null;
    assert.equal(await finishErasure(host, marks), true);
    assert.deepEqual([host.files.size, marks.owner.value], [0, null]);
    assert.equal(await finishErasure(host, marks), false, 'rien à refaire');
  });

  it('après un effacement interrompu, le même compte ne retrouve pas l’ancien fichier', async () => {
    const { host, marks, use } = phone();
    const first = await use('compte-a');
    host.stopBefore = PROTECTION_DB;
    await assert.rejects(eraseVault(host, marks));
    host.stopBefore = null;
    assert.notEqual((await use('compte-a')).keyHex, first.keyHex);
  });

  it('clé perdue par le téléphone : le fichier illisible est supprimé et la perte est dite', async () => {
    const { host, marks, use } = phone();
    await use('compte-a');
    marks.key.value = null;
    const { lost } = await use('compte-a');
    assert.equal(lost, true);
    assert.deepEqual([...host.files.keys()], [PROTECTION_DB], 'aucune copie mise de côté');
  });
});
