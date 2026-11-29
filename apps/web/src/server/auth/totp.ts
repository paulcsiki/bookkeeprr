/**
 * TOTP crypto helpers for 2FA (DS11b-3).
 *
 * Encryption format: <base64url(iv)>.<base64url(ciphertext)>.<base64url(authTag)>
 * using AES-256-GCM with a 32-byte key. The key comes from
 * BOOKKEEPRR_TOTP_ENC_KEY (base64) when set; otherwise from the key file
 * `<config dir>/totp-secret.key`, generated on first use. Without a usable
 * key (no env key, no writable config dir) secrets are stored as given.
 */

import { createCipheriv, createDecipheriv, randomBytes, createHash } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { TOTP, Secret } from 'otpauth';
import { logger } from '@/server/logger';

// ─── Key management ──────────────────────────────────────────────────────────

export const TOTP_KEY_FILE = 'totp-secret.key';

const warned = new Set<string>();
function warnOnce(id: string, msg: string): void {
  if (warned.has(id)) return;
  warned.add(id);
  logger().child({ component: 'totp' }).warn(msg);
}

function configDir(): string {
  return process.env.BOOKKEEPRR_CONFIG_DIR ?? '/config';
}

function decodeKey(raw: string): Buffer | null {
  const buf = Buffer.from(raw.trim(), 'base64');
  return buf.length === 32 ? buf : null;
}

/** The key file's key, creating the file when the config dir exists and has none. */
function fileKey(): Buffer | null {
  const dir = configDir();
  if (!existsSync(dir)) return null;
  const path = join(dir, TOTP_KEY_FILE);
  try {
    writeFileSync(path, randomBytes(32).toString('base64') + '\n', { flag: 'wx', mode: 0o600 });
    warnOnce(
      'generated',
      `generated a new two-factor encryption key at ${path}; back it up with the database`,
    );
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code !== 'EEXIST') {
      warnOnce('unwritable', `cannot create ${path}; two-factor secrets are stored unencrypted`);
      return null;
    }
  }
  try {
    const key = decodeKey(readFileSync(path, 'utf8'));
    if (key === null)
      warnOnce('badfile', `${path} does not hold a 32-byte base64 key; ignoring it`);
    return key;
  } catch {
    return null;
  }
}

function getEncKey(): Buffer | null {
  const raw = process.env.BOOKKEEPRR_TOTP_ENC_KEY;
  if (raw) {
    const key = decodeKey(raw);
    if (key !== null) return key;
    warnOnce('badenv', 'BOOKKEEPRR_TOTP_ENC_KEY is not a 32-byte base64 key; ignoring it');
  }
  return fileKey();
}

/** True when an encryption key is available (creating the key file if needed). */
export function totpKeyAvailable(): boolean {
  return getEncKey() !== null;
}

/** True when a stored value is in the encrypted format (not a plaintext base32 secret). */
export function isEncryptedSecret(value: string): boolean {
  return value.split('.').length === 3;
}

// ─── Encrypt / decrypt ───────────────────────────────────────────────────────

/**
 * Encrypt a plaintext TOTP secret using AES-256-GCM.
 * Returns the plaintext unchanged when no key is available.
 */
export function encryptSecret(plaintext: string): string {
  const key = getEncKey();
  if (key === null) return plaintext;

  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', key, iv);
  const ciphertext = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
  const authTag = cipher.getAuthTag();

  return [
    iv.toString('base64url'),
    ciphertext.toString('base64url'),
    authTag.toString('base64url'),
  ].join('.');
}

/**
 * Decrypt a stored TOTP secret. A plaintext value (stored before a key
 * existed) is returned as is. Returns null, with a logged warning, when the
 * value is encrypted but cannot be decrypted (key missing or changed), so a
 * sign-in fails as a wrong code instead of a server error.
 */
export function decryptSecret(encrypted: string): string | null {
  if (!isEncryptedSecret(encrypted)) return encrypted;
  const key = getEncKey();
  if (key === null) {
    warnOnce(
      'nokey',
      'a two-factor secret is encrypted but no key is available; restore the key file or BOOKKEEPRR_TOTP_ENC_KEY',
    );
    return null;
  }
  const [ivB64, ctB64, tagB64] = encrypted.split('.') as [string, string, string];
  try {
    const decipher = createDecipheriv('aes-256-gcm', key, Buffer.from(ivB64, 'base64url'));
    decipher.setAuthTag(Buffer.from(tagB64, 'base64url'));
    const plaintext = Buffer.concat([
      decipher.update(Buffer.from(ctB64, 'base64url')),
      decipher.final(),
    ]);
    return plaintext.toString('utf8');
  } catch {
    warnOnce(
      'mismatch',
      'a two-factor secret cannot be decrypted with the current key; the key file or BOOKKEEPRR_TOTP_ENC_KEY changed',
    );
    return null;
  }
}

// ─── Secret generation ───────────────────────────────────────────────────────

/**
 * Generate a random 32-byte TOTP secret and return its base32 representation.
 */
export function generateSecret(): string {
  const secret = new Secret({ size: 32 });
  return secret.base32;
}

