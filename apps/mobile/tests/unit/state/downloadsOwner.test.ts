/**
 * MP7-5: offline downloads, their index and progress belong to one account on
 * one server. Another account never sees or opens them, ids can't collide
 * across servers, a sign-out keeps them for the same account, and downloads
 * from before accounts were tracked move to the account signed in at upgrade.
 */
import AsyncStorage from '@react-native-async-storage/async-storage';
import ReactNativeBlobUtil from 'react-native-blob-util';
import {
  DOWNLOADS_MIGRATED_KEY,
  DOWNLOADS_STORAGE_KEY,
  downloadReadable,
  downloadsStorageKey,
  otherAccountsDownloads,
  removeOtherAccountsDownloads,
  setDownloadsOwner,
  shouldAutoResume,
  currentAccountDownloads,
  currentAccountDownloadsBytes,
  removeAccountDownloads,
  useReaderDownloads,
} from '@/state/readerDownloadsStore';
import { __resetDownloadsOwner, ownerSlug } from '@/state/downloadsOwner';
import { localReadableDir } from '@/features/reader/lib/offline-download';
import {
  __getMoved,
  __resetBlobUtil,
  __setDirContents,
  __setExists,
  __setFileSize,
} from '../../mocks/blob-util';

const A = { serverUrl: 'https://srv', userId: 1 };
const B = { serverUrl: 'https://srv', userId: 2 };
const OTHER_SERVER = { serverUrl: 'https://other', userId: 1 };
const done = (path: string) => ({
  state: 'done' as const,
  pct: 100,
  bytes: 10,
  localPath: path,
  localPaths: [path],
  title: 'Vol. 1',
});

/** Put a finished copy of `page:file:5` on disk for `slug` (reconcile keeps it). */
async function onDisk(slug: string) {
  __setDirContents(`/mock/Documents/reader/${slug}`, ['page_file_5']);
  await ReactNativeBlobUtil.fs.writeFile(
    `/mock/Documents/reader/${slug}/page_file_5/offline.json`,
    JSON.stringify({ type: 'comics', localPaths: [`reader/${slug}/page_file_5/p0`] }),
    'utf8',
  );
}

beforeEach(async () => {
  __resetBlobUtil();
  __resetDownloadsOwner();
  await AsyncStorage.clear();
  useReaderDownloads.setState({ downloads: {} });
});

it('slugs differ per account and per server, and stay stable', () => {
  expect(ownerSlug(A)).toMatch(/^@[0-9a-f]{8}$/);
  expect(ownerSlug(A)).toBe(ownerSlug({ serverUrl: 'https://SRV/', userId: 1 }));
  expect(new Set([ownerSlug(A), ownerSlug(B), ownerSlug(OTHER_SERVER)]).size).toBe(3);
});

it("each account sees only its own index; a sign-out keeps it for that account's return", async () => {
  await AsyncStorage.setItem(DOWNLOADS_MIGRATED_KEY, 'x');
  await onDisk(ownerSlug(A));
  await AsyncStorage.setItem(
    downloadsStorageKey(ownerSlug(A))!,
    JSON.stringify({ 'page:file:5': done(`reader/${ownerSlug(A)}/page_file_5/p0`) }),
  );
  await setDownloadsOwner(A);
  expect(Object.keys(useReaderDownloads.getState().downloads)).toEqual(['page:file:5']);
  expect(localReadableDir('page:file:5')).toBe(
    `/mock/Documents/reader/${ownerSlug(A)}/page_file_5`,
  );

  await setDownloadsOwner(null); // signed out
  expect(useReaderDownloads.getState().downloads).toEqual({});
  await setDownloadsOwner(B);
  expect(useReaderDownloads.getState().downloads).toEqual({});
  // Same id on another server is another folder: no collision.
  await setDownloadsOwner(OTHER_SERVER);
  expect(localReadableDir('page:file:5')).toBe(
    `/mock/Documents/reader/${ownerSlug(OTHER_SERVER)}/page_file_5`,
  );

  await setDownloadsOwner(A);
  expect(Object.keys(useReaderDownloads.getState().downloads)).toEqual(['page:file:5']);
});

