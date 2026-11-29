import { eq } from 'drizzle-orm';
import type { z } from 'zod';
import {
  QbtConnectionSchema,
  RtorrentConnectionSchema,
  TorrentClientKindSchema,
  TorrentClientSettingsSchema,
} from '@/server/openapi/schemas/settings';
import { getDb } from '../client';
import { settings } from '../schema';
import { defineSetting } from '../settings';
import { TORRENT_CLIENT_LABEL as CLIENT_LABEL } from '@/lib/torrent-client-label';

export { RtorrentConnectionSchema, TorrentClientKindSchema, TorrentClientSettingsSchema };

export type TorrentClientKind = z.infer<typeof TorrentClientKindSchema>;
export type TorrentClientSettings = z.infer<typeof TorrentClientSettingsSchema>;

export const TORRENT_CLIENT_LABEL: Record<TorrentClientKind, string> = CLIENT_LABEL;

/** True for a download row's `client` that is a torrent client (not Suwayomi). */
export function isTorrentKind(client: string): client is TorrentClientKind {
  return client in TORRENT_CLIENT_LABEL;
}

/** The save path installs used before the download dir became a setting. */
const LEGACY_DOWNLOAD_DIR = '/media/downloads/incomplete';

const QBT_DEFAULT: z.infer<typeof QbtConnectionSchema> = {
  host: '',
  port: 8080,
  username: '',
  password: '',
  useHttps: false,
};

const DEFAULT: TorrentClientSettings = {
  kind: null,
  qbittorrent: QBT_DEFAULT,
  rtorrent: { url: '', username: '', password: '' },
  downloadDir: '',
  pathMappings: [],
};

const stored = defineSetting('torrent.client', TorrentClientSettingsSchema, DEFAULT);
// Raw legacy accessor (deliberately not the qbt.ts view, which reads torrent.client).
const legacyQbt = defineSetting('qbt.connection', QbtConnectionSchema, QBT_DEFAULT);

async function hasStoredRow(): Promise<boolean> {
  const rows = await getDb()
    .select({ key: settings.key })
    .from(settings)
    .where(eq(settings.key, stored.key))
    .limit(1);
  return rows.length > 0;
}

/**
 * A qBittorrent host saved before saves refused `@` may carry URL userinfo
 * (`admin:pw@qbt`), which would end up in request URLs and in error text shown
 * to members. Only the part after the last `@` is the host.
 */
function stripHostUserinfo(s: TorrentClientSettings): TorrentClientSettings {
  const host = s.qbittorrent.host;
  const at = host.lastIndexOf('@');
  if (at === -1) return s;
  return { ...s, qbittorrent: { ...s.qbittorrent, host: host.slice(at + 1) } };
}

export const torrentClientSetting = {
  key: stored.key,
  async get(): Promise<TorrentClientSettings> {
    return stripHostUserinfo(await readSettings());
  },
  set(value: TorrentClientSettings): Promise<void> {
    return stored.set(value);
  },
};

async function readSettings(): Promise<TorrentClientSettings> {
  if (await hasStoredRow()) return stored.get();
  const q = await legacyQbt.get();
  const configured = q.host.length > 0 && q.username.length > 0;
  const seed: TorrentClientSettings = {
    ...DEFAULT,
    kind: configured ? 'qbittorrent' : null,
    qbittorrent: q,
    downloadDir: configured ? LEGACY_DOWNLOAD_DIR : '',
  };
  await stored.set(seed);
  return seed;
}

export function isTorrentClientConfigured(s: TorrentClientSettings): boolean {
  if (s.kind === 'qbittorrent') {
    return s.qbittorrent.host.length > 0 && s.qbittorrent.username.length > 0;
  }
  if (s.kind === 'rtorrent') {
    try {
      const u = new URL(s.rtorrent.url);
      return u.protocol === 'http:' || u.protocol === 'https:';
    } catch {
      return false;
    }
  }
  return false;
}
