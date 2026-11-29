/**
 * In-process sign-in rate limiter (no external store: bookkeeprr is a single
 * container and a restart forgetting the counters is acceptable).
 *
 * - Per account (username, case-insensitive, first 320 characters) and per
 *   client IP (IPv6 bucketed by /56) failure budgets. Once a budget is used
 *   up, the key is locked for `lockoutSeconds`, doubling with every further
 *   failure up to `maxLockoutSeconds`. Failures of a key that was never
 *   locked are forgotten after `failureWindowSeconds` without a new one. A
 *   key that has been locked keeps its count (and so its escalation) until
 *   `lockoutMemorySeconds` have passed since the lockout ended with no new
 *   failure: waiting out a short lockout never buys a fresh budget, so a
 *   patient guesser ends up at about one guess per `maxLockoutSeconds`.
 * - The account lockout is strict: while an account is locked, no unknown
 *   client may try it, whatever its IP, so guesses spread over many IPs
 *   (IPv6 rotation, a botnet, TOTP codes) share one account-wide budget.
 * - Known devices (see known-device.ts) are how the owner gets back in: an
 *   attempt carrying a valid known-device token for the account skips the
 *   account and IP lockouts and is limited by its own per-device budget.
 *   Opportunistic tokens (handed to clients that were merely signed in
 *   already) all share one per-user key, so they cannot multiply budgets.
 * - The IP budget throttles spraying many usernames, strictly for public
 *   addresses. A private, loopback or CGNAT address over its budget still
 *   admits an attempt naming an account that is not over its own budget:
 *   that address is most likely a reverse proxy missing from the trusted
 *   list, every client shares it, and one guesser must not lock everyone
 *   out. The account budgets still cap every account, so this adds no
 *   unlimited guessing. Attempts without a username (bad challenge or change
 *   tokens) stay strictly limited per IP.
 * - Admins can clear an account's lockout (clearAccountLockout, the "Unlock
 *   sign-in" action in Settings > Users); a restart clears everything.
 * - Without a client IP (a server started without the wrapper) only the
 *   account and device budgets apply; there is no shared "no IP" bucket.
 * - Slow attempts reserve their slot up front (reserveSignIn), so parallel
 *   guesses count against the budget before argon2 finishes.
 * - A successful sign-in clears the account's counter (and the device's),
 *   not the IP's, so a sprayer cannot reset its budget with one account it
 *   owns.
 * - A correct password on a TOTP account settles nothing: the counters are
 *   only cleared once the second factor succeeds.
 * - TOTP challenge tokens get their own cap: after `totpMaxAttempts` wrong
 *   codes the challenge is dead and the user must sign in again. This one
 *   applies even when the account/IP limiter is turned off.
 *
 * Configured with env vars (read on every call, so tests can tweak them):
 *   BOOKKEEPRR_SIGNIN_RATE_LIMIT              `off` / `0` / `false` disables (default on)
 *   BOOKKEEPRR_SIGNIN_MAX_FAILURES_PER_ACCOUNT  default 5
 *   BOOKKEEPRR_SIGNIN_MAX_FAILURES_PER_IP       default 20
 *   BOOKKEEPRR_SIGNIN_MAX_FAILURES_PER_DEVICE   default 5 (a known device)
 *   BOOKKEEPRR_SIGNIN_LOCKOUT_SECONDS           default 30 (first lockout)
 *   BOOKKEEPRR_SIGNIN_MAX_LOCKOUT_SECONDS       default 3600
 *   BOOKKEEPRR_SIGNIN_FAILURE_WINDOW_SECONDS    default 900
 *   BOOKKEEPRR_SIGNIN_LOCKOUT_MEMORY_SECONDS    default 86400
 *   BOOKKEEPRR_TOTP_MAX_ATTEMPTS                default 5
 *
 * Pure module (no DB, no Next imports) so the test setup can reset it.
 */

import { isPrivateNetworkIp } from './forward-auth/cidr';

export type SignInLimitConfig = {
  enabled: boolean;
  maxFailuresPerAccount: number;
  maxFailuresPerIp: number;
  maxFailuresPerDevice: number;
  lockoutSeconds: number;
  maxLockoutSeconds: number;
  failureWindowSeconds: number;
  lockoutMemorySeconds: number;
  totpMaxAttempts: number;
};