it('no download starts without a known account', async () => {
  await setDownloadsOwner(null);
  await expect(
    downloadReadable('page:file:5', { serverUrl: 'https://srv', token: 't' }),
  ).resolves.toEqual({ ok: false, reason: 'not-signed-in' });
  expect(useReaderDownloads.getState().downloads).toEqual({});
});

it('downloads from before accounts were tracked move to the account signed in at upgrade', async () => {
  __setDirContents('/mock/Documents/reader', ['page_file_5', '_runtime']);
  await ReactNativeBlobUtil.fs.writeFile(
    `/mock/Documents/reader/${ownerSlug(A)}/page_file_5/offline.json`,
    JSON.stringify({
      type: 'comics',
      localPaths: ['reader/page_file_5/p0'],
      coverPath: 'reader/page_file_5/cover.img',
    }),
    'utf8',
  );
  __setDirContents(`/mock/Documents/reader/${ownerSlug(A)}`, ['page_file_5']);
  await AsyncStorage.setItem(
    DOWNLOADS_STORAGE_KEY,
    JSON.stringify({ 'page:file:5': done('reader/page_file_5/p0') }),
  );
  await setDownloadsOwner(A);
  const slug = ownerSlug(A);
  expect(__getMoved()).toEqual([
    ['/mock/Documents/reader/page_file_5', `/mock/Documents/reader/${slug}/page_file_5`],
  ]);
  expect(useReaderDownloads.getState().downloads['page:file:5']?.localPaths).toEqual([
    `reader/${slug}/page_file_5/p0`,
  ]);
  const sidecar = JSON.parse(
    (await ReactNativeBlobUtil.fs.readFile(
      `/mock/Documents/reader/${slug}/page_file_5/offline.json`,
      'utf8',
    )) as string,
  );
  expect(sidecar.localPaths).toEqual([`reader/${slug}/page_file_5/p0`]);
  expect(sidecar.coverPath).toBe(`reader/${slug}/page_file_5/cover.img`);
  expect(await AsyncStorage.getItem(DOWNLOADS_STORAGE_KEY)).toBeNull();
  // Once only: the next account gets nothing of it.
  await setDownloadsOwner(B);
  expect(useReaderDownloads.getState().downloads).toEqual({});
});

it("shows and removes other accounts' downloads", async () => {
  await AsyncStorage.setItem(DOWNLOADS_MIGRATED_KEY, 'x');
  const a = ownerSlug(A);
  const b = ownerSlug(B);
  __setDirContents('/mock/Documents/reader', [a, b, '_runtime']);
  __setDirContents(`/mock/Documents/reader/${a}`, ['page_file_5']);
  await ReactNativeBlobUtil.fs.writeFile(
    `/mock/Documents/reader/${a}/page_file_5/offline.json`,
    JSON.stringify({ type: 'pdf', localPaths: [`reader/${a}/page_file_5/doc.pdf`] }),
    'utf8',
  );
  __setDirContents(`/mock/Documents/reader/${a}/page_file_5`, ['doc.pdf']);
  __setFileSize(`/mock/Documents/reader/${a}/page_file_5/doc.pdf`, 5_000_000);
  await AsyncStorage.setItem(downloadsStorageKey(a)!, '{}');
  await setDownloadsOwner(B);
  expect(await otherAccountsDownloads()).toEqual({ bytes: 5_000_000, slugs: [a] });
  await removeOtherAccountsDownloads();
  expect(ReactNativeBlobUtil.fs.unlink).toHaveBeenCalledWith(`/mock/Documents/reader/${a}`);
  expect(await AsyncStorage.getItem(downloadsStorageKey(a)!)).toBeNull();
});

// ---- Round 8 ------------------------------------------------------------------

it('N8-1: with a server id every address of the server shares one slug', () => {
  const lan = { serverUrl: 'http://10.0.0.5:8787', userId: 1, serverId: 'a'.repeat(32) };
  const https = { serverUrl: 'https://books.example.com', userId: 1, serverId: 'a'.repeat(32) };
  expect(ownerSlug(lan)).toBe(ownerSlug(https));
  expect(ownerSlug(lan)).not.toBe(ownerSlug({ ...lan, userId: 2 }));
  expect(ownerSlug(lan)).not.toBe(ownerSlug({ serverUrl: lan.serverUrl, userId: 1 }));
});

