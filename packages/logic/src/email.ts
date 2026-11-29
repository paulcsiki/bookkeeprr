/**
 * The one email rule for account emails, shared by the web and mobile forms
 * and the server routes so client and server always agree. Pure and RN-safe.
 */

/** Longest email an account may use. */
export const EMAIL_MAX_LENGTH = 64;

/** Loose shape check: something@something.tld, no whitespace. */
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/** True for a well-formed email of at most EMAIL_MAX_LENGTH characters (after trimming). */
export function isValidEmail(s: string): boolean {
  const t = s.trim();
  return t.length <= EMAIL_MAX_LENGTH && EMAIL_RE.test(t);
}

/** The inline / toast message for an email that fails isValidEmail. */
export function emailProblem(s: string): string {
  return s.trim().length > EMAIL_MAX_LENGTH
    ? `Use an email of at most ${EMAIL_MAX_LENGTH} characters.`
    : 'Enter a valid email address.';
}