export type SignInKeys = {
  username?: string | null;
  ip: string | null;
  /**
   * The limiter key of a verified known-device token for this account
   * (knownDeviceFor()). Never pass anything a client sent unverified.
   */
  device?: string | null;
};

export type SignInCheck = { ok: true } | { ok: false; retryAfterSeconds: number };

/** A reserved attempt slot; settle it exactly once (extra calls are no-ops). */
export type SignInTicket = {
  /** Wrong credentials: count a failure on every key. */
  fail(): void;
  /** Completed sign-in: clear the account's (and the device's) failures. */
  succeed(): void;
  /** Neither (e.g. password right, second factor pending): just free the slot. */
  release(): void;
};

export type SignInReservation =
  { ok: true; ticket: SignInTicket } | { ok: false; retryAfterSeconds: number };

/**
 * `lockedUntil` keeps the end of the last lockout after it has passed (0 =
 * never locked): it is what makes a key remember its failures longer (see
 * isForgotten).
 */
type Bucket = { failures: number; lastFailureAt: number; lockedUntil: number; inFlight: number };

/** Map size above which settled, unlocked entries are pruned. */
const MAX_ENTRIES = 10_000;
/** Hard ceiling: past it even locked entries go, oldest first (memory bound). */
const HARD_MAX_ENTRIES = 100_000;
/** Longest username (or IP) kept as a key; longer input is truncated. */
export const MAX_KEY_LENGTH = 320;
/** A challenge token lives 5 minutes; keep its counter a little longer. */
const CHALLENGE_TTL_MS = 10 * 60 * 1000;

const accounts = new Map<string, Bucket>();
const ips = new Map<string, Bucket>();
/** Known devices (verified tokens), each with its own small budget. */
const devices = new Map<string, Bucket>();
const challenges = new Map<string, { failures: number; expiresAt: number }>();

function intEnv(name: string, fallback: number): number {
  const raw = process.env[name];
  if (raw === undefined || raw.trim() === '') return fallback;
  const n = Number(raw);
  return Number.isInteger(n) && n > 0 ? n : fallback;
}

export function signInLimitConfig(): SignInLimitConfig {
  const flag = (process.env.BOOKKEEPRR_SIGNIN_RATE_LIMIT ?? '').trim().toLowerCase();
  return {
    enabled: !['off', '0', 'false', 'no'].includes(flag),
    maxFailuresPerAccount: intEnv('BOOKKEEPRR_SIGNIN_MAX_FAILURES_PER_ACCOUNT', 5),
    maxFailuresPerIp: intEnv('BOOKKEEPRR_SIGNIN_MAX_FAILURES_PER_IP', 20),
    maxFailuresPerDevice: intEnv('BOOKKEEPRR_SIGNIN_MAX_FAILURES_PER_DEVICE', 5),
    lockoutSeconds: intEnv('BOOKKEEPRR_SIGNIN_LOCKOUT_SECONDS', 30),
    maxLockoutSeconds: intEnv('BOOKKEEPRR_SIGNIN_MAX_LOCKOUT_SECONDS', 3600),
    failureWindowSeconds: intEnv('BOOKKEEPRR_SIGNIN_FAILURE_WINDOW_SECONDS', 900),
    lockoutMemorySeconds: intEnv('BOOKKEEPRR_SIGNIN_LOCKOUT_MEMORY_SECONDS', 86400),
    totpMaxAttempts: intEnv('BOOKKEEPRR_TOTP_MAX_ATTEMPTS', 5),
  };
}

function accountKey(username: string | null | undefined): string | null {
  const k = username?.trim().toLowerCase().slice(0, MAX_KEY_LENGTH);
  return k ? k : null;
}

/**
 * IPv4 as is; IPv6 bucketed by /56. One host usually owns a whole /64 and a
 * home connection is commonly delegated a /56, so rotating addresses inside
 * a customer's allocation does not buy fresh budgets.
 */
export function ipBucketKey(ip: string | null): string | null {
  if (ip === null) return null;
  const v = ip.trim().slice(0, MAX_KEY_LENGTH);
  if (v.length === 0) return null;
  if (!v.includes(':')) return v;
  const [head = ''] = v.split('%');
  const halves = head.split('::');
  const left = halves[0] ? halves[0].split(':') : [];
  const right = halves.length > 1 && halves[1] ? halves[1].split(':') : [];
  if (left.some((h) => h.includes('.')) || right.some((h) => h.includes('.'))) return v;
  const missing = halves.length > 1 ? Math.max(8 - left.length - right.length, 0) : 0;
  const groups = [...left, ...Array<string>(missing).fill('0'), ...right];
  if (groups.length !== 8) return v;
  const words = groups.slice(0, 4).map((g) => parseInt(g, 16) || 0);
  words[3] = words[3]! & 0xff00;
  return `${words.map((w) => w.toString(16)).join(':')}::/56`;
}

