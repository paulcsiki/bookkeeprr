/**
 * MP7-1: a kept push opt-in is used again only for the same account on the
 * same server; anyone else drops it.
 */
import AsyncStorage from '@react-native-async-storage/async-storage';
import { checkPushOwner } from '@/push/pushOwner';
import { pushSettings } from '@/lib/pushSettings';
import type { Credentials } from '@/auth/token-store';
import { __deletedTokenCount, __resetFirebaseMessaging } from '../../mocks/firebase-messaging';

const creds = (over: Partial<Credentials> = {}): Credentials => ({
  serverUrl: 'https://srv',
  token: 't',
  refreshToken: 'r',
  expiresAt: '2999-01-01T00:00:00Z',
  certFingerprint: null,
  installId: 'i2',
  userId: 1,
  ...over,
});
const owned = (owner: Record<string, unknown>) =>
  AsyncStorage.setItem(
    'push-settings/v1',
    JSON.stringify({ userOptedIn: true, registeredToken: 'fcm-1', owner }),
  );
const tick = () => new Promise((r) => setTimeout(r, 0));

beforeEach(async () => {
  __resetFirebaseMessaging();
  await AsyncStorage.clear();
});

it('not opted in: none', async () => {
  expect(await checkPushOwner(creds())).toBe('none');
});

it('the same sign-in: ok', async () => {
  await owned({ serverUrl: 'https://srv', userId: 1, installId: 'i2' });
  expect(await checkPushOwner(creds())).toBe('ok');
});

it('the same account signing in again on the same server: ok, now owned by the new sign-in', async () => {
  await owned({ serverUrl: 'https://srv', userId: 1, installId: 'i1' });
  expect(await checkPushOwner(creds())).toBe('ok');
  expect((await pushSettings.get()).owner).toEqual({
    serverUrl: 'https://srv',
    userId: 1,
    installId: 'i2',
  });
});

it('a new sign-in whose account is not known yet waits', async () => {
  await owned({ serverUrl: 'https://srv', userId: 1, installId: 'i1' });
  const noUser = creds();
  delete noUser.userId;
  expect(await checkPushOwner(noUser)).toBe('wait');
  expect((await pushSettings.get()).userOptedIn).toBe(true);
});

it.each([
  ['another account', creds({ userId: 2 })],
  ['another server', creds({ serverUrl: 'https://other' })],
])('%s drops the opt-in and the FCM token', async (_n, c) => {
  await owned({ serverUrl: 'https://srv', userId: 1, installId: 'i1' });
  expect(await checkPushOwner(c)).toBe('other');
  await tick();
  expect((await pushSettings.get()).userOptedIn).toBe(false);
  expect(__deletedTokenCount()).toBe(1);
});

it('an opt-in from before owners were stored belongs to the signed-in session', async () => {
  await pushSettings.setEnabled(true, 'fcm-1');
  expect(await checkPushOwner(creds())).toBe('ok');
  expect((await pushSettings.get()).owner?.userId).toBe(1);
});

it('N8-1: the same account at another address of the same server keeps its pushes', async () => {
  await owned({
    serverUrl: 'http://10.0.0.5',
    serverId: 'c'.repeat(32),
    userId: 1,
    installId: 'i1',
  });
  expect(
    await checkPushOwner(
      creds({ serverUrl: 'https://books.example.com', serverId: 'c'.repeat(32) }),
    ),
  ).toBe('ok');
});

it('R9-4: an owner saved without the server id gets it once this sign-in knows it', async () => {
  await owned({ serverUrl: 'http://10.0.0.5', userId: 1, installId: 'i2' });
  expect(
    await checkPushOwner(creds({ serverUrl: 'http://10.0.0.5', serverId: 'c'.repeat(32) })),
  ).toBe('ok');
  expect((await pushSettings.get()).owner?.serverId).toBe('c'.repeat(32));
  // So the same account at another address keeps its pushes.
  expect(
    await checkPushOwner(
      creds({ serverUrl: 'https://books.example.com', serverId: 'c'.repeat(32), installId: 'i3' }),
    ),
  ).toBe('ok');
});

it('R11-1: filling in the owner keeps when the token was registered; a new sign-in clears it', async () => {
  await pushSettings.setEnabled(
    true,
    'fcm-1',
    { serverUrl: 'https://srv', userId: null, installId: 'i2' },
    1234,
  );
  await checkPushOwner(creds({ installId: 'i2' }));
  expect((await pushSettings.get()).registeredAt).toBe(1234);
  await checkPushOwner(creds({ installId: 'i9' })); // signed in again, same account
  expect((await pushSettings.get()).registeredAt).toBeUndefined();
});
