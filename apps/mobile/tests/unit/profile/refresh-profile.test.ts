import { md5 } from 'js-md5';
import { refreshProfile, rnbuAvatarFetch } from '@/state/refreshProfile';
import { useProfile } from '@/state/profileStore';
import { useConnectivity } from '@/state/connectivityStore';
import { createApiClient } from '@/api/client';
import { knownDeviceStore } from '@/auth/known-device-store';
import ReactNativeBlobUtil from 'react-native-blob-util';
import { __getMoved, __resetBlobUtil, __setExists, __setNextResponse } from '../../mocks/blob-util';
import { setLiveCreds } from '@/auth/live-session';

jest.mock('@/api/client', () => ({
  createApiClient: jest.fn(),
}));
const mockCreate = createApiClient as jest.MockedFunction<typeof createApiClient>;

jest.mock('@/auth/known-device-store', () => ({
  knownDeviceStore: { get: jest.fn(async () => null), save: jest.fn(async () => {}) },
}));
const mockDeviceGet = knownDeviceStore.get as jest.Mock;
const mockDeviceSave = knownDeviceStore.save as jest.Mock;

type Me = {
  id: number;
  username: string;
  email: string | null;
  displayName: string | null;
  role: 'admin' | 'user';
  avatarUrl: string | null;
  knownDeviceToken?: string;
};

function mockMe(me: Me): void {
  mockCreate.mockReturnValue({
    get: jest.fn(async () => me),
    post: jest.fn(),
    put: jest.fn(),
    patch: jest.fn(),
    delete: jest.fn(),
  } as never);
}

const creds = {
  serverUrl: 'https://srv',
  token: 'tok',
  refreshToken: '',
  expiresAt: '',
  certFingerprint: null,
};

// DocumentDir in the blob-util mock is '/mock/Documents'.
const MOCK_DOC_DIR = ReactNativeBlobUtil.fs.dirs.DocumentDir; // '/mock/Documents'

/** A fetchAvatar stub that returns the save path it received (simulates a successful download). */
const stubFetchAvatar = jest.fn(
  async (_url: string, _headers: Record<string, string>, savePath: string) => savePath,
);

beforeEach(() => {
  jest.clearAllMocks();
  __resetBlobUtil();
  useProfile.setState({
    id: null,
    username: null,
    displayName: null,
    email: null,
    avatarUrl: null,
    avatarLocalPath: null,
    fetchedAt: 0,
  });
  useConnectivity.setState({ deviceOnline: true, serverReachable: true, lastPingAt: 0 });
  setLiveCreds(creds); // the refresh is for the signed-in session
});

it('downloads the server avatar and caches identity', async () => {
  mockMe({
    id: 7,
    username: 'paul',
    displayName: 'Alex',
    email: 'p@x.io',
    role: 'user',
    avatarUrl: '/api/auth/me/avatar/7',
  });

  await refreshProfile(creds, { now: () => 1000, fetchAvatar: stubFetchAvatar });

  const p = useProfile.getState();
  expect(p.username).toBe('paul');
  expect(p.displayName).toBe('Alex');
  expect(p.email).toBe('p@x.io');
  expect(p.fetchedAt).toBe(1000);
  // After the fix, avatarLocalPath is stored RELATIVE to DocumentDir.
  expect(p.avatarLocalPath).toBe('profile/avatar');
  // The avatar fetch targeted the bearer-authed absolute server route.
  expect(stubFetchAvatar).toHaveBeenCalledWith(
    'https://srv/api/auth/me/avatar/7',
    { Authorization: 'Bearer tok' },
    expect.any(String),
  );
});

it('falls back to a d=404 Gravatar (MD5 of the email) when no server avatar', async () => {
  mockMe({
    id: 7,
    username: 'paul',
    displayName: 'Alex',
    email: 'p@x.io',
    role: 'user',
    avatarUrl: null,
  });

  await refreshProfile(creds, { now: () => 1, fetchAvatar: stubFetchAvatar });

  const expected = `https://www.gravatar.com/avatar/${md5('p@x.io')}?d=404&s=160`;
  expect(stubFetchAvatar).toHaveBeenCalledWith(expected, {}, expect.any(String));
  // Stored as a relative path, filed as the Gravatar copy.
  expect(useProfile.getState().avatarLocalPath).toBe('profile/avatar-g');
});

