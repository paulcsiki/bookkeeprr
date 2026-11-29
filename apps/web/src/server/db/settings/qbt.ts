import type { z } from 'zod';
import { QbtConnectionSchema } from '@/server/openapi/schemas/settings';
import type { SettingAccessor } from '../settings';
import { torrentClientSetting } from './torrent-client';

// Single-sourced in the OpenAPI schema module (also the PUT /api/settings/qbt body).
export { QbtConnectionSchema };

export type QbtConnection = z.infer<typeof QbtConnectionSchema>;

/**
 * View over the `qbittorrent` block of `torrent.client`. `set` never changes an
 * existing `kind`; on a fresh install (`kind` null) a configured qBit block
 * activates qBittorrent, so legacy qBit-only setup flows keep working.
 */
export const qbtConnectionSetting: SettingAccessor<QbtConnection> = {
  key: 'qbt.connection',
  async get() {
    return (await torrentClientSetting.get()).qbittorrent;
  },
  async set(value) {
    const validated = QbtConnectionSchema.parse(value);
    const cur = await torrentClientSetting.get();
    const kind = cur.kind === null && isQbtConfigured(validated) ? 'qbittorrent' : cur.kind;
    await torrentClientSetting.set({ ...cur, kind, qbittorrent: validated });
  },
};

export function isQbtConfigured(c: QbtConnection): boolean {
  return c.host.length > 0 && c.username.length > 0;
}