/** See isPrivateNetworkIp (forward-auth/cidr.ts). */
export const isSharedProxyRange = isPrivateNetworkIp;

type Keys = {
  acct: string | null;
  ip: string | null;
  device: string | null;
  /** The IP looks like a shared reverse proxy (see isSharedProxyRange). */
  sharedIp: boolean;
};

function resolveKeys(keys: SignInKeys): Keys {
  const device = keys.device?.slice(0, MAX_KEY_LENGTH) || null;
  return {
    acct: accountKey(keys.username),
    ip: ipBucketKey(keys.ip),
    device,
    sharedIp: isSharedProxyRange(keys.ip),
  };
}

function isLocked(b: Bucket, now: number): boolean {
  return b.lockedUntil > now;
}

/** How long a key keeps its failures, in ms (see isForgotten). */
type Memory = { windowMs: number; lockoutMemoryMs: number };

function memoryOf(cfg: SignInLimitConfig): Memory {
  return {
    windowMs: cfg.failureWindowSeconds * 1000,
    lockoutMemoryMs: Math.max(cfg.lockoutMemorySeconds, cfg.failureWindowSeconds) * 1000,
  };
}

/**
 * True once a key's failures no longer count. Quiet time runs from the last
 * failure or the end of the last lockout, whichever is later. A key that was
 * never locked forgets after the failure window; one that has been locked
 * only after the (longer) lockout memory, so sitting out a lockout and then
 * a window does not reset the escalation.
 */
function isForgotten(b: Bucket, now: number, m: Memory): boolean {
  if (isLocked(b, now)) return false;
  const quietSince = Math.max(b.lastFailureAt, b.lockedUntil);
  return now - quietSince > (b.lockedUntil > 0 ? m.lockoutMemoryMs : m.windowMs);
}

/**
 * Bound memory without ever dropping an attempt in flight or (below the hard
 * ceiling) an active lockout: settled, unlocked entries go first, stale ones
 * before recent ones.
 */
function prune(map: Map<string, Bucket>, now: number, m: Memory): void {
  if (map.size <= MAX_ENTRIES) return;
  for (const [k, v] of map) {
    if (v.inFlight === 0 && isForgotten(v, now, m)) map.delete(k);
  }
  for (const [k, v] of map) {
    if (map.size <= MAX_ENTRIES) break;
    if (v.inFlight === 0 && !isLocked(v, now)) map.delete(k);
  }
  for (const [k, v] of map) {
    if (map.size <= HARD_MAX_ENTRIES) break;
    if (v.inFlight === 0) map.delete(k);
  }
}

function bucket(map: Map<string, Bucket>, key: string, now: number, m: Memory): Bucket {
  let b = map.get(key);
  if (b === undefined) {
    b = { failures: 0, lastFailureAt: now, lockedUntil: 0, inFlight: 0 };
    map.set(key, b);
  } else if (isForgotten(b, now, m)) {
    b.failures = 0;
    b.lockedUntil = 0;
  }
  return b;
}

function peek(map: Map<string, Bucket>, key: string | null): Bucket | undefined {
  return key === null ? undefined : map.get(key);
}

function effectiveFailures(b: Bucket, now: number, m: Memory): number {
  return isForgotten(b, now, m) ? 0 : b.failures;
}

/**
 * Seconds until this key admits another attempt (0 = now). Locked keys wait
 * out the lockout. Unlocked keys are full while failures plus attempts still
 * being checked reach the budget; that clears within a second or so.
 */
function waitFor(b: Bucket | undefined, max: number, now: number, m: Memory): number {
  if (b === undefined) return 0;
  if (isLocked(b, now)) return Math.ceil((b.lockedUntil - now) / 1000);
  if (b.inFlight > 0 && effectiveFailures(b, now, m) + b.inFlight >= max) return 1;
  return 0;
}