it('leaves the prior cached avatar intact when the download fails (best-effort)', async () => {
  mockMe({
    id: 7,
    username: 'paul',
    displayName: 'Alex',
    email: 'p@x.io',
    role: 'user',
    avatarUrl: null,
  });
  // The cached copy is this same Gravatar; the re-download fails (transient).
  useProfile.setState({ avatarLocalPath: 'profile/avatar-g' });
  const failFetch = jest.fn(async () => {
    throw new Error('404');
  });

  await refreshProfile(creds, { now: () => 1, fetchAvatar: failFetch });

  // Identity still updates; the avatar cache is NOT cleared on a failed re-download.
  expect(useProfile.getState().username).toBe('paul');
  expect(useProfile.getState().avatarLocalPath).toBe('profile/avatar-g');
});

it('is a no-op offline (no fetch, prior cache stands)', async () => {
  useConnectivity.setState({ deviceOnline: false, serverReachable: false });
  useProfile.setState({ avatarLocalPath: 'profile/avatar' });

  await refreshProfile(creds, { now: () => 1, fetchAvatar: stubFetchAvatar });

  expect(mockCreate).not.toHaveBeenCalled();
  expect(stubFetchAvatar).not.toHaveBeenCalled();
  expect(useProfile.getState().avatarLocalPath).toBe('profile/avatar');
});

it('re-resolves the avatar when the cache is empty even if the identity is fresh', async () => {
  // Identity was fetched a moment ago (fresh stamp) but the avatar download had
  // previously failed → avatarLocalPath is null. A fresh-identity throttle must
  // NOT stop the avatar from being (re)resolved.
  mockMe({
    id: 7,
    username: 'paul',
    displayName: 'Alex',
    email: 'p@x.io',
    role: 'user',
    avatarUrl: null,
  });
  useProfile.setState({ fetchedAt: 1_000, avatarLocalPath: null });

  // shouldRefreshProfile returns true while the avatar is missing, so the caller
  // would invoke refreshProfile; here we assert refreshProfile resolves the avatar.
  await refreshProfile(creds, { now: () => 1_100, fetchAvatar: stubFetchAvatar });

  expect(stubFetchAvatar).toHaveBeenCalledTimes(1);
  // Stored as relative path.
  expect(useProfile.getState().avatarLocalPath).toBe('profile/avatar-g');
});

it('keeps the cache when /api/mobile/me fails (transient)', async () => {
  mockCreate.mockReturnValue({
    get: jest.fn(async () => {
      throw new Error('boom');
    }),
    post: jest.fn(),
    put: jest.fn(),
    patch: jest.fn(),
    delete: jest.fn(),
  } as never);
  useProfile.setState({ username: 'cached', avatarLocalPath: 'profile/avatar' });

  await refreshProfile(creds, { now: () => 1, fetchAvatar: stubFetchAvatar });

  expect(stubFetchAvatar).not.toHaveBeenCalled();
  expect(useProfile.getState().username).toBe('cached');
  expect(useProfile.getState().avatarLocalPath).toBe('profile/avatar');
});

it('re-downloads a Gravatar on every refresh (no change signal)', async () => {
  mockMe({
    id: 7,
    username: 'paul',
    displayName: 'Alex',
    email: 'p@x.io',
    role: 'user',
    avatarUrl: null,
  });
  useProfile.setState({ fetchedAt: 1_000, avatarLocalPath: 'profile/avatar-g' });
  __setExists(`${MOCK_DOC_DIR}/profile/avatar-g`, true);

  await refreshProfile(creds, { now: () => 1_100, fetchAvatar: stubFetchAvatar });

  expect(stubFetchAvatar).toHaveBeenCalledTimes(1);
  expect(useProfile.getState().avatarLocalPath).toBe('profile/avatar-g');
});

describe('known-device token for installs that signed in before known devices', () => {
  const me: Me = {
    id: 7,
    username: 'paul',
    displayName: null,
    email: null,
    role: 'user',
    avatarUrl: null,
  };

  it('keeps the token /api/mobile/me hands out', async () => {
    mockMe({ ...me, knownDeviceToken: 'kd-1' });
    await refreshProfile(creds, { now: () => 1, fetchAvatar: stubFetchAvatar });
    expect(mockDeviceSave).toHaveBeenCalledWith('https://srv', 'kd-1');
  });

  it('sends the stored token so the server signs nothing new', async () => {
    mockDeviceGet.mockResolvedValueOnce('kd-stored');
    const get = jest.fn(async () => me);
    mockCreate.mockReturnValue({
      get,
      post: jest.fn(),
      put: jest.fn(),
      patch: jest.fn(),
      delete: jest.fn(),
    } as never);
    await refreshProfile(creds, { now: () => 1, fetchAvatar: stubFetchAvatar });
    expect(get).toHaveBeenCalledWith('/api/mobile/me', {
      headers: { 'X-Bookkeeprr-Device': 'kd-stored' },
    });
    expect(mockDeviceSave).not.toHaveBeenCalled();
  });
});