it("N8-1: once the server's id is known, this address's URL-keyed downloads move to it", async () => {
  await AsyncStorage.setItem(DOWNLOADS_MIGRATED_KEY, 'x');
  const old = ownerSlug(A);
  const withId = { ...A, serverId: 'b'.repeat(32) };
  const slug = ownerSlug(withId);
  __setDirContents('/mock/Documents/reader', [old]);
  __setDirContents(`/mock/Documents/reader/${old}`, ['page_file_5']);
  await ReactNativeBlobUtil.fs.writeFile(
    `/mock/Documents/reader/${slug}/page_file_5/offline.json`,
    JSON.stringify({ type: 'comics', localPaths: [`reader/${old}/page_file_5/p0`] }),
    'utf8',
  );
  __setDirContents(`/mock/Documents/reader/${slug}`, ['page_file_5']);
  await AsyncStorage.setItem(
    downloadsStorageKey(old)!,
    JSON.stringify({ 'page:file:5': done(`reader/${old}/page_file_5/p0`) }),
  );
  await setDownloadsOwner(withId);
  expect(__getMoved()).toContainEqual([
    `/mock/Documents/reader/${old}/page_file_5`,
    `/mock/Documents/reader/${slug}/page_file_5`,
  ]);
  expect(useReaderDownloads.getState().downloads['page:file:5']?.localPaths).toEqual([
    `reader/${slug}/page_file_5/p0`,
  ]);
  expect(await AsyncStorage.getItem(downloadsStorageKey(old)!)).toBeNull();
  // Its owner file is written, so another address can adopt it later.
  const owner = JSON.parse(
    (await ReactNativeBlobUtil.fs.readFile(
      `/mock/Documents/reader/${slug}/owner.json`,
      'utf8',
    )) as string,
  );
  expect(owner).toEqual({ serverId: 'b'.repeat(32), serverUrl: 'https://srv', userId: 1 });
});

it('N8-5: the other-accounts row counts every file (unfinished too) and stray folders; Remove reports a failure', async () => {
  await AsyncStorage.setItem(DOWNLOADS_MIGRATED_KEY, 'x');
  const a = ownerSlug(A);
  await setDownloadsOwner(B);
  __setDirContents('/mock/Documents/reader', [a, ownerSlug(B), 'stray_page_file_9', '_runtime']);
  __setDirContents(`/mock/Documents/reader/${a}`, ['page_file_5']);
  __setDirContents(`/mock/Documents/reader/${a}/page_file_5`, ['p0.part']);
  __setFileSize(`/mock/Documents/reader/${a}/page_file_5/p0.part`, 700);
  __setFileSize('/mock/Documents/reader/stray_page_file_9', 300);
  expect(await otherAccountsDownloads()).toEqual({
    bytes: 1000,
    slugs: [a, 'stray_page_file_9'],
  });
  (ReactNativeBlobUtil.fs.unlink as jest.Mock).mockRejectedValueOnce(new Error('busy'));
  await expect(removeOtherAccountsDownloads()).rejects.toThrow(/could not be removed/);
});

// ---- Round 9 ------------------------------------------------------------------

const ID = 'b'.repeat(32);
const withId = { ...A, serverId: ID };
const base = '/mock/Documents/reader';
async function folder(name: string, children: string[], owner?: Record<string, unknown>) {
  __setDirContents(`${base}/${name}`, owner ? [...children, 'owner.json'] : children);
  for (const c of children)
    await ReactNativeBlobUtil.fs.writeFile(
      `${base}/${name}/${c}/offline.json`,
      '{"type":"comics","localPaths":[]}',
      'utf8',
    );
  if (owner)
    await ReactNativeBlobUtil.fs.writeFile(
      `${base}/${name}/owner.json`,
      JSON.stringify(owner),
      'utf8',
    );
}

