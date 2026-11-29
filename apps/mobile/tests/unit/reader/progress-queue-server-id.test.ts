/** N8-1: queued reading progress follows the server, not the address it was reached by. */
import AsyncStorage from '@react-native-async-storage/async-storage';
import {
  clearQueue,
  enqueueProgress,
  loadQueue,
  stampServerId,
} from '@/features/reader/lib/offline-queue';

const body = {
  position: 0.5,
  locator: { page: 1 },
  seriesId: 1,
  volumeId: 1,
  libraryFileId: 1,
  contentType: 'manga' as const,
};

beforeEach(() => AsyncStorage.clear());

it("an explicit sign-out at another address of the same server clears that account's writes", async () => {
  await enqueueProgress({
    serverUrl: 'http://10.0.0.5',
    serverId: 'f'.repeat(32),
    userId: 1,
    readableKey: 'page:file:1',
    body,
    at: Date.now(),
  });
  await enqueueProgress({
    serverUrl: 'http://10.0.0.5',
    serverId: 'f'.repeat(32),
    userId: 2,
    readableKey: 'page:file:2',
    body,
    at: Date.now(),
  });
  await clearQueue({ serverUrl: 'https://books.example.com', serverId: 'f'.repeat(32), userId: 1 });
  expect((await loadQueue()).map((e) => e.userId)).toEqual([2]);
});

it('R9-4: writes queued before the id was known are stamped with it', async () => {
  await enqueueProgress({
    serverUrl: 'http://10.0.0.5',
    userId: 1,
    readableKey: 'page:file:1',
    body,
    at: Date.now(),
  });
  await enqueueProgress({
    serverUrl: 'https://other',
    userId: 1,
    readableKey: 'page:file:2',
    body,
    at: Date.now(),
  });
  await stampServerId('http://10.0.0.5/', 'f'.repeat(32));
  const q = await loadQueue();
  expect(q.find((e) => e.readableKey === 'page:file:1')?.serverId).toBe('f'.repeat(32));
  expect(q.find((e) => e.readableKey === 'page:file:2')?.serverId).toBeUndefined();
});
