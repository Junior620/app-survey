import file from './urgence.json';

/**
 * What the emergency screen may show: only what the cooperative approved in writing, kept in
 * urgence.json so that it works without any network. Nothing is approved yet, so the file is empty
 * and the screen says « À renseigner ». Never fill it with a number or an instruction found elsewhere.
 *
 * To publish: « statut » APPROUVEE, « approbation » { par, fonction, le: AAAA-MM-JJ }, the
 * « consignes » (sentences, in order) and the « numeros » { nom, numero, horaires }, then a new APK.
 */
export type EmergencyNumber = { nom: string; numero: string; horaires: string | null };
export type EmergencySheet = {
  approbation: { par: string; fonction: string; le: string } | null;
  consignes: string[];
  numeros: EmergencyNumber[];
};
const NOTHING: EmergencySheet = { approbation: null, consignes: [], numeros: [] };

const text = (v: unknown): string => (typeof v === 'string' ? v.trim() : '');
const list = (v: unknown): Record<string, unknown>[] => (Array.isArray(v) ? v.filter((x) => x && typeof x === 'object') : []);

/** An unapproved, incomplete or future approval hides everything: half a sheet could mislead. */
export function readEmergencySheet(raw: unknown, today: string): EmergencySheet {
  const sheet = (raw ?? {}) as Record<string, unknown>;
  const a = (sheet.approbation ?? {}) as Record<string, unknown>;
  const approbation = { par: text(a.par), fonction: text(a.fonction), le: text(a.le) };
  if (sheet.statut !== 'APPROUVEE' || !approbation.par || !approbation.fonction || !/^\d{4}-\d{2}-\d{2}$/.test(approbation.le) || approbation.le > today) return NOTHING;
  return {
    approbation,
    consignes: Array.isArray(sheet.consignes) ? sheet.consignes.map(text).filter(Boolean) : [],
    numeros: list(sheet.numeros)
      .map((n) => ({ nom: text(n.nom), numero: text(n.numero), horaires: text(n.horaires) || null }))
      .filter((n) => n.nom && /^\+?[0-9][0-9 ]*$/.test(n.numero)),
  };
}

export const emergencySheet = (today: string): EmergencySheet => readEmergencySheet(file, today);
