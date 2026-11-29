import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { seedDb, type SeedHandle } from '../../../integration/helpers/seed';
import { defineSetting } from '@/server/db/settings';
import { QbtConnectionSchema, qbtConnectionSetting } from '@/server/db/settings/qbt';
import {
  isTorrentClientConfigured,
  torrentClientSetting,
} from '@/server/db/settings/torrent-client';

let h: SeedHandle;
beforeEach(async () => {
  h = await seedDb({ skipDefaultSeries: true });
});
afterEach(() => h.cleanup());

// Simulates an old install: writes the raw legacy row only.
const rawQbt = defineSetting('qbt.connection', QbtConnectionSchema, {
  host: '',
  port: 8080,
  username: '',
  password: '',
  useHttps: false,
});
const configuredQbt = {
  host: 'qbt',
  port: 8080,
  username: 'admin',
  password: 'pw',
  useHttps: false,
};

describe('torrentClientSetting', () => {
  it('strips userinfo from a qBittorrent host saved before the @ check', async () => {
    await rawQbt.set({ ...configuredQbt, host: 'admin:hunter2@qbt' });
    expect((await torrentClientSetting.get()).qbittorrent.host).toBe('qbt');
    // ...and on the migrated torrent.client row as well.
    const cur = await torrentClientSetting.get();
    await torrentClientSetting.set({
      ...cur,
      qbittorrent: { ...cur.qbittorrent, host: 'u@qbt2' },
    });
    expect((await torrentClientSetting.get()).qbittorrent.host).toBe('qbt2');
    expect((await qbtConnectionSetting.get()).host).toBe('qbt2');
  });

  it('fresh install: kind null, downloadDir "", no mappings', async () => {
    expect(await torrentClientSetting.get()).toMatchObject({
      kind: null,
      downloadDir: '',
      pathMappings: [],
    });
  });

  it('upgrade: configured qbt.connection seeds kind qbittorrent and the old save path', async () => {
    await rawQbt.set(configuredQbt);
    expect(await torrentClientSetting.get()).toMatchObject({
      kind: 'qbittorrent',
      qbittorrent: { host: 'qbt', password: 'pw' },
      downloadDir: '/media/downloads/incomplete',
    });
  });

  it('upgrade: unconfigured qbt.connection seeds kind null and downloadDir ""', async () => {
    await rawQbt.set({ ...configuredQbt, host: 'qbt', username: '' });
    expect(await torrentClientSetting.get()).toMatchObject({ kind: null, downloadDir: '' });
  });

  it('once torrent.client is stored, qbt.connection is no longer consulted', async () => {
    await rawQbt.set(configuredQbt);
    await torrentClientSetting.get();
    await rawQbt.set({ ...configuredQbt, host: 'other' });
    expect((await torrentClientSetting.get()).qbittorrent.host).toBe('qbt');
  });

  it('qbtConnectionSetting.set writes the qbittorrent block without changing kind', async () => {
    const cur = await torrentClientSetting.get();
    await torrentClientSetting.set({ ...cur, kind: 'rtorrent' });
    await qbtConnectionSetting.set(configuredQbt);
    expect((await torrentClientSetting.get()).kind).toBe('rtorrent');
    expect(await qbtConnectionSetting.get()).toEqual(configuredQbt);
  });

  it('qbtConnectionSetting.set on a fresh install activates qBittorrent once configured', async () => {
    await qbtConnectionSetting.set({ ...configuredQbt, host: '' });
    expect((await torrentClientSetting.get()).kind).toBeNull();
    await qbtConnectionSetting.set(configuredQbt);
    expect((await torrentClientSetting.get()).kind).toBe('qbittorrent');
  });

  it('isTorrentClientConfigured: rtorrent requires an http(s) url', async () => {
    const base = await torrentClientSetting.get();
    const rt = (url: string) =>
      isTorrentClientConfigured({
        ...base,
        kind: 'rtorrent',
        rtorrent: { url, username: '', password: '' },
      });
    expect(rt('http://rt:5000/RPC2')).toBe(true);
    expect(rt('')).toBe(false);
    expect(rt('rt:5000')).toBe(false);
  });
});
