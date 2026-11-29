import { act } from '@testing-library/react-native';
import {
  skippedPagesCopy,
  downloadFailCopy,
  OFFLINE_FAIL_COALESCE_MS,
  offlineFailSub,
  settleDownloads,
} from '@/features/downloads/offlineSupport';
import { useToasts } from '@/state/toastStore';
import type { DownloadActionResult } from '@/state/readerDownloadsStore';

const OUTDATED: DownloadActionResult = { ok: false, reason: 'epub-server-outdated' };
const errToasts = () => useToasts.getState().toasts.filter((t) => t.tone === 'err');

beforeEach(() => {
  useToasts.setState({ toasts: [] });
  jest.useFakeTimers();
});
afterEach(() => jest.useRealTimers());

async function settle() {
  await act(async () => {
    await Promise.resolve();
    await Promise.resolve();
    jest.advanceTimersByTime(OFFLINE_FAIL_COALESCE_MS);
  });
}

it('reports failures as they arrive, not after the other downloads finish (ML2-3)', async () => {
  const neverEnding = new Promise<DownloadActionResult>(() => {});
  void settleDownloads([Promise.resolve(OUTDATED), Promise.resolve(OUTDATED), neverEnding], {
    one: 'volume',
    many: 'volumes',
  });
  await settle();
  expect(errToasts()).toHaveLength(1);
  expect(errToasts()[0]!.message).toBe("Couldn't save 2 volumes offline");
  expect(errToasts()[0]!.sub).toMatch(/Update the server/);
  expect(errToasts()[0]!.sub).toMatch(/rest/i);
});

it('a single failure says why', async () => {
  void settleDownloads([Promise.resolve({ ok: false, reason: 'unsafe-epub' })]);
  await settle();
  expect(errToasts().map((t) => [t.message, t.sub])).toEqual([
    ["Couldn't save this book offline", 'The book has an unsafe file layout.'],
  ]);
});

it('has a reason sentence for each reportable reason, none for transient ones', () => {
  for (const r of [
    'epub-server-outdated',
    'epub-file-missing',
    'unsafe-epub',
    'size-mismatch',
    'insufficient-storage',
    'forbidden',
  ]) {
    expect(offlineFailSub(r)).toBeTruthy();
  }
  expect(offlineFailSub('download-failed')).toBeNull();
  expect(offlineFailSub('in-flight')).toBeNull();
});

it('no failure: no toast', async () => {
  await act(async () => {
    await settleDownloads([Promise.resolve({ ok: true } as DownloadActionResult)]);
    jest.advanceTimersByTime(OFFLINE_FAIL_COALESCE_MS);
  });
  expect(errToasts()).toHaveLength(0);
});

it('names the failure for a stopped download row, and nothing for a user pause', () => {
  expect(downloadFailCopy('size-mismatch')).toBe(
    "Couldn't save this book offline: The download was damaged. Try again.",
  );
  expect(downloadFailCopy('download-failed')).toMatch(/^Couldn't save this book offline: /);
  expect(downloadFailCopy(undefined)).toBeNull();
  expect(downloadFailCopy('wifi-required')).toBeNull();
});

it('a book saved with pages left to the server says so', async () => {
  void settleDownloads([Promise.resolve({ ok: true, skipped: 2 } as DownloadActionResult)]);
  await settle();
  const t = useToasts.getState().toasts.at(-1);
  expect(t?.message).toBe('Saved for offline reading');
  expect(t?.sub).toBe(skippedPagesCopy(2));
  expect(skippedPagesCopy(1)).toMatch(/^1 page couldn't/);
});

it('an expired sign-in says to sign in again', () => {
  expect(downloadFailCopy('unauthorized')).toBe(
    "Couldn't save this book offline: Sign in again to save this book.",
  );
});
