/**
 * The one secret every server-signed token is keyed from.
 *
 * Source: BOOKKEEPRR_SESSION_SECRET when it is set and at least
 * SIGNING_SECRET_MIN_LENGTH characters long; otherwise a random per-install
 * secret generated on first use and kept in the settings table
 * (`app-signing-secret`). A too-short env value is ignored with a warning
 * (it never stops sign-in). The secret itself is never logged.
 *
 * Installs that already had a generated `known-device-secret` adopt it as
 * the app signing secret, so known-device tokens issued before keep
 * validating (see the legacy path in known-device.ts).
 *
 * Each token kind signs with its own key, derived from the secret with
 * HKDF-SHA256 and a purpose label: a token of one kind can never be
 * verified as another, even before issuer/audience checks.
 */

import { createHmac, hkdfSync, randomBytes, timingSafeEqual } from 'node:crypto';
import { eq } from 'drizzle-orm';
import { getDb } from '@/server/db/client';
import { settings } from '@/server/db/schema';
import { withWriteLock } from '@/server/db/write-lock';

import {
  SIGNING_SECRET_ENV,
  SIGNING_SECRET_MIN_LENGTH,
  signingSecretWarning,
} from '@/server/startup-checks';

export { SIGNING_SECRET_ENV, SIGNING_SECRET_MIN_LENGTH };
const SETTING_KEY = 'app-signing-secret';
const LEGACY_KNOWN_DEVICE_KEY = 'known-device-secret';

export type SigningPurpose =
  | 'totp-challenge'
  | 'totp-challenge/fingerprint'
  | 'password-change'
  | 'password-change/fingerprint'
  | 'known-device'
  | 'known-device/fingerprint'
  | 'known-device/device-id'
  | 'oidc-state'
  | 'epub-resource';

let warnedShort = false;

function readSecretSetting(key: string): string | null {
  const row = getDb().select().from(settings).where(eq(settings.key, key)).get();
  if (row === undefined) return null;
  try {
    const parsed = JSON.parse(row.valueJson) as { secret?: unknown };
    return typeof parsed.secret === 'string' && parsed.secret.length > 0 ? parsed.secret : null;
  } catch {
    return null;
  }
}

async function storedSecret(): Promise<string> {
  const existing = readSecretSetting(SETTING_KEY);
  if (existing !== null) return existing;
  return withWriteLock(() => {
    // Re-check under the lock: a concurrent first use may have written it.
    const again = readSecretSetting(SETTING_KEY);
    if (again !== null) return again;
    const secret =
      readSecretSetting(LEGACY_KNOWN_DEVICE_KEY) ?? randomBytes(32).toString('base64url');
    getDb()
      .insert(settings)
      .values({ key: SETTING_KEY, valueJson: JSON.stringify({ secret }) })
      .onConflictDoNothing()
      .run();
    return readSecretSetting(SETTING_KEY) ?? secret;
  });
}

/** The raw app signing secret (env, else the stored per-install one). */
export async function appSigningSecret(): Promise<string> {
  const env = process.env[SIGNING_SECRET_ENV];
  if (env !== undefined && env !== '') {
    if (env.length >= SIGNING_SECRET_MIN_LENGTH) return env;
    if (!warnedShort) {
      warnedShort = true;
      console.warn(`[signing-secret] ${signingSecretWarning(process.env)}`);
    }
  }
  return storedSecret();
}

/** The purpose-specific key derived from a given secret (HKDF-SHA256). */
export function deriveSigningKey(secret: string, purpose: SigningPurpose): Uint8Array {
  return new Uint8Array(
    hkdfSync('sha256', Buffer.from(secret, 'utf8'), Buffer.alloc(0), `bookkeeprr/${purpose}`, 32),
  );
}

/** The key one token kind signs and verifies with. */
export async function signingKey(purpose: SigningPurpose): Promise<Uint8Array> {
  return deriveSigningKey(await appSigningSecret(), purpose);
}

/** Short keyed fingerprint of a value (e.g. a password hash, never the hash itself). */
export function fingerprintWithKey(key: Uint8Array, value: string): string {
  return createHmac('sha256', key).update(value).digest('base64url').slice(0, 22);
}

/** Constant-time string equality. */
export function safeEqual(a: string, b: string): boolean {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
}
