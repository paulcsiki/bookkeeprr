/**
 * MA5-1: a sign-in or sign-out removes the account's data kept on the device
 * (reading history snapshots, recent searches, Discover filter, notification
 * history, dismissed banner) and keeps per-device settings.
 */
import AsyncStorage from '@react-native-async-storage/async-storage';
import { QueryClient } from '@tanstack/react-query';
import { resetSessionState } from '@/state/sessionReset';
import { clearUserLocalData } from '@/state/userLocalData';
import { useRecentSearches, RECENT_SEARCHES_KEY } from '@/state/recentSearchesStore';
import { useDiscoverFilter, DISCOVER_FILTER_KEY } from '@/features/discover/filterStore';
import { profileSnapshotKey } from '@/api/hooks/useUserProfile';
import { NOTIFICATION_HISTORY_KEY } from '@/push/notificationHistory';
import { FAIL_BANNER_DISMISS_KEY } from '@/features/activity/useBannerDismissal';
import { PUSH_SETTINGS_KEY } from '@/lib/pushSettings';
import TrackPlayer from 'react-native-track-player';
import { setNowPlaying, useNowPlaying } from '@/state/nowPlayingStore';
import {
  __deletedTokenCount,
  __holdDeleteToken,
  __resetFirebaseMessaging,
} from '../../mocks/firebase-messaging';

const PER_DEVICE: Record<string, string> = {
  'reader/offline-settings/v1': '{"wifiOnly":true}',
  'onboarding/recent-servers/v2': '["https://srv"]',
  'device-id/v1': 'dev-1',
  'tablet-nav/v1': 'expanded',
  'update-row/dismissed/v1': '1.2.0',
};

async function seed() {
  await AsyncStorage.clear();
  await AsyncStorage.setMany({
    [profileSnapshotKey('https://srv', 1)]: '{"at":1,"data":{"stats":{}}}',
    [profileSnapshotKey('https://other', 9)]: '{"at":1,"data":{}}',
    [RECENT_SEARCHES_KEY]: '["berserk"]',
    [DISCOVER_FILTER_KEY]: '{"providers":{"manga":"suwayomi"}}',
    [NOTIFICATION_HISTORY_KEY]: '[{"title":"Grabbed"}]',
    [FAIL_BANNER_DISMISS_KEY]: '3',
    [PUSH_SETTINGS_KEY]: '{"userOptedIn":true,"registeredToken":"fcm-1"}',
    ...PER_DEVICE,
  });
  useRecentSearches.setState({ terms: ['berserk'], hydrated: true });
  useDiscoverFilter.setState({
    providers: { manga: 'suwayomi' },
    suwayomiSources: { manga: 's1' },
  });
}

it('removes reading history snapshots, recent searches, Discover filter, notifications and the banner note', async () => {
  await seed();
  await clearUserLocalData();
  const left = await AsyncStorage.getAllKeys();
  expect(left.filter((k) => k.startsWith('profile-dossier/v1:'))).toEqual([]);
  for (const k of [
    RECENT_SEARCHES_KEY,
    DISCOVER_FILTER_KEY,
    NOTIFICATION_HISTORY_KEY,
    FAIL_BANNER_DISMISS_KEY,
  ]) {
    expect(left).not.toContain(k);
  }
  expect(useRecentSearches.getState().terms).toEqual([]);
  expect(useDiscoverFilter.getState().providers).toEqual({});
  expect(useDiscoverFilter.getState().suwayomiSources).toEqual({});
});

it('keeps per-device settings', async () => {
  await seed();
  await clearUserLocalData();
  for (const [k, v] of Object.entries(PER_DEVICE)) {
    expect(await AsyncStorage.getItem(k)).toBe(v);
  }
});

it('the session reset (every sign-in and sign-out) runs it', async () => {
  await seed();
  resetSessionState(new QueryClient());
  // The in-memory part is immediate.
  expect(useRecentSearches.getState().terms).toEqual([]);
  await new Promise((r) => setTimeout(r, 0));
  await new Promise((r) => setTimeout(r, 0));
  expect(await AsyncStorage.getItem(RECENT_SEARCHES_KEY)).toBeNull();
  expect(await AsyncStorage.getItem(profileSnapshotKey('https://srv', 1))).toBeNull();
  expect(await AsyncStorage.getItem('device-id/v1')).toBe('dev-1');
});

it('a reopened Search does not reload the cleared terms from storage', async () => {
  await seed();
  await clearUserLocalData();
  await useRecentSearches.getState().hydrate();
  expect(useRecentSearches.getState().terms).toEqual([]);
});