/**
 * The admission decision shared by checkSignIn and reserveSignIn: seconds to
 * wait, 0 = go ahead.
 *
 * - A known device answers to its own budget only (not the account's, not
 *   the IP's): that is how the owner signs in while someone else is
 *   guessing, or while everyone behind one proxy IP is locked out.
 * - Otherwise the account budget is strict: a locked account admits nobody.
 * - The IP budget is strict for public addresses and for attempts that name
 *   no account. A full private/CGNAT address still admits an attempt at an
 *   account within its own budget (see the file comment: proxies outside
 *   the trusted list).
 */
function admit(k: Keys, cfg: SignInLimitConfig, now: number): number {
  const m = memoryOf(cfg);
  if (k.device !== null) {
    return waitFor(peek(devices, k.device), cfg.maxFailuresPerDevice, now, m);
  }
  const acctWait = waitFor(peek(accounts, k.acct), cfg.maxFailuresPerAccount, now, m);
  if (acctWait > 0) return acctWait;
  const ipWait = waitFor(peek(ips, k.ip), cfg.maxFailuresPerIp, now, m);
  if (ipWait === 0 || (k.acct !== null && k.sharedIp)) return 0;
  return ipWait;
}

function bump(
  map: Map<string, Bucket>,
  key: string,
  max: number,
  cfg: SignInLimitConfig,
  now: number,
): void {
  const m = memoryOf(cfg);
  const b = bucket(map, key, now, m);
  b.failures += 1;
  b.lastFailureAt = now;
  if (b.failures >= max) {
    const exp = Math.min(b.failures - max, 30);
    const seconds = Math.min(cfg.lockoutSeconds * 2 ** exp, cfg.maxLockoutSeconds);
    b.lockedUntil = now + seconds * 1000;
  }
  // Re-insert so Map order tracks recency for pruning.
  map.delete(key);
  map.set(key, b);
  prune(map, now, m);
}

function clear(map: Map<string, Bucket>, key: string | null): void {
  if (key === null) return;
  const b = map.get(key);
  if (b === undefined) return;
  if (b.inFlight > 0) {
    b.failures = 0;
    b.lockedUntil = 0;
  } else {
    map.delete(key);
  }
}

function recordFailure(k: Keys, cfg: SignInLimitConfig, now: number): void {
  if (k.acct !== null) bump(accounts, k.acct, cfg.maxFailuresPerAccount, cfg, now);
  if (k.device !== null) {
    // A known device's failures stay off the IP budget: everyone behind the
    // same proxy must not pay for the owner's typos.
    bump(devices, k.device, cfg.maxFailuresPerDevice, cfg, now);
  } else if (k.ip !== null) {
    bump(ips, k.ip, cfg.maxFailuresPerIp, cfg, now);
  }
}

/** Whether a sign-in attempt for these keys may proceed right now. */
export function checkSignIn(keys: SignInKeys): SignInCheck {
  const cfg = signInLimitConfig();
  if (!cfg.enabled) return { ok: true };
  const wait = admit(resolveKeys(keys), cfg, Date.now());
  return wait > 0 ? { ok: false, retryAfterSeconds: wait } : { ok: true };
}

function clearSuccess(k: Keys): void {
  clear(devices, k.device);
  // An unknown client only gets this far while the account is not locked. A
  // known device can sign in during a lockout; that must not reopen the
  // account to whoever is guessing, so a running lockout is left alone.
  const acct = peek(accounts, k.acct);
  if (k.device !== null && acct !== undefined && isLocked(acct, Date.now())) return;
  clear(accounts, k.acct);
}

const NOOP_TICKET: SignInTicket = { fail() {}, succeed() {}, release() {} };

/**
 * Check and, when allowed, reserve an attempt slot in one synchronous step,
 * before any slow work (argon2). Reserved slots count against the budgets
 * until settled, so a burst of parallel guesses cannot all pass the check
 * before the first failure is recorded.
 */
