import { z } from 'zod';
import { defineSetting } from '@/server/db/settings';
import type { DownloadClientKind } from '@/server/db/downloads';

/**
 * Torrents whose download row was removed while the torrent stayed in the
 * client (history clear, "remove from activity" without files, deleting an
 * indexer). `qbt_adopt` treats them as known so it never re-adopts and
 * re-imports them. An entry is forgotten once the client no longer holds the
 * torrent.
 */
const IgnoredRefSchema = z.object({ client: z.string(), ref: z.string() });
const adoptIgnoreSetting = defineSetting('downloads.adopt_ignore', z.array(IgnoredRefSchema), []);

/** Only torrent clients are scanned by adopt. */
const ADOPTABLE: ReadonlySet<string> = new Set(['qbittorrent', 'rtorrent']);

export async function ignoreClientRefs(
  rows: { client: DownloadClientKind; clientRef: string }[],
): Promise<void> {
  const add = rows.filter((r) => ADOPTABLE.has(r.client));
  if (add.length === 0) return;
  const current = await adoptIgnoreSetting.get();
  const seen = new Set(current.map((e) => `${e.client}\u0000${e.ref}`));
  const next = [...current];
  for (const r of add) {
    const ref = r.clientRef.toLowerCase();
    const key = `${r.client}\u0000${ref}`;
    if (seen.has(key)) continue;
    seen.add(key);
    next.push({ client: r.client, ref });
  }
  if (next.length !== current.length) await adoptIgnoreSetting.set(next);
}

/** Lower-cased refs adopt must skip for this client. */
export async function ignoredClientRefs(client: DownloadClientKind): Promise<Set<string>> {
  const all = await adoptIgnoreSetting.get();
  return new Set(all.filter((e) => e.client === client).map((e) => e.ref));
}

/** Forget this client's entries whose torrent the client no longer holds. */
export async function pruneIgnoredClientRefs(
  client: DownloadClientKind,
  present: Set<string>,
): Promise<void> {
  const all = await adoptIgnoreSetting.get();
  const next = all.filter((e) => e.client !== client || present.has(e.ref));
  if (next.length !== all.length) await adoptIgnoreSetting.set(next);
}