// MP6-1: push settings are per account; an opted-in install also drops its
// FCM token, so a registration the server still holds reaches a dead token.
it('clears the push opt-in and drops the FCM token when opted in', async () => {
  __resetFirebaseMessaging();
  await seed();
  await clearUserLocalData();
  expect(await AsyncStorage.getItem(PUSH_SETTINGS_KEY)).toBeNull();
  await tick();
  expect(__deletedTokenCount()).toBe(1);
});

it('not opted in: the FCM token is left alone', async () => {
  __resetFirebaseMessaging();
  await AsyncStorage.clear();
  await clearUserLocalData();
  expect(__deletedTokenCount()).toBe(0);
});

// MP6-3: the previous account's audiobook stops and its mini player goes.
it('the session reset stops the player and clears now playing', async () => {
  (TrackPlayer.reset as jest.Mock).mockClear();
  setNowPlaying({
    readableKey: 'audio:vol:1',
    volumeId: 1,
    seriesId: 1,
    contentType: 'audio',
    title: 'Dune',
    coverUrl: null,
    timeline: [100],
    trackIds: ['track-1'],
    chapters: [],
    totalSec: 100,
    skipBack: 15,
  } as never);
  resetSessionState(new QueryClient());
  expect(useNowPlaying.getState().current).toBeNull();
  await new Promise((r) => setTimeout(r, 0));
  expect(TrackPlayer.reset).toHaveBeenCalled();
});

const tick = () => new Promise((r) => setTimeout(r, 0));

// ---- Round 7 ----------------------------------------------------------------

const OWNED = JSON.stringify({
  userOptedIn: true,
  registeredToken: 'fcm-1',
  owner: { serverUrl: 'https://srv', userId: 1, installId: 'i1' },
});

describe('push across session changes (MP7-1)', () => {
  beforeEach(async () => {
    __resetFirebaseMessaging();
    await AsyncStorage.clear();
    await AsyncStorage.setItem(PUSH_SETTINGS_KEY, OWNED);
  });

  it('an expiry sign-out keeps the opt-in and the FCM token', async () => {
    await clearUserLocalData({ kind: 'sign-out', expired: true });
    await tick();
    expect(await AsyncStorage.getItem(PUSH_SETTINGS_KEY)).toBe(OWNED);
    expect(__deletedTokenCount()).toBe(0);
  });

  it('an explicit sign-out drops both', async () => {
    await clearUserLocalData({ kind: 'sign-out', expired: false });
    await tick();
    expect(await AsyncStorage.getItem(PUSH_SETTINGS_KEY)).toBeNull();
    expect(__deletedTokenCount()).toBe(1);
  });

  it('a sign-in on the same server keeps it for the owner check', async () => {
    await clearUserLocalData({ kind: 'sign-in', serverUrl: 'https://srv' });
    expect(await AsyncStorage.getItem(PUSH_SETTINGS_KEY)).toBe(OWNED);
  });

  it('a sign-in on another server drops it', async () => {
    await clearUserLocalData({ kind: 'sign-in', serverUrl: 'https://other' });
    await tick();
    expect(await AsyncStorage.getItem(PUSH_SETTINGS_KEY)).toBeNull();
    expect(__deletedTokenCount()).toBe(1);
  });
});

it('MP7-3: the stored data is gone even while deleteToken hangs', async () => {
  __resetFirebaseMessaging();
  __holdDeleteToken();
  await seed();
  await clearUserLocalData({ kind: 'sign-out', expired: false });
  expect(await AsyncStorage.getItem(RECENT_SEARCHES_KEY)).toBeNull();
  expect(await AsyncStorage.getItem(profileSnapshotKey('https://srv', 1))).toBeNull();
  expect(await AsyncStorage.getItem(PUSH_SETTINGS_KEY)).toBeNull();
});

it('MP7-6: a sign-out deletes the cached profile photo files; a sign-in leaves them', async () => {
  const fs = (
    jest.requireMock('react-native-blob-util') as { default: { fs: { unlink: jest.Mock } } }
  ).default.fs;
  fs.unlink.mockClear();
  await clearUserLocalData({ kind: 'sign-in', serverUrl: 'https://srv' });
  expect(fs.unlink).not.toHaveBeenCalledWith('/mock/Documents/profile');
  await clearUserLocalData({ kind: 'sign-out', expired: true });
  expect(fs.unlink).toHaveBeenCalledWith('/mock/Documents/profile');
});
