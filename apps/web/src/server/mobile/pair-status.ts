import { createHash } from 'node:crypto';

/**
 * What happened to a QR pairing code after the phone scanned it, so the web
 * dialog can show "signing in" and "signed in" without changing the pairing
 * protocol: the phone still just POSTs the code to /api/mobile/exchange.
 *
 * Kept in process memory on purpose. It is short-lived UI state (a code lives
 * 5 minutes), the server is a single process, and losing it on a restart only
 * means an open dialog shows the code as expired. Entries are keyed by the
 * code's sha256 (never the plaintext) and bounded in both age and count.
 */

/** Why a redeemed code did not end in a signed-in phone. */
export type PairFailureReason = 'account_disabled' | 'must_change_password' | 'error';

export type PairRedemption = {
  userId: number;
  state: 'scanned' | 'done' | 'failed';
  device: string | null;
  /** Set when `state` is `failed`. */
  reason?: PairFailureReason;
  at: number;
};

const TTL_MS = 10 * 60 * 1000;
const MAX_ENTRIES = 500;

type Store = Map<string, PairRedemption>;

// Survives dev hot reloads, which would otherwise drop the map between the
// exchange request and the dialog's next poll.
const g = globalThis as typeof globalThis & { __bookkeeprrPairStatus?: Store };
function store(): Store {
  g.__bookkeeprrPairStatus ??= new Map();
  return g.__bookkeeprrPairStatus;
}

function key(code: string): string {
  return createHash('sha256').update(code).digest('hex');
}

function prune(now: number): void {
  const s = store();
  for (const [k, v] of s) {
    if (now - v.at > TTL_MS) s.delete(k);
  }
  // Oldest first (Map keeps insertion order).
  while (s.size > MAX_ENTRIES) {
    const first = s.keys().next().value;
    if (first === undefined) break;
    s.delete(first);
  }
}

/** The code was consumed by the exchange route; a token is being issued. */
export function recordPairScanned(code: string, userId: number, device: string | null): void {
  const now = Date.now();
  prune(now);
  store().set(key(code), { userId, state: 'scanned', device, at: now });
}

/** The exchange route issued the phone its token. */
export function recordPairDone(code: string): void {
  const k = key(code);
  const cur = store().get(k);
  if (cur === undefined) return;
  store().set(k, { ...cur, state: 'done', at: Date.now() });
}

/**
 * The code was consumed but no token was issued (disabled account, temporary
 * password, or the issue threw), so the web dialog stops waiting and says why.
 */
export function recordPairFailed(
  code: string,
  userId: number,
  device: string | null,
  reason: PairFailureReason,
): void {
  const now = Date.now();
  prune(now);
  store().set(key(code), { userId, state: 'failed', device, reason, at: now });
}

/** The redemption for `code`, only when it belongs to `userId`. */
export function getPairRedemption(code: string, userId: number): PairRedemption | null {
  prune(Date.now());
  const r = store().get(key(code));
  return r !== undefined && r.userId === userId ? r : null;
}

export function resetPairStatusForTests(): void {
  store().clear();
}

const MAX_DEVICE_NAME = 64;

/** A short, control-character-free device name, or null when unusable. */
export function cleanDeviceName(deviceName: unknown): string | null {
  if (typeof deviceName !== 'string') return null;
  const trimmed = [...deviceName]
    .filter((c) => c >= ' ' && c !== '\u007f')
    .join('')
    .trim();
  return trimmed.length > 0 && trimmed.length <= MAX_DEVICE_NAME ? trimmed : null;
}

/**
 * The label stored on a native sign-in's mobile token: the app's own
 * `device_name` when valid, else the raw User-Agent.
 */
export function mobileTokenLabel(deviceName: unknown, userAgent: string | null): string | null {
  return cleanDeviceName(deviceName) ?? userAgent;
}

/**
 * A human label for the phone that redeemed a code. An explicit
 * `device_name` from the app wins when it is a short non-empty string;
 * otherwise a coarse guess from the User-Agent (the shipped app sends no name,
 * and React Native's default agents only tell the platform apart).
 */
export function derivePairDevice(deviceName: unknown, userAgent: string | null): string | null {
  const cleaned = cleanDeviceName(deviceName);
  if (cleaned !== null) return cleaned;
  const ua = userAgent ?? '';
  if (/CFNetwork|Darwin|iPhone|iPad|iOS/i.test(ua)) return 'iPhone or iPad';
  if (/okhttp|Android/i.test(ua)) return 'Android phone';
  return null;
}