describe('session changed while refreshing', () => {
  const me: Me = {
    id: 1,
    username: 'a',
    email: 'a@example.com',
    displayName: 'Alice',
    role: 'user',
    avatarUrl: '/api/users/1/avatar',
  };

  it("a refresh for the previous account doesn't show its identity to the next", async () => {
    mockMe(me);
    // Another account signed in before this /me answered.
    setLiveCreds({ ...creds, token: 'tokB' });
    await refreshProfile(creds, { fetchAvatar: stubFetchAvatar });
    expect(useProfile.getState().id).toBeNull();
    expect(useProfile.getState().displayName).toBeNull();
  });

  it("an avatar download finishing after the switch isn't applied", async () => {
    mockMe(me);
    const switching = jest.fn(async (_u: string, _h: Record<string, string>, savePath: string) => {
      setLiveCreds(null); // signed out mid-download
      return savePath;
    });
    await refreshProfile(creds, { fetchAvatar: switching });
    expect(switching).toHaveBeenCalled();
    expect(useProfile.getState().avatarLocalPath).toBeNull();
  });

  it('a sign-out while the known-device token is saved stops the refresh', async () => {
    mockMe({ ...me, knownDeviceToken: 'dev-1' });
    mockDeviceSave.mockImplementationOnce(async () => {
      setLiveCreds(null); // signed out during the save
    });
    await refreshProfile(creds, { fetchAvatar: stubFetchAvatar });
    expect(mockDeviceSave).toHaveBeenCalled();
    expect(useProfile.getState().id).toBeNull();
    expect(stubFetchAvatar).not.toHaveBeenCalled();
  });
});

