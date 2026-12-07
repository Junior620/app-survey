/**
 * Field agents often have no e-mail address. They sign in with an identifier instead:
 * a phone number ("07 01 02 03 04", "+225 0701020304") or a short name ("kouassi.t").
 *
 * Supabase Auth only knows e-mail accounts, so an identifier is stored as an internal
 * address on a reserved domain (RFC 2606 ".invalid"): it is never shown and never mailed.
 */
export const LOGIN_ID_DOMAIN = 'agent.scpb.invalid';

const NAME_PATTERN = /^[a-z0-9][a-z0-9._-]{2,31}$/;
const PHONE_CHARS = /^\+?[\d\s.\-()]+$/;

export type LoginIdResult = { ok: true; loginId: string } | { ok: false; message: string };

/** Ivory Coast numbers have 10 digits; the +225 / 00225 prefix is dropped. */
function normalizePhone(raw: string): string {
  let digits = raw.replace(/\D/g, '');
  if (raw.trim().startsWith('+') || digits.startsWith('00')) {
    digits = digits.replace(/^00/, '');
    if (digits.startsWith('225') && digits.length === 13) digits = digits.slice(3);
  }
  return digits;
}

/** Turns what the person typed into the stored identifier, or explains what is wrong. */
export function normalizeLoginId(input: string): LoginIdResult {
  const raw = input.trim();
  if (!raw) return { ok: false, message: 'Indiquez un identifiant.' };
  if (raw.includes('@')) return { ok: false, message: 'Un identifiant ne contient pas de @.' };

  if (PHONE_CHARS.test(raw) && /\d/.test(raw)) {
    const digits = normalizePhone(raw);
    if (digits.length < 8 || digits.length > 15) {
      return { ok: false, message: 'Numéro de téléphone incomplet.' };
    }
    return { ok: true, loginId: digits };
  }

  const name = raw.toLowerCase().replace(/\s+/g, '');
  if (!NAME_PATTERN.test(name)) {
    return {
      ok: false,
      message:
        'Identifiant : 3 à 32 caractères, lettres sans accent, chiffres, point, tiret ou tiret bas.',
    };
  }
  return { ok: true, loginId: name };
}

export function loginIdToEmail(loginId: string): string {
  return `${loginId}@${LOGIN_ID_DOMAIN}`;
}

export function isLoginIdEmail(email: string | null | undefined): boolean {
  return !!email && email.toLowerCase().endsWith(`@${LOGIN_ID_DOMAIN}`);
}

/**
 * The address to give Supabase for what was typed on the sign-in or creation screen:
 * a real e-mail stays as is, anything else is read as an identifier.
 */
export function resolveLoginEmail(input: string): { ok: true; email: string } | { ok: false; message: string } {
  const raw = input.trim();
  if (raw.includes('@')) {
    const email = raw.toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      return { ok: false, message: 'Adresse e-mail invalide.' };
    }
    return { ok: true, email };
  }
  const id = normalizeLoginId(raw);
  if (!id.ok) return id;
  return { ok: true, email: loginIdToEmail(id.loginId) };
}

/** What to show for an account: the identifier for identifier accounts, else the e-mail. */
export function displayLogin(email: string | null | undefined): string {
  if (!email) return '';
  if (isLoginIdEmail(email)) return email.slice(0, email.length - LOGIN_ID_DOMAIN.length - 1);
  return email;
}
