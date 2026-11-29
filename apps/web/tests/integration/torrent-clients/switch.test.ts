import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { seedDb, type SeedHandle } from '../helpers/seed';
import { seedDefaultIndexer } from '@/server/db/indexers';
import { upsertReleaseByGuid } from '@/server/db/releases';
import { insertDownload, getDownload, type DownloadStatus } from '@/server/db/downloads';
import {
  torrentClientSetting,
  type TorrentClientSettings,
} from '@/server/db/settings/torrent-client';
import type * as TorrentClients from '@/server/torrent-clients';

type TorrentClientsModule = typeof TorrentClients;

const removeCalls: { kind: string; hash: string; deleteFiles: boolean }[] = [];
const failingHashes = new Set<string>();
const listCalls: string[][] = [];
/** Hashes the old client still holds; null = every requested hash is held. */
let heldHashes: Set<string> | null = null;
let listFails = false;

vi.mock('@/server/torrent-clients', async (importOriginal) => {
  const orig = await importOriginal<TorrentClientsModule>();
  return {
    ...orig,
    createTorrentClient: (_s: TorrentClientSettings, kind: string) => ({
      kind,
      label: kind,
      listByHashes: async (hashes: string[]) => {
        listCalls.push(hashes);
        if (listFails) throw new Error('unreachable');
        return hashes
          .filter((x) => heldHashes === null || heldHashes.has(x))
          .map((x) => ({ hash: x.toUpperCase() }));
      },
      remove: async (hash: string, opts: { deleteFiles: boolean }) => {
        removeCalls.push({ kind, hash, deleteFiles: opts.deleteFiles });
        if (failingHashes.has(hash)) throw new Error('boom');
      },
    }),
  };
});

const { saveTorrentClientSettings, countLeftovers } =
  await import('@/server/torrent-clients/switch');

let h: SeedHandle;
let releaseId: number;

const QBT: TorrentClientSettings = {
  kind: 'qbittorrent',
  qbittorrent: { host: 'qbt', port: 8080, username: 'u', password: 'qsecret', useHttps: false },
  rtorrent: { url: 'http://rt/RPC2', username: 'ru', password: 'rsecret' },
  downloadDir: '/dl',
  pathMappings: [],
};

async function addDownload(ref: string, status: DownloadStatus, client = 'qbittorrent' as const) {
  return insertDownload({ releaseId, client, clientRef: ref, status });
}

beforeEach(async () => {
  h = await seedDb();
  const indexerId = await seedDefaultIndexer();
  releaseId = await upsertReleaseByGuid({
    indexerId,
    indexerGuid: 'g1',
    seriesId: h.seriesId,
    title: 't',
    link: 'm:1',
    targetKind: 'volume',
    targetLow: 1,
    targetHigh: 1,
    sizeBytes: 0,
    publishedAt: new Date(),
  });
  await torrentClientSetting.set(QBT);
  removeCalls.length = 0;
  failingHashes.clear();
  listCalls.length = 0;
  heldHashes = null;
  listFails = false;
});
afterEach(() => h.cleanup());