/**
 * Build an otpauth:// URI for QR code generation.
 */
export function generateOtpauthUri(secret: string, username: string): string {
  const totp = new TOTP({
    issuer: 'bookkeeprr',
    label: username,
    algorithm: 'SHA1',
    digits: 6,
    period: 30,
    secret: Secret.fromBase32(secret),
  });
  return totp.toString();
}

// ─── TOTP verification ───────────────────────────────────────────────────────

/**
 * Verify a 6-digit TOTP code against the given base32 secret.
 * Allows a window of ±1 period (30s tolerance).
 */
export function verifyTotpCode(secret: string | null, code: string): boolean {
  return matchTotpStep(secret, code) !== null;
}

/**
 * The 30-second time step (counter) `code` belongs to, or null when it is not
 * valid within ±1 period of `timestamp`. A null secret (one that could not be
 * decrypted) matches nothing.
 */
export function matchTotpStep(
  secret: string | null,
  code: string,
  timestamp: number = Date.now(),
): number | null {
  if (secret === null) return null;
  const delta = TOTP.validate({
    token: code,
    secret: Secret.fromBase32(secret),
    algorithm: 'SHA1',
    digits: 6,
    period: 30,
    timestamp,
    window: 1,
  });
  if (delta === null) return null;
  return TOTP.counter({ period: 30, timestamp }) + delta;
}

/** 401 message for a valid code whose time step was already accepted. */
export const TOTP_CODE_REUSED_MESSAGE =
  'This code was just used. Wait for the next code and try again.';

/**
 * Patch builder for updateUserWith that accepts `code` only if it is valid for
 * the user's current secret AND its time step is after the last accepted one
 * (null otherwise). Running it under the write lock against the freshly read
 * row makes each code single-use even when sign-ins race with it, so a code
 * seen over a shoulder or phished cannot be replayed inside its window.
 */
export function spendTotpCode(
  code: string,
  timestamp: number = Date.now(),
): (current: { totpSecretEncrypted: string | null; totpLastStep: number | null }) => {
  totpLastStep: number;
} | null {
  return (current) => {
    if (current.totpSecretEncrypted === null) return null;
    const step = matchTotpStep(decryptSecret(current.totpSecretEncrypted), code, timestamp);
    if (step === null) return null;
    if (current.totpLastStep !== null && step <= current.totpLastStep) return null;
    return { totpLastStep: step };
  };
}

// ─── Recovery codes ──────────────────────────────────────────────────────────

const RECOVERY_CODE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; // no 0/O/1/I

/**
 * Generate 10 single-use recovery codes in `xxxx-xxxx-xxxx` format.
 * Characters are chosen from an unambiguous set (no 0/O/1/I).
 */
export function generateRecoveryCodes(): string[] {
  const codes: string[] = [];
  for (let i = 0; i < 10; i++) {
    const bytes = randomBytes(12);
    let code = '';
    for (let j = 0; j < 12; j++) {
      code += RECOVERY_CODE_CHARS[bytes[j]! % RECOVERY_CODE_CHARS.length];
    }
    codes.push(`${code.slice(0, 4)}-${code.slice(4, 8)}-${code.slice(8, 12)}`);
  }
  return codes;
}

/**
 * Hash a recovery code with SHA-256 (hex).
 */
export function hashRecoveryCode(code: string): string {
  // Normalize: strip dashes, uppercase
  const normalized = code.replace(/-/g, '').toUpperCase();
  return createHash('sha256').update(normalized).digest('hex');
}

/**
 * Verify an input code against an array of hashed recovery codes.
 * If matched, returns the remaining codes (the matched entry removed).
 * Single-use: the matched hash is consumed on success.
 */
export function verifyRecoveryCode(
  input: string,
  hashedCodes: string[],
): { matched: boolean; remaining: string[] } {
  const inputHash = hashRecoveryCode(input);
  const idx = hashedCodes.findIndex((h) => h === inputHash);
  if (idx === -1) {
    return { matched: false, remaining: hashedCodes };
  }
  const remaining = [...hashedCodes.slice(0, idx), ...hashedCodes.slice(idx + 1)];
  return { matched: true, remaining };
}

/** Parse the stored recovery-code hash list (null or junk = none). */
function parseRecoveryHashes(stored: string | null): string[] {
  if (stored === null) return [];
  try {
    const v: unknown = JSON.parse(stored);
    return Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : [];
  } catch {
    return [];
  }
}

/**
 * Patch builder for updateUserWith that spends `code` if it is one of the
 * user's current recovery codes (null when it is not). Running it under the
 * write lock against the freshly read row makes a code single-use even when
 * sign-ins race with it.
 */
export function spendRecoveryCode(code: string): (current: {
  totpRecoveryCodesHashed: string | null;
}) => {
  totpRecoveryCodesHashed: string;
} | null {
  return (current) => {
    const result = verifyRecoveryCode(code, parseRecoveryHashes(current.totpRecoveryCodesHashed));
    return result.matched ? { totpRecoveryCodesHashed: JSON.stringify(result.remaining) } : null;
  };
}