export function reserveSignIn(keys: SignInKeys): SignInReservation {
  const cfg = signInLimitConfig();
  if (!cfg.enabled) return { ok: true, ticket: NOOP_TICKET };
  const now = Date.now();
  const m = memoryOf(cfg);
  const k = resolveKeys(keys);
  const wait = admit(k, cfg, now);
  if (wait > 0) return { ok: false, retryAfterSeconds: wait };

  const held: Array<[Map<string, Bucket>, string]> = [];
  const slots: ReadonlyArray<readonly [Map<string, Bucket>, string | null]> =
    k.device !== null
      ? [[devices, k.device]]
      : [
          [accounts, k.acct],
          [ips, k.ip],
        ];
  for (const [map, key] of slots) {
    if (key === null) continue;
    bucket(map, key, now, m).inFlight += 1;
    held.push([map, key]);
  }
  let settled = false;
  const settle = (then: () => void): void => {
    if (settled) return;
    settled = true;
    for (const [map, key] of held) {
      const b = map.get(key);
      if (b !== undefined) b.inFlight = Math.max(0, b.inFlight - 1);
    }
    then();
    for (const [map, key] of held) {
      const b = map.get(key);
      if (b !== undefined && b.inFlight === 0 && b.failures === 0 && !isLocked(b, Date.now())) {
        map.delete(key);
      }
    }
  };
  return {
    ok: true,
    ticket: {
      fail: () => settle(() => recordFailure(k, signInLimitConfig(), Date.now())),
      succeed: () => settle(() => clearSuccess(k)),
      release: () => settle(() => {}),
    },
  };
}

/** Count a failed attempt (wrong password, wrong code, bad token...). */
export function noteSignInFailure(keys: SignInKeys): void {
  const cfg = signInLimitConfig();
  if (!cfg.enabled) return;
  recordFailure(resolveKeys(keys), cfg, Date.now());
}

/** A completed sign-in: forget the account's failures (and the device's). */
export function noteSignInSuccess(keys: SignInKeys): void {
  clearSuccess(resolveKeys(keys));
}

/**
 * Admin recovery ("Unlock sign-in"): forget an account's failures and
 * lockout, and those of its known devices, its shared opportunistic budget
 * and its signed-in budget (`<userId>:<deviceId>`, `opportunistic:<userId>`
 * and `signed-in:<userId>` device keys). IP budgets
 * are left alone: they are shared by everyone behind an address. True when
 * anything was locked.
 */
export function clearAccountLockout(username: string, userId: number): boolean {
  const now = Date.now();
  let wasLocked = false;
  const acct = accountKey(username);
  const a = peek(accounts, acct);
  if (a !== undefined && isLocked(a, now)) wasLocked = true;
  clear(accounts, acct);
  const prefix = `${userId}:`;
  const shared = new Set([`signed-in:${userId}`, `opportunistic:${userId}`]);
  for (const key of [...devices.keys()]) {
    if (!shared.has(key) && !key.startsWith(prefix)) continue;
    const d = devices.get(key);
    if (d !== undefined && isLocked(d, now)) wasLocked = true;
    clear(devices, key);
  }
  return wasLocked;
}

/** Current map sizes (tests). */
export function limiterSizes(): { accounts: number; ips: number; devices: number } {
  return { accounts: accounts.size, ips: ips.size, devices: devices.size };
}

/** Count a wrong code against one TOTP challenge token. */
export function noteChallengeFailure(challengeToken: string): void {
  const now = Date.now();
  const c = challenges.get(challengeToken);
  if (c === undefined || c.expiresAt <= now) {
    challenges.set(challengeToken, { failures: 1, expiresAt: now + CHALLENGE_TTL_MS });
  } else {
    c.failures += 1;
  }
  if (challenges.size > MAX_ENTRIES) {
    for (const [k, v] of challenges) if (v.expiresAt <= now) challenges.delete(k);
    for (const k of challenges.keys()) {
      if (challenges.size <= MAX_ENTRIES) break;
      challenges.delete(k);
    }
  }
}

/** True once a challenge token has used up its wrong-code allowance. */
export function isChallengeExhausted(challengeToken: string): boolean {
  const c = challenges.get(challengeToken);
  if (c === undefined) return false;
  if (c.expiresAt <= Date.now()) {
    challenges.delete(challengeToken);
    return false;
  }
  return c.failures >= signInLimitConfig().totpMaxAttempts;
}

/** Forget every counter (tests, and nothing else). */
export function resetSignInLimits(): void {
  accounts.clear();
  ips.clear();
  devices.clear();
  challenges.clear();
}

/** "30 seconds", "1 minute", "15 minutes" (rounded up to whole minutes). */
export function formatRetryAfter(seconds: number): string {
  if (seconds < 60) return `${seconds} ${seconds === 1 ? 'second' : 'seconds'}`;
  const minutes = Math.ceil(seconds / 60);
  return `${minutes} ${minutes === 1 ? 'minute' : 'minutes'}`;
}