// The server's avatarUrl carries `?v=<updatedAt ms>`, which changes on upload
// and removal: the cached file is named after it, so a changed photo (from
// this phone or anywhere else) lands in a new file and an unchanged one is
// not downloaded again.
describe('versioned avatar urls', () => {
  const me: Me = {
    id: 7,
    username: 'paul',
    displayName: null,
    email: 'p@x.io',
    role: 'user',
    avatarUrl: '/api/auth/me/avatar/7?v=1700',
  };

  it('files the photo by its version', async () => {
    mockMe(me);
    await refreshProfile(creds, { now: () => 9, fetchAvatar: stubFetchAvatar });
    expect(stubFetchAvatar).toHaveBeenCalledWith(
      'https://srv/api/auth/me/avatar/7?v=1700',
      { Authorization: 'Bearer tok' },
      `${MOCK_DOC_DIR}/profile/avatar-v1700`,
    );
    expect(useProfile.getState().avatarLocalPath).toBe('profile/avatar-v1700');
  });

  it('skips the download when that version is already on disk', async () => {
    mockMe(me);
    useProfile.setState({ avatarLocalPath: 'profile/avatar-v1700' });
    __setExists(`${MOCK_DOC_DIR}/profile/avatar-v1700`, true);
    await refreshProfile(creds, { now: () => 9, fetchAvatar: stubFetchAvatar });
    expect(stubFetchAvatar).not.toHaveBeenCalled();
    expect(useProfile.getState().avatarLocalPath).toBe('profile/avatar-v1700');
  });

  it('downloads again when the cached file of that version is missing', async () => {
    mockMe(me);
    useProfile.setState({ avatarLocalPath: 'profile/avatar-v1700' });
    await refreshProfile(creds, { now: () => 9, fetchAvatar: stubFetchAvatar });
    expect(stubFetchAvatar).toHaveBeenCalledTimes(1);
  });

  it('a new version downloads to a new file and deletes the old one', async () => {
    mockMe({ ...me, avatarUrl: '/api/auth/me/avatar/7?v=1800' });
    useProfile.setState({ avatarLocalPath: 'profile/avatar-v1700' });
    __setExists(`${MOCK_DOC_DIR}/profile/avatar-v1700`, true);
    await refreshProfile(creds, { now: () => 9, fetchAvatar: stubFetchAvatar });
    expect(useProfile.getState().avatarLocalPath).toBe('profile/avatar-v1800');
    expect(ReactNativeBlobUtil.fs.unlink).toHaveBeenCalledWith(
      `${MOCK_DOC_DIR}/profile/avatar-v1700`,
    );
  });

  it('a removed photo with no Gravatar clears the cached one', async () => {
    mockMe({ ...me, avatarUrl: null });
    useProfile.setState({ avatarLocalPath: 'profile/avatar-v1700' });
    const failFetch = jest.fn(async () => {
      throw new Error('404');
    });
    await refreshProfile(creds, { now: () => 1, fetchAvatar: failFetch });
    expect(useProfile.getState().avatarLocalPath).toBeNull();
    expect(ReactNativeBlobUtil.fs.unlink).toHaveBeenCalledWith(
      `${MOCK_DOC_DIR}/profile/avatar-v1700`,
    );
  });

  // MA5-2: a transient failure keeps the photo there is; only "no image" clears it.
  it.each([
    ['a network drop', new Error('Network request failed')],
    ['a 5xx', new Error('avatar fetch failed: 503')],
  ])('a new version whose download fails with %s keeps the cached photo', async (_n, err) => {
    mockMe({ ...me, avatarUrl: '/api/auth/me/avatar/7?v=1800' });
    useProfile.setState({ avatarLocalPath: 'profile/avatar-v1700' });
    const failFetch = jest.fn(async () => {
      throw err;
    });
    await refreshProfile(creds, { now: () => 1, fetchAvatar: failFetch });
    expect(useProfile.getState().avatarLocalPath).toBe('profile/avatar-v1700');
    expect(ReactNativeBlobUtil.fs.unlink).not.toHaveBeenCalled();
  });

  it('a removed photo with no email to fall back to clears the cached one', async () => {
    mockMe({ ...me, avatarUrl: null, email: null });
    useProfile.setState({ avatarLocalPath: 'profile/avatar-v1700' });
    await refreshProfile(creds, { now: () => 1, fetchAvatar: stubFetchAvatar });
    expect(stubFetchAvatar).not.toHaveBeenCalled();
    expect(useProfile.getState().avatarLocalPath).toBeNull();
  });

  it('an older server without a version keeps rewriting profile/avatar', async () => {
    mockMe({ ...me, avatarUrl: '/api/auth/me/avatar/7' });
    useProfile.setState({ avatarLocalPath: 'profile/avatar' });
    __setExists(`${MOCK_DOC_DIR}/profile/avatar`, true);
    await refreshProfile(creds, { now: () => 1, fetchAvatar: stubFetchAvatar });
    expect(stubFetchAvatar).toHaveBeenCalledTimes(1);
    expect(useProfile.getState().avatarLocalPath).toBe('profile/avatar');
  });
});

// MP7-7: the real download writes a temporary file and moves it over the
// photo only for a 2xx image, so an error body never replaces the kept photo.
describe('rnbuAvatarFetch', () => {
  it('a 2xx image is moved over the photo', async () => {
    __setNextResponse({ status: 200, headers: { 'Content-Type': 'image/jpeg' } });
    await expect(rnbuAvatarFetch('https://srv/a', {}, '/d/profile/avatar-g')).resolves.toBe(
      '/d/profile/avatar-g',
    );
    expect(__getMoved()).toEqual([['/d/profile/avatar-g.part', '/d/profile/avatar-g']]);
  });

  it.each([
    ['a 5xx', { status: 503, headers: { 'Content-Type': 'text/html' } }],
    ['an HTML page answering 200', { status: 200, headers: { 'content-type': 'text/html' } }],
  ])('%s never touches the photo', async (_n, r) => {
    __setNextResponse(r);
    await expect(rnbuAvatarFetch('https://srv/a', {}, '/d/profile/avatar-g')).rejects.toThrow();
    expect(__getMoved()).toEqual([]);
    expect(ReactNativeBlobUtil.fs.unlink).toHaveBeenCalledWith('/d/profile/avatar-g.part');
    expect(ReactNativeBlobUtil.fs.unlink).not.toHaveBeenCalledWith('/d/profile/avatar-g');
  });
});
