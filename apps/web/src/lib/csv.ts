import type { ShareTable } from '../domain/protection';
import type { ResponseRow } from '../domain/types';
import { STATUS_LABELS } from '../domain/types';
import { formatDateTime } from './format';

/**
 * CSV for a spreadsheet opened in French (Excel): « ; » separator, UTF-8 BOM, CRLF.
 * A cell that starts with = + - @ or a tab is prefixed with « ' » so it is never run as a formula.
 */
export function csvCell(value: string | number | null | undefined): string {
  let text = value == null ? '' : String(value);
  if (/^[=+\-@\t\r]/.test(text)) text = `'${text}`;
  return /[";\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

export const EXPORT_HEADERS = [
  'Identifiant réponse',
  'Site',
  'Questionnaire',
  'Version',
  'Statut',
  'Code planteur',
  'Nom du planteur',
  'Agent',
  'Reçue le (heure de Douala)',
];

export function responsesCsv(rows: ResponseRow[], titleOf: (key: string) => string): string {
  const lines = [EXPORT_HEADERS, ...rows.map((r) => [
    r.id,
    r.siteName,
    titleOf(r.templateKey),
    r.templateVersion,
    STATUS_LABELS[r.status] ?? r.status,
    r.planterCode,
    r.planterName ?? 'Masqué',
    r.agentName,
    formatDateTime(r.receivedAt),
  ])];
  return `\ufeff${lines.map((line) => line.map(csvCell).join(';')).join('\r\n')}\r\n`;
}

const ANNUAL_LABELS = { finalisee: 'Finalisée', en_cours: 'En cours', aucune: 'Pas commencée' } as const;

export function plantersCsv(
  rows: ReadonlyArray<{ code: string; name: string | null; siteName: string; parcels: number | null; annual: keyof typeof ANNUAL_LABELS; lastReceivedAt: string | null; agentName: string | null }>
): string {
  const head = ['Code planteur', 'Nom du planteur', 'Site', 'Enquête annuelle', 'Dernière réception (heure de Douala)', 'Agent', 'Parcelles cartographiées'];
  const lines = [head, ...rows.map((r) => [
    r.code,
    r.name ?? 'Masqué',
    r.siteName,
    ANNUAL_LABELS[r.annual],
    r.lastReceivedAt ? formatDateTime(r.lastReceivedAt) : '',
    r.agentName,
    r.parcels,
  ])];
  return `\ufeff${lines.map((line) => line.map(csvCell).join(';')).join('\r\n')}\r\n`;
}

/** Report of the « Rapports » page: the cooperative figures, then the responses by site and questionnaire. */
export function reportCsv(
  report: { sitesActive: number; agents: number; responses: number; questionnairesPublished: number },
  lines: ReadonlyArray<{ siteName: string; templateKey: string; finalized: number; inProgress: number; total: number }>,
  titleOf: (key: string) => string,
  scopeLabel: string
): string {
  const rows: Array<Array<string | number>> = [
    ['Coopérative', 'Valeur'],
    ['Sites actifs', report.sitesActive],
    ['Agents terrain', report.agents],
    ['Enquêtes reçues (toutes campagnes)', report.responses],
    ['Questionnaires publiés', report.questionnairesPublished],
    [],
    [`Enquêtes reçues : ${scopeLabel}`],
    ['Site', 'Questionnaire', 'Finalisées', 'En cours', 'Total'],
    ...lines.map((l) => [l.siteName, titleOf(l.templateKey), l.finalized, l.inProgress, l.total]),
  ];
  return `\ufeff${rows.map((line) => line.map(csvCell).join(';')).join('\r\n')}\r\n`;
}

/** Child-labour figures by zone. « masqué » is what the server hid: the browser never knew the number. */
export function protectionShareCsv(t: ShareTable): string {
  const show = (n: number | null) => (n === null ? 'masqué' : n);
  const line = (name: string, r: ShareTable['total']) => [name, show(r.toConfirm), show(r.open), show(r.resolved)];
  const lines = [
    ['Situation au', t.referenceDate],
    ['Zone des faits', 'À confirmer', 'Confirmés ouverts', 'Résolus vérifiés'],
    ...t.zones.map((z) => line(z.name, z)),
    line('Total', t.total),
  ];
  return `\ufeff${lines.map((l) => l.map(csvCell).join(';')).join('\r\n')}\r\n`;
}