describe('R9-1: which folders are adopted', () => {
  beforeEach(() => AsyncStorage.setItem(DOWNLOADS_MIGRATED_KEY, 'x'));

  it.each([
    [
      'the same server id and account',
      { serverId: ID, serverUrl: 'https://other', userId: 1 },
      true,
    ],
    [
      'the same server id, another account',
      { serverId: ID, serverUrl: 'https://srv', userId: 2 },
      false,
    ],
    ['another server id', { serverId: 'c'.repeat(32), serverUrl: 'https://srv', userId: 1 }, false],
    ['no id, this URL and account', { serverUrl: 'https://srv', userId: 1 }, true],
    ['no id, another URL', { serverUrl: 'https://elsewhere', userId: 1 }, false],
  ])('an owner file naming %s', async (_n, owner, adopted) => {
    __setDirContents(base, ['@f0f0f0f0']);
    await folder('@f0f0f0f0', ['page_file_7'], owner);
    await setDownloadsOwner(withId);
    const moved = __getMoved().some(([from]) => from.startsWith(`${base}/@f0f0f0f0/`));
    expect(moved).toBe(adopted);
  });

  it("a folder without an owner file: only this address's URL folder of this account", async () => {
    __setDirContents(base, [ownerSlug(A), ownerSlug(B)]);
    await folder(ownerSlug(A), ['page_file_1']);
    await folder(ownerSlug(B), ['page_file_2']);
    await setDownloadsOwner(withId);
    const froms = __getMoved().map(([from]) => from);
    expect(froms).toEqual([`${base}/${ownerSlug(A)}/page_file_1`]);
  });
});

describe('R9-3: moving keeps what could not move', () => {
  beforeEach(async () => {
    await AsyncStorage.setItem(DOWNLOADS_MIGRATED_KEY, 'x');
    (ReactNativeBlobUtil.fs.unlink as jest.Mock).mockClear();
  });
  const old = ownerSlug(A);
  const slug = ownerSlug(withId);

  it('the same title in both: the finished copy wins, else the bigger; nothing is kept forever', async () => {
    __setDirContents(base, [old]);
    __setDirContents(`${base}/${old}`, ['page_file_1', 'page_file_2', 'page_file_3']);
    // 1: finished in the source, partial in the target: the source replaces it.
    await ReactNativeBlobUtil.fs.writeFile(`${base}/${old}/page_file_1/offline.json`, '{}', 'utf8');
    __setExists(`${base}/${slug}/page_file_1`, true);
    // 2: partial in both, the target bigger (or equal): the target stays (R10-5).
    __setExists(`${base}/${old}/page_file_2`, true);
    __setExists(`${base}/${slug}/page_file_2`, true);
    // 3: partial in both, the source bigger: the source replaces it.
    __setExists(`${base}/${old}/page_file_3`, true);
    __setExists(`${base}/${slug}/page_file_3`, true);
    __setDirContents(`${base}/${old}/page_file_3`, ['p0']);
    __setFileSize(`${base}/${old}/page_file_3/p0`, 500);
    await setDownloadsOwner(withId);
    expect(__getMoved()).toEqual([
      [`${base}/${old}/page_file_1`, `${base}/${slug}/page_file_1`],
      [`${base}/${old}/page_file_3`, `${base}/${slug}/page_file_3`],
    ]);
    const unlinked = (ReactNativeBlobUtil.fs.unlink as jest.Mock).mock.calls.map((c) => c[0]);
    expect(unlinked).toEqual(
      expect.arrayContaining([
        `${base}/${slug}/page_file_1`,
        `${base}/${old}/page_file_2`,
        `${base}/${slug}/page_file_3`,
        `${base}/${old}`,
      ]),
    );
    expect(unlinked).not.toContain(`${base}/${slug}/page_file_2`);
  });

  it('a kill after the target copy was deleted: the rerun moves the source', async () => {
    __setDirContents(base, [old]);
    await folder(old, ['page_file_1']); // the partial target is already gone
    await setDownloadsOwner(withId);
    expect(__getMoved()).toEqual([[`${base}/${old}/page_file_1`, `${base}/${slug}/page_file_1`]]);
    expect(ReactNativeBlobUtil.fs.unlink).toHaveBeenCalledWith(`${base}/${old}`);
  });

  it('the sidecar points at the new place before the move, and is put back when the move fails', async () => {
    __setDirContents(base, [old]);
    __setDirContents(`${base}/${old}`, ['page_file_1']);
    const side = `${base}/${old}/page_file_1/offline.json`;
    const original = JSON.stringify({ localPaths: [`reader/${old}/page_file_1/p0`] });
    await ReactNativeBlobUtil.fs.writeFile(side, original, 'utf8');
    const seen: string[] = [];
    (ReactNativeBlobUtil.fs.mv as jest.Mock).mockImplementationOnce(async () => {
      seen.push((await ReactNativeBlobUtil.fs.readFile(side, 'utf8')) as string);
      throw new Error('I/O error');
    });
    await setDownloadsOwner(withId);
    // A kill at the mv would have left a sidecar already pointing at the target.
    expect(JSON.parse(seen[0]!).localPaths).toEqual([`reader/${slug}/page_file_1/p0`]);
    expect(await ReactNativeBlobUtil.fs.readFile(side, 'utf8')).toBe(original);
  });

  it('a sidecar that cannot be rewritten keeps the title in the source', async () => {
    __setDirContents(base, [old]);
    await folder(old, ['page_file_1']);
    (ReactNativeBlobUtil.fs.writeFile as jest.Mock).mockImplementationOnce(async () => {
      throw new Error('disk full');
    });
    await setDownloadsOwner(withId);
    expect(__getMoved()).toEqual([]);
    expect(ReactNativeBlobUtil.fs.unlink).not.toHaveBeenCalledWith(`${base}/${old}`);
  });

  it('a child that fails to move stays; the next run finishes and removes the source', async () => {
    __setDirContents(base, [old]);
    await folder(old, ['page_file_1', 'page_file_2']);
    await AsyncStorage.setItem(
      downloadsStorageKey(old)!,
      JSON.stringify({
        'page:file:1': done(`reader/${old}/page_file_1/p0`),
        'page:file:2': done(`reader/${old}/page_file_2/p0`),
      }),
    );
    (ReactNativeBlobUtil.fs.mv as jest.Mock).mockImplementationOnce(async () => {
      throw new Error('I/O error');
    });
    await setDownloadsOwner(withId);
    expect(ReactNativeBlobUtil.fs.unlink).not.toHaveBeenCalledWith(`${base}/${old}`);
    expect(
      Object.keys(JSON.parse((await AsyncStorage.getItem(downloadsStorageKey(old)!))!)),
    ).toEqual(['page:file:1']);
    // Next launch: the leftover moves and the source goes.
    __setDirContents(`${base}/${old}`, ['page_file_1']);
    await setDownloadsOwner(null);
    await setDownloadsOwner(withId);
    expect(ReactNativeBlobUtil.fs.unlink).toHaveBeenCalledWith(`${base}/${old}`);
    expect(await AsyncStorage.getItem(downloadsStorageKey(old)!)).toBeNull();
  });
});

