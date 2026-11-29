import type { ContentType } from '@/server/content-type';
import type { TorznabConfig } from '@/server/integrations/indexers/types';
import {
  listIndexers,
  insertIndexer,
  updateIndexer,
  parseIndexerConfig,
} from '@/server/db/indexers';
import { listProwlarrIndexers, type ProwlarrIndexer } from '@/server/integrations/prowlarr';
import { prowlarrConnectionSetting, isProwlarrConfigured } from '@/server/db/settings/prowlarr';
import { logger } from '@/server/logger';
import { z } from 'zod';
import { defineSetting } from '@/server/db/settings';

/** Newznab subcat id → content types it satisfies. */
const CATEGORY_MAP: { cat: string; types: ContentType[] }[] = [
  { cat: '7020', types: ['ebook', 'light_novel'] },
  { cat: '7030', types: ['comic', 'manga'] },
  { cat: '3030', types: ['audiobook'] },
];

export function deriveContentTypeCategories(
  categories: number[],
): Partial<Record<ContentType, string>> {
  const set = new Set(categories.map(String));
  const out: Partial<Record<ContentType, string>> = {};
  for (const { cat, types } of CATEGORY_MAP) {
    if (set.has(cat)) for (const t of types) out[t] = cat;
  }
  return out;
}

/**
 * Per managed row, what the last sync wrote: whether the sync itself disabled
 * the row, and the Prowlarr-derived matching fields. A field that still equals
 * what sync wrote follows Prowlarr; one the user changed is left alone. A row
 * disabled by the user (not by sync) is never re-enabled.
 */
const SyncedFieldsSchema = z.object({
  contentTypes: z.array(z.string()),
  categoryByContentType: z.record(z.string(), z.string()),
  queryTemplate: z.string(),
});
const RowSyncStateSchema = z.object({
  autoDisabled: z.boolean().optional(),
  synced: SyncedFieldsSchema.optional(),
});
type RowSyncState = z.infer<typeof RowSyncStateSchema>;
const prowlarrSyncStateSetting = defineSetting(
  'prowlarr.sync_state',
  z.record(z.string(), RowSyncStateSchema),
  {},
);

/** The user changed a managed row's enabled flag: sync no longer owns it. */
export async function clearProwlarrAutoDisabled(rowId: number): Promise<void> {
  const state = await prowlarrSyncStateSetting.get();
  const row = state[String(rowId)];
  if (!row?.autoDisabled) return;
  state[String(rowId)] = { ...row, autoDisabled: false };
  await prowlarrSyncStateSetting.set(state);
}

function sameJson(a: unknown, b: unknown): boolean {
  return JSON.stringify(a) === JSON.stringify(b);
}

export type ProwlarrSyncResult = { added: number; updated: number; disabled: number };

const DEFAULT_POLL_INTERVAL_SECONDS = 900;

function buildConfig(
  conn: { apiKey: string },
  ix: ProwlarrIndexer,
  pollIntervalSeconds: number = DEFAULT_POLL_INTERVAL_SECONDS,
): TorznabConfig {
  const categoryByContentType = deriveContentTypeCategories(ix.categories);
  return {
    kind: 'torznab',
    queryTemplate: '{title} {extra}',
    contentTypes: Object.keys(categoryByContentType) as ContentType[],
    categoryByContentType,
    apiKey: conn.apiKey,
    pollIntervalSeconds,
    prowlarrIndexerId: ix.id,
  };
}