describe('saveTorrentClientSettings', () => {
  it('same-kind edit always saves, even with active downloads', async () => {
    await addDownload('a1', 'downloading');
    await addDownload('l1', 'imported');
    const res = await saveTorrentClientSettings(
      { ...QBT, qbittorrent: { ...QBT.qbittorrent, host: 'new-host' } },
      {},
    );
    expect(res).toEqual({ ok: true, cleared: 0, clearErrors: [] });
    expect((await torrentClientSetting.get()).qbittorrent.host).toBe('new-host');
    expect(removeCalls).toEqual([]);
  });

  it('refuses with active downloads on the old client and saves nothing', async () => {
    await addDownload('a1', 'downloading');
    await addDownload('a2', 'queued');
    const res = await saveTorrentClientSettings({ ...QBT, kind: 'rtorrent' }, {});
    expect(res).toEqual({ ok: false, reason: 'active', count: 2 });
    expect((await torrentClientSetting.get()).kind).toBe('qbittorrent');
  });

  it('refuses with leftovers without confirm and saves nothing', async () => {
    await addDownload('l1', 'imported');
    await addDownload('l2', 'imported');
    expect(await countLeftovers('qbittorrent')).toBe(2);
    const res = await saveTorrentClientSettings({ ...QBT, kind: 'rtorrent' }, {});
    expect(res).toEqual({ ok: false, reason: 'leftovers', count: 2 });
    expect((await torrentClientSetting.get()).kind).toBe('qbittorrent');
    expect(removeCalls).toEqual([]);
  });

  it.each([
    [true, true],
    [false, false],
    [undefined, false],
  ])('confirm clears leftovers (deleteOldData=%s) then switches', async (flag, expected) => {
    const l1 = await addDownload('l1', 'imported');
    const l2 = await addDownload('l2', 'imported');
    const res = await saveTorrentClientSettings(
      { ...QBT, kind: 'rtorrent' },
      { confirmClearOld: true, deleteOldData: flag },
    );
    expect(res).toEqual({ ok: true, cleared: 2, clearErrors: [] });
    expect(removeCalls).toEqual([
      { kind: 'qbittorrent', hash: 'l1', deleteFiles: expected },
      { kind: 'qbittorrent', hash: 'l2', deleteFiles: expected },
    ]);
    expect((await getDownload(l1))?.detachedAt).toBeInstanceOf(Date);
    expect((await getDownload(l2))?.detachedAt).toBeInstanceOf(Date);
    expect(await countLeftovers('qbittorrent')).toBe(0);
    expect((await torrentClientSetting.get()).kind).toBe('rtorrent');
  });

  it('reports a failing remove in clearErrors and still switches', async () => {
    const l1 = await addDownload('l1', 'imported');
    await addDownload('l2', 'imported');
    failingHashes.add('l1');
    const res = await saveTorrentClientSettings(
      { ...QBT, kind: 'rtorrent' },
      { confirmClearOld: true },
    );
    expect(res).toEqual({ ok: true, cleared: 2, clearErrors: ['l1: boom'] });
    expect(removeCalls.map((c) => c.hash)).toEqual(['l1', 'l2']);
    expect((await getDownload(l1))?.detachedAt).toBeInstanceOf(Date);
    expect((await torrentClientSetting.get()).kind).toBe('rtorrent');
  });

  it('removes only the leftovers the old client still holds, in one list call, and detaches all', async () => {
    const l1 = await addDownload('l1', 'imported');
    const l2 = await addDownload('l2', 'imported');
    const l3 = await addDownload('l3', 'imported');
    heldHashes = new Set(['l2']);
    expect(await countLeftovers('qbittorrent')).toBe(1);
    const refused = await saveTorrentClientSettings({ ...QBT, kind: 'rtorrent' }, {});
    expect(refused).toEqual({ ok: false, reason: 'leftovers', count: 1 });
    listCalls.length = 0;
    const res = await saveTorrentClientSettings(
      { ...QBT, kind: 'rtorrent' },
      { confirmClearOld: true },
    );
    expect(res).toEqual({ ok: true, cleared: 1, clearErrors: [] });
    expect(listCalls).toEqual([['l1', 'l2', 'l3']]);
    expect(removeCalls.map((c) => c.hash)).toEqual(['l2']);
    for (const id of [l1, l2, l3]) {
      expect((await getDownload(id))?.detachedAt).toBeInstanceOf(Date);
    }
    expect((await torrentClientSetting.get()).kind).toBe('rtorrent');
  });

  it('switches without confirm when the old client holds none of the leftovers, still detaching them', async () => {
    const l1 = await addDownload('l1', 'imported');
    heldHashes = new Set();
    expect(await countLeftovers('qbittorrent')).toBe(0);
    const res = await saveTorrentClientSettings({ ...QBT, kind: 'rtorrent' }, {});
    expect(res).toEqual({ ok: true, cleared: 0, clearErrors: [] });
    expect(removeCalls).toEqual([]);
    expect((await getDownload(l1))?.detachedAt).toBeInstanceOf(Date);
    expect((await torrentClientSetting.get()).kind).toBe('rtorrent');
  });

  it('unreachable old client: counts from the DB, and a confirmed switch records one error and detaches all without removes', async () => {
    const l1 = await addDownload('l1', 'imported');
    const l2 = await addDownload('l2', 'imported');
    listFails = true;
    expect(await countLeftovers('qbittorrent')).toBe(2);
    expect(await saveTorrentClientSettings({ ...QBT, kind: 'rtorrent' }, {})).toEqual({
      ok: false,
      reason: 'leftovers',
      count: 2,
    });
    const res = await saveTorrentClientSettings(
      { ...QBT, kind: 'rtorrent' },
      { confirmClearOld: true },
    );
    expect(res.ok).toBe(true);
    expect(res.ok && res.cleared).toBe(0);
    expect(res.ok && res.clearErrors).toHaveLength(1);
    expect(res.ok && res.clearErrors[0]).toContain('unreachable');
    expect(removeCalls).toEqual([]);
    expect((await getDownload(l1))?.detachedAt).toBeInstanceOf(Date);
    expect((await getDownload(l2))?.detachedAt).toBeInstanceOf(Date);
    expect((await torrentClientSetting.get()).kind).toBe('rtorrent');
  });

  it('switching from a set client to none is refused while it has an active download', async () => {
    await addDownload('a1', 'downloading');
    await addDownload('l1', 'imported');
    const res = await saveTorrentClientSettings({ ...QBT, kind: null }, { confirmClearOld: true });
    expect(res).toEqual({ ok: false, reason: 'active', count: 1 });
    expect((await torrentClientSetting.get()).kind).toBe('qbittorrent');
    expect(removeCalls).toEqual([]);
  });

  it('switches freely when no client was set', async () => {
    await torrentClientSetting.set({ ...QBT, kind: null });
    await addDownload('l1', 'imported');
    const res = await saveTorrentClientSettings({ ...QBT, kind: 'rtorrent' }, {});
    expect(res).toEqual({ ok: true, cleared: 0, clearErrors: [] });
    expect(removeCalls).toEqual([]);
    expect((await torrentClientSetting.get()).kind).toBe('rtorrent');
  });

  it('blank or masked passwords clear when that block endpoint changed', async () => {
    for (const q of [{ host: 'other' }, { port: 9999 }, { useHttps: true }]) {
      await torrentClientSetting.set(QBT);
      await saveTorrentClientSettings(
        { ...QBT, qbittorrent: { ...QBT.qbittorrent, ...q, password: '****' } },
        {},
      );
      expect((await torrentClientSetting.get()).qbittorrent.password).toBe('');
    }
    await torrentClientSetting.set(QBT);
    await saveTorrentClientSettings(
      { ...QBT, rtorrent: { ...QBT.rtorrent, url: 'http://rt2/RPC2', password: '' } },
      {},
    );
    const s = await torrentClientSetting.get();
    expect(s.rtorrent.password).toBe('');
    expect(s.qbittorrent.password).toBe('qsecret');
  });

  it("'****' and blank passwords keep the stored secrets", async () => {
    await saveTorrentClientSettings(
      {
        ...QBT,
        qbittorrent: { ...QBT.qbittorrent, password: '****' },
        rtorrent: { ...QBT.rtorrent, password: '' },
      },
      {},
    );
    let s = await torrentClientSetting.get();
    expect(s.qbittorrent.password).toBe('qsecret');
    expect(s.rtorrent.password).toBe('rsecret');

    await saveTorrentClientSettings(
      {
        ...QBT,
        qbittorrent: { ...QBT.qbittorrent, password: '' },
        rtorrent: { ...QBT.rtorrent, password: 'newr' },
      },
      {},
    );
    s = await torrentClientSetting.get();
    expect(s.qbittorrent.password).toBe('qsecret');
    expect(s.rtorrent.password).toBe('newr');
  });
});
