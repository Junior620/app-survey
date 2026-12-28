import type { FieldEntry, FieldCase } from './types';
import type { FieldStore, PulledCase } from './store';

/**
 * Sends what was written on the phone, then downloads the cases (migration 030). Pure: the network is
 * passed in. Every entry keeps its key from one attempt to the next, so a lost answer never makes a
 * second visit; nothing is ever written over a case that has changed.
 */
export type SubmitReply =
  | { status: 'ENREGISTRE' | 'DEJA_RECU' | 'CONFLIT'; version: number; stamp: string | null; content: FieldCase | null }
  | { status: 'PLUS_CONFIE' }
  | { status: 'EFFACER' };
export type PullReply = { status: 'OK'; cases: PulledCase[] } | { status: 'EFFACER' };
export interface FieldTransport {
  /** Both reject with the error of the server ({ code, message }) or of the network. */
  submit(entry: FieldEntry): Promise<SubmitReply>;
  pull(known: Record<string, string>): Promise<PullReply>;
}

/**
 * RESEAU: try again later. SESSION: sign in again. INDISPONIBLE: the server does not have migration
 * 030 yet. EFFACER: the phone was forgotten. ROLE_RETIRE: the account no longer follows cases.
 */
export type SyncOutcome = 'OK' | 'RESEAU' | 'SESSION' | 'INDISPONIBLE' | 'EFFACER' | 'ROLE_RETIRE';
export type SyncReport = { outcome: SyncOutcome; sent: number; conflicts: number; refused: number };

export type Failure = { kind: 'REFUSE'; message: string } | { kind: Exclude<SyncOutcome, 'OK' | 'EFFACER'> };

export function classifyFailure(error: unknown): Failure {
  const { code = '', message = '' } = (error ?? {}) as { code?: string; message?: string };
  if (message.startsWith('web_forbidden: reserved to child protection staff')) return { kind: 'ROLE_RETIRE' };
  if (message.startsWith('web_invalid: ')) return { kind: 'REFUSE', message: message.slice('web_invalid: '.length) };
  if (message.startsWith('web_forbidden: ')) {
    return {
      kind: 'REFUSE',
      message: message.includes('not allowed for this role')
        ? 'Votre rôle ne permet pas cette action.'
        : /unknown (measure|follow-up)/.test(message)
          ? 'Cette mesure ou cette visite n’existe plus dans le dossier.'
          : 'Le serveur a refusé cette saisie.',
    };
  }
  if (code === 'PGRST202' || code === '42883') return { kind: 'INDISPONIBLE' };
  if (/^PGRST30/.test(code) || code === '42501' || /JWT/.test(message)) return { kind: 'SESSION' };
  // A value the database cannot read or accept: sending it again would never work.
  if (/^2[23]/.test(code)) return { kind: 'REFUSE', message: 'Le serveur n’a pas pu lire cette saisie. Corrigez-la ou supprimez-la.' };
  return { kind: 'RESEAU' };
}

export async function runFieldSync(store: FieldStore, transport: FieldTransport, now: () => string, options: { pull: boolean } = { pull: true }): Promise<SyncReport> {
  const report: SyncReport = { outcome: 'OK', sent: 0, conflicts: 0, refused: 0 };
  for (let entry = await store.nextToSend(); entry; entry = await store.nextToSend()) {
    if (!(await store.markSending(entry.key))) continue;
    let reply: SubmitReply;
    try {
      reply = await transport.submit(entry);
    } catch (error) {
      const failure = classifyFailure(error);
      if (failure.kind === 'REFUSE') {
        await store.setStatus(entry.key, 'REFUSE', failure.message);
        report.refused += 1;
        continue;
      }
      // Without an answer the entry may have been recorded: it stays « à vérifier » and is sent again as it
      // is. Otherwise this attempt wrote nothing, and the entry goes back to what it was.
      if (failure.kind !== 'RESEAU') await store.setStatus(entry.key, entry.status);
      return { ...report, outcome: failure.kind };
    }
    if (reply.status === 'EFFACER') return { ...report, outcome: 'EFFACER' };
    if (reply.status === 'PLUS_CONFIE') {
      await store.released(entry.caseId);
      report.refused += 1;
      continue;
    }
    const received: PulledCase | null = reply.content && reply.stamp ? { id: entry.caseId, stamp: reply.stamp, content: reply.content } : null;
    if (reply.status === 'CONFLIT') {
      await store.conflicted(entry, received ?? { id: entry.caseId, stamp: '', content: null });
      report.conflicts += 1;
    } else {
      await store.recorded(entry, reply.version, received);
      report.sent += 1;
    }
  }
  if (!options.pull) return report;
  try {
    const reply = await transport.pull(await store.known());
    if (reply.status === 'EFFACER') return { ...report, outcome: 'EFFACER' };
    await store.applyPull(reply.cases, now());
    return report;
  } catch (error) {
    const failure = classifyFailure(error);
    return { ...report, outcome: failure.kind === 'REFUSE' ? 'RESEAU' : failure.kind };
  }
}
