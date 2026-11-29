/**
 * Results an interactive search actually returned, remembered with what the
 * server made of them, so a grab can (a) tell an offered result from a
 * hand-made one and (b) file it exactly as the search showed it.
 *
 * POST /api/search/interactive/grab takes the item from the client. Members
 * may grab what a search offered (including results that did not match the
 * series), but a free-form magnet or torrent link is admin-only. The series,
 * title and parsed target are taken from the remembered entry, never from
 * the request, so a member cannot misfile a download.
 *
 * Entries are bound to the caller who searched (user id, or the system API
 * key) and the series they searched, so one user cannot grab another user's
 * result, or a result into a series nobody searched it for.
 *
 * In memory, per server process (the API routes run in one process), bounded
 * and short-lived: a result is grabbable for a few hours after the search.
 */
import type { AuthActor } from '@/server/auth/session-middleware';

const TTL_MS = 6 * 60 * 60 * 1000;
const MAX_ENTRIES = 20_000;

/** A search result as the interactive search returned (and parsed) it. */
export type OfferedResult = {
  seriesId: number;
  indexerId: number;
  guid: string;
  title: string;
  link: string;
  sizeBytes: number;
  seeders: number;
  leechers: number;
  publishedAt: Date;
  targetKind: 'volume' | 'chapter' | 'batch';
  targetLow: number | null;
  targetHigh: number | null;
  group: string | null;
  language: 'en' | 'jp';
  /** The match score, or null for a result that did not match the series. */
  score: number | null;
};

const offered = new Map<string, { result: OfferedResult; at: number }>();

/** Who an entry belongs to: `user:<id>` or `system` (the X-Api-Key). */
export function offeredResultCaller(actor: AuthActor): string {
  return actor === 'system' ? 'system' : `user:${actor.userId}`;
}

function keyOf(caller: string, seriesId: number, indexerId: number, guid: string): string {
  return [caller, seriesId, indexerId, guid].join('\u0000');
}

export function rememberOfferedResult(caller: string, result: OfferedResult): void {
  const key = keyOf(caller, result.seriesId, result.indexerId, result.guid);
  offered.delete(key); // re-insert so Map order stays oldest-first
  offered.set(key, { result, at: Date.now() });
  while (offered.size > MAX_ENTRIES) {
    const oldest = offered.keys().next().value;
    if (oldest === undefined) break;
    offered.delete(oldest);
  }
}

/**
 * The result this caller's search of this series offered recently with
 * exactly this link, or null.
 */
export function offeredResultFor(
  caller: string,
  seriesId: number,
  indexerId: number,
  guid: string,
  link: string,
): OfferedResult | null {
  const key = keyOf(caller, seriesId, indexerId, guid);
  const hit = offered.get(key);
  if (hit === undefined) return null;
  if (Date.now() - hit.at > TTL_MS) {
    offered.delete(key);
    return null;
  }
  return hit.result.link === link ? hit.result : null;
}

export function __resetOfferedResultsForTests(): void {
  offered.clear();
}