it('R9-2: nothing counts as "other accounts" while the account is not known', async () => {
  __setDirContents(base, [ownerSlug(A), ownerSlug(B)]);
  await setDownloadsOwner(null);
  expect(await otherAccountsDownloads()).toEqual({ bytes: 0, slugs: [] });
});

it("R9-6: the account's own downloads can be sized and removed", async () => {
  await AsyncStorage.setItem(DOWNLOADS_MIGRATED_KEY, 'x');
  await setDownloadsOwner(A);
  const slug = ownerSlug(A);
  __setDirContents(`${base}/${slug}`, ['page_file_1', 'owner.json']);
  __setDirContents(`${base}/${slug}/page_file_1`, ['p0']);
  __setFileSize(`${base}/${slug}/page_file_1/p0`, 2048);
  __setFileSize(`${base}/${slug}/owner.json`, 70);
  expect(await currentAccountDownloadsBytes()).toBe(2048);
  const target = await currentAccountDownloads();
  await removeAccountDownloads(target!);
  expect(ReactNativeBlobUtil.fs.unlink).toHaveBeenCalledWith(`${base}/${slug}`);
  expect(useReaderDownloads.getState().downloads).toEqual({});
});

// ---- Round 10 -----------------------------------------------------------------

describe('round 10', () => {
  beforeEach(async () => {
    await AsyncStorage.setItem(DOWNLOADS_MIGRATED_KEY, 'x');
    (ReactNativeBlobUtil.fs.unlink as jest.Mock).mockClear();
  });

  it('R10-3: a folder holding only its owner file is empty: no size, no row', async () => {
    await setDownloadsOwner(A);
    __setDirContents(base, [ownerSlug(A), ownerSlug(B)]);
    __setDirContents(`${base}/${ownerSlug(A)}`, ['owner.json']);
    __setDirContents(`${base}/${ownerSlug(B)}`, ['owner.json']);
    __setFileSize(`${base}/${ownerSlug(A)}/owner.json`, 70);
    __setFileSize(`${base}/${ownerSlug(B)}/owner.json`, 70);
    expect((await otherAccountsDownloads()).bytes).toBe(0);
    expect(await currentAccountDownloadsBytes()).toBe(0);
  });

  it("R10-5: this account's leftover folder is not another account's", async () => {
    await setDownloadsOwner(withId);
    __setDirContents(base, [ownerSlug(withId), '@f0f0f0f0', ownerSlug(B)]);
    await folder('@f0f0f0f0', ['page_file_7'], {
      serverId: ID,
      serverUrl: 'https://srv',
      userId: 1,
    });
    __setDirContents(`${base}/${ownerSlug(B)}`, ['page_file_8']);
    expect((await otherAccountsDownloads()).slugs).toEqual([ownerSlug(B)]);
  });

  it("R10-4: removal takes the account's other folders, and a failure keeps that index and rejects", async () => {
    await setDownloadsOwner(withId);
    const slug = ownerSlug(withId);
    __setDirContents(base, [slug, '@f0f0f0f0', ownerSlug(B)]);
    await folder('@f0f0f0f0', ['page_file_7'], { serverId: ID, serverUrl: 'https://x', userId: 1 });
    await AsyncStorage.setItem(downloadsStorageKey(slug)!, JSON.stringify({ k: 1 }));
    const target = await currentAccountDownloads();
    // Signed out meanwhile (a 401 elsewhere): the captured target still works.
    await setDownloadsOwner(null);
    (ReactNativeBlobUtil.fs.unlink as jest.Mock).mockImplementationOnce(async () => {
      throw new Error('busy');
    });
    await expect(removeAccountDownloads(target!)).rejects.toThrow('1 folder(s)');
    const unlinked = (ReactNativeBlobUtil.fs.unlink as jest.Mock).mock.calls.map((c) => c[0]);
    expect(unlinked).toEqual([`${base}/${slug}`, `${base}/@f0f0f0f0`]);
    expect(await AsyncStorage.getItem(downloadsStorageKey(slug)!)).not.toBeNull();
  });
});

