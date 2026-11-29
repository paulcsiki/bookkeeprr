// AsyncStorage-backed list of the last 5 server URLs successfully connected to.
// Entries are stored most-recent-first. URLs are deduplicated by lowercased
// protocol+host so that https://Server.example and https://server.example are
// treated as the same entry.

import AsyncStorage from '@react-native-async-storage/async-storage';

const KEY = 'onboarding/recent-server-urls/v1';
const MAX_ENTRIES = 5;

function normalizeUrl(url: string): string {
  try {
    const parsed = new URL(url.trim());
    // Lowercase the protocol and host; preserve path/params as-is.
    return `${parsed.protocol.toLowerCase()}//${parsed.host.toLowerCase()}${parsed.pathname}${parsed.search}${parsed.hash}`;
  } catch {
    return url.trim().toLowerCase();
  }
}

/** Returns up to 5 recent server URLs, most-recent first. */
export async function loadRecentUrls(): Promise<string[]> {
  const raw = await AsyncStorage.getItem(KEY);
  if (raw === null) return [];
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed.filter((v): v is string => typeof v === 'string').slice(0, MAX_ENTRIES);
  } catch {
    return [];
  }
}

/**
 * Prepends `url` to the recent list (after deduplication + normalization) and
 * persists. Keeps at most `MAX_ENTRIES` entries.
 */
export async function addRecentUrl(url: string): Promise<void> {
  const normalized = normalizeUrl(url);
  const current = await loadRecentUrls();
  // Remove any existing entry with the same normalized URL.
  const deduped = current.filter((u) => normalizeUrl(u) !== normalized);
  // Prepend the new URL (use the original casing) and cap to MAX_ENTRIES.
  const next = [url, ...deduped].slice(0, MAX_ENTRIES);
  await AsyncStorage.setItem(KEY, JSON.stringify(next));
}

/** Clears all stored recent URLs (and the recent-servers list). */
export async function clearRecentUrls(): Promise<void> {
  await AsyncStorage.removeItem(KEY);
  await AsyncStorage.removeItem(SERVERS_KEY);
}

// ---------------------------------------------------------------------------
// Recent servers with the account and time (onboarding "Recent servers" list).
// Stored separately; the plain URL list above is the fallback for entries
// saved before this existed.

const SERVERS_KEY = 'onboarding/recent-servers/v2';

export interface RecentServer {
  url: string;
  /** The account signed in with, when known. */
  user?: string | undefined;
  /** Epoch ms of the last successful sign-in, when known. */
  at?: number | undefined;
}

function isRecentServer(v: unknown): v is RecentServer {
  return typeof v === 'object' && v !== null && typeof (v as { url?: unknown }).url === 'string';
}

/** Up to 5 recent servers, most recent first. */
export async function loadRecentServers(): Promise<RecentServer[]> {
  let stored: RecentServer[] = [];
  try {
    const raw = await AsyncStorage.getItem(SERVERS_KEY);
    const parsed = raw === null ? [] : (JSON.parse(raw) as unknown);
    if (Array.isArray(parsed)) stored = parsed.filter(isRecentServer);
  } catch {
    stored = [];
  }
  // Fold in URLs only the legacy list knows about.
  const seen = new Set(stored.map((s) => normalizeUrl(s.url)));
  const legacy = await loadRecentUrls().catch(() => [] as string[]);
  for (const url of legacy) {
    if (!seen.has(normalizeUrl(url))) {
      stored.push({ url });
      seen.add(normalizeUrl(url));
    }
  }
  return stored.slice(0, MAX_ENTRIES);
}

/** Records a successful sign-in to `url` (as `user`), most recent first. */
export async function rememberServer(
  url: string,
  user?: string,
  now: number = Date.now(),
): Promise<void> {
  const current = await loadRecentServers();
  const n = normalizeUrl(url);
  const next = [{ url, user, at: now }, ...current.filter((s) => normalizeUrl(s.url) !== n)].slice(
    0,
    MAX_ENTRIES,
  );
  await AsyncStorage.setItem(SERVERS_KEY, JSON.stringify(next));
  await addRecentUrl(url);
}
