import { createHash } from 'node:crypto';
import { NextResponse } from 'next/server';
import { ipBucketKey, formatRetryAfter, signInLimitConfig } from './sign-in-limiter';

/**
 * Miss budget for the two anonymous token routes (mobile refresh and exchange).
 *
 * A miss on these routes is a plain read, so there is no write-lock cost to
 * protect, and they name no account. The strict sign-in IP budget would let
 * anyone lock a whole household out when the server sits behind a proxy that
 * is not in the trusted list (every client shares one address). So the budget
 * here is much larger and never escalates: past `MAX_MISSES_PER_IP` misses in
 * the window the address is refused until its oldest miss ages out. The same
 * bad token presented over and over is cut off sooner (`MAX_MISSES_PER_TOKEN`).
 * In-memory; a restart clears it. Limited requests get 429 + Retry-After.
 */
export const MAX_MISSES_PER_IP = 300;
export const MAX_MISSES_PER_TOKEN = 10;
const MAX_KEYS = 20_000;

const ipMisses = new Map<string, number[]>();
const tokenMisses = new Map<string, number[]>();

function windowMs(): number {
  return signInLimitConfig().failureWindowSeconds * 1000;
}

function live(map: Map<string, number[]>, key: string, now: number): number[] {
  const kept = (map.get(key) ?? []).filter((t) => t > now - windowMs());
  if (kept.length === 0) map.delete(key);
  else map.set(key, kept);
  return kept;
}

function tokenKey(ip: string | null, credential: string): string {
  return `${ipBucketKey(ip) ?? ''}|${createHash('sha256').update(credential).digest('hex')}`;
}

function wait(hits: number[], max: number, now: number): number {
  if (hits.length < max) return 0;
  const frees = hits[hits.length - max]! + windowMs();
  return Math.max(1, Math.ceil((frees - now) / 1000));
}

/** A 429 when this address (or this address + credential) is over its miss budget, else null. */
export function anonymousBlocked(ip: string | null, credential: string): NextResponse | null {
  if (!signInLimitConfig().enabled) return null;
  const now = Date.now();
  const bucket = ipBucketKey(ip);
  const secs = Math.max(
    bucket === null ? 0 : wait(live(ipMisses, bucket, now), MAX_MISSES_PER_IP, now),
    wait(live(tokenMisses, tokenKey(ip, credential), now), MAX_MISSES_PER_TOKEN, now),
  );
  if (secs === 0) return null;
  return NextResponse.json(
    { message: `Too many attempts. Try again in ${formatRetryAfter(secs)}.` },
    { status: 429, headers: { 'Retry-After': String(secs) } },
  );
}

/** Record one refused token or code. */
export function noteAnonymousMiss(ip: string | null, credential: string): void {
  const now = Date.now();
  const bucket = ipBucketKey(ip);
  for (const [map, key] of [
    [ipMisses, bucket],
    [tokenMisses, tokenKey(ip, credential)],
  ] as const) {
    if (key === null) continue;
    if (!map.has(key) && map.size >= MAX_KEYS) map.delete(map.keys().next().value as string);
    const hits = live(map, key, now);
    hits.push(now);
    map.set(key, hits);
  }
}

export function resetAnonymousLimits(): void {
  ipMisses.clear();
  tokenMisses.clear();
}