it('the server id learned mid-session keeps an in-flight entry resumable under the new key', async () => {
  await AsyncStorage.setItem(DOWNLOADS_MIGRATED_KEY, 'x');
  await setDownloadsOwner(A);
  useReaderDownloads.getState().enqueue('page:file:9', { title: 'Nine' });
  useReaderDownloads.getState().setProgress('page:file:9', 40, 400);
  __setDirContents(base, [ownerSlug(A)]);
  await setDownloadsOwner(withId);
  const e = useReaderDownloads.getState().downloads['page:file:9'];
  expect(e).toMatchObject({ state: 'downloading', title: 'Nine' });
  expect(shouldAutoResume(e!)).toBe(true);
});

const tick = () => new Promise((r) => setTimeout(r, 0));

it('R11-3: a failed delete of the shown folder keeps its index, shown and stored', async () => {
  await AsyncStorage.setItem(DOWNLOADS_MIGRATED_KEY, 'x');
  await setDownloadsOwner(A);
  const slug = ownerSlug(A);
  useReaderDownloads.getState().enqueue('page:file:3', { title: 'Three' });
  await tick();
  const stored = await AsyncStorage.getItem(downloadsStorageKey(slug)!);
  expect(stored).toContain('page:file:3');
  __setDirContents(base, [slug]);
  (ReactNativeBlobUtil.fs.unlink as jest.Mock).mockImplementationOnce(async () => {
    throw new Error('busy');
  });
  const target = await currentAccountDownloads();
  await expect(removeAccountDownloads(target!)).rejects.toThrow();
  await tick();
  expect(useReaderDownloads.getState().downloads['page:file:3']).toBeDefined();
  expect(await AsyncStorage.getItem(downloadsStorageKey(slug)!)).toContain('page:file:3');
});