export async function syncProwlarr(): Promise<ProwlarrSyncResult> {
  const log = logger().child({ component: 'prowlarr_sync' });
  const conn = await prowlarrConnectionSetting.get();
  if (!isProwlarrConfigured(conn)) throw new Error('prowlarr not configured');

  const remote = await listProwlarrIndexers(conn);
  const remoteById = new Map(remote.map((r) => [r.id, r]));

  const rows = await listIndexers();
  // Managed rows: torznab rows whose config carries a prowlarrIndexerId.
  const managed = new Map<number, (typeof rows)[number]>();
  for (const row of rows) {
    if (row.kind !== 'torznab') continue;
    const cfg = parseIndexerConfig(row.configJson, 'torznab');
    if (cfg.kind === 'torznab' && cfg.prowlarrIndexerId !== undefined)
      managed.set(cfg.prowlarrIndexerId, row);
  }

  const state: Record<string, RowSyncState> = await prowlarrSyncStateSetting.get();
  const synced = (cfg: TorznabConfig) => ({
    contentTypes: [...cfg.contentTypes],
    categoryByContentType: { ...cfg.categoryByContentType } as Record<string, string>,
    queryTemplate: cfg.queryTemplate,
  });

  const addedIds: string[] = [];
  const base = conn.url.replace(/\/$/, '');
  let added = 0,
    updated = 0,
    disabled = 0;

  for (const ix of remote) {
    try {
      const baseUrl = `${base}/${ix.id}/api`;
      const existing = managed.get(ix.id);
      if (existing) {
        // Preserve the user's poll interval (a bookkeeprr-local setting, not
        // derived from Prowlarr) across re-syncs; only categories/name/url and
        // enable-on-reappear are Prowlarr-owned.
        const existingCfg = parseIndexerConfig(existing.configJson, 'torznab');
        const pollIntervalSeconds =
          existingCfg.kind === 'torznab'
            ? existingCfg.pollIntervalSeconds
            : DEFAULT_POLL_INTERVAL_SECONDS;
        const derived = buildConfig(conn, ix, pollIntervalSeconds);
        const rowState = state[String(existing.id)] ?? {};
        // Content types, categories and the query template follow Prowlarr
        // only while they still hold what the last sync wrote; a user edit
        // sticks. (A row synced before this was tracked has nothing to
        // compare with and takes the derived values once.)
        const last = rowState.synced;
        const keep = <K extends keyof typeof derived & keyof NonNullable<typeof last>>(
          key: K,
        ): boolean =>
          existingCfg.kind === 'torznab' &&
          last !== undefined &&
          !sameJson(existingCfg[key], last[key]);
        const cfg: TorznabConfig =
          existingCfg.kind === 'torznab'
            ? {
                ...derived,
                contentTypes: keep('contentTypes')
                  ? existingCfg.contentTypes
                  : derived.contentTypes,
                categoryByContentType: keep('categoryByContentType')
                  ? existingCfg.categoryByContentType
                  : derived.categoryByContentType,
                queryTemplate: keep('queryTemplate')
                  ? existingCfg.queryTemplate
                  : derived.queryTemplate,
              }
            : derived;
        // Re-enable only a row this sync disabled, once Prowlarr has it enabled.
        const reEnable = ix.enable && !existing.enabled && rowState.autoDisabled === true;
        await updateIndexer(existing.id, {
          name: ix.name,
          baseUrl,
          configJson: cfg,
          ...(reEnable ? { enabled: true } : {}),
        });
        state[String(existing.id)] = {
          // Enabled now (by sync or by the user): sync no longer owns the flag.
          autoDisabled: reEnable || existing.enabled ? false : rowState.autoDisabled,
          synced: synced(derived),
        };
        updated++;
      } else {
        const cfg = buildConfig(conn, ix);
        const id = await insertIndexer({
          kind: 'torznab',
          name: ix.name,
          baseUrl,
          enabled: ix.enable,
          configJson: cfg,
        });
        // Added disabled because Prowlarr has it disabled: sync owns the flag.
        state[String(id)] = { autoDisabled: !ix.enable, synced: synced(cfg) };
        addedIds.push(String(id));
        added++;
      }
    } catch (err) {
      log.warn(
        { prowlarrId: ix.id, err: (err as Error).message },
        'prowlarr sync: indexer failed; continuing',
      );
    }
  }

  // Disable managed rows whose Prowlarr indexer is gone or disabled there.
  for (const [pid, row] of managed) {
    const r = remoteById.get(pid);
    if ((r === undefined || r.enable === false) && row.enabled) {
      await updateIndexer(row.id, { enabled: false });
      state[String(row.id)] = { ...state[String(row.id)], autoDisabled: true };
      disabled++;
    }
  }

  // Forget rows that no longer exist (deleted indexers).
  const live = new Set([...rows.map((r) => String(r.id)), ...addedIds]);
  for (const k of Object.keys(state)) if (!live.has(k)) delete state[k];
  await prowlarrSyncStateSetting.set(state);

  log.info({ added, updated, disabled }, 'prowlarr sync complete');
  return { added, updated, disabled };
}
