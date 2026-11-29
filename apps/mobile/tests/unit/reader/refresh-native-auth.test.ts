/**
 * MR-5: native pipelines pick up a rotated token. Downloads read the bearer
 * per request; queued audiobook tracks get the new header on rotation.
 */
import TrackPlayer from 'react-native-track-player';
import { setLiveCreds } from '@/auth/live-session';
import {
  fetchEpubEntries,
  liveAuthHeaders,
  withTokenRenewal,
} from '@/features/reader/lib/offline-download';
import { __resetSessionRefresh } from '@/auth/session-refresh';
import {
  __resetPlayerAuth,
  onPlayerAuthEvent,
  reloadActiveIfStale,
  refreshQueueAuth,
} from '@/features/reader/lib/track-player-setup';

const creds = (token: string, serverUrl = 'https://srv') => ({
  serverUrl,
  token,
  refreshToken: 'r',
  expiresAt: '2999-01-01T00:00:00Z',
  certFingerprint: null,
  installId: 'i1',
});

afterEach(() => {
  setLiveCreds(null);
  __resetPlayerAuth();
});

it('download headers read the live token at request time, also when spread for a resume', () => {
  setLiveCreds(creds('tok-1'));
  const headers = liveAuthHeaders('https://srv', 'tok-1');
  expect(headers.Authorization).toBe('Bearer tok-1');
  setLiveCreds(creds('tok-2')); // rotated mid-download
  expect(headers.Authorization).toBe('Bearer tok-2');
  expect({ ...headers, Range: 'bytes=10-' }).toEqual({
    Authorization: 'Bearer tok-2',
    Range: 'bytes=10-',
  });
});

it('download headers keep their own token for another server or when signed out', () => {
  setLiveCreds(creds('tok-other', 'https://other'));
  expect(liveAuthHeaders('https://srv', 'tok-1').Authorization).toBe('Bearer tok-1');
  setLiveCreds(null);
  expect(liveAuthHeaders('https://srv', 'tok-1').Authorization).toBe('Bearer tok-1');
});

it('queued server tracks get the new bearer, except the one playing and local files', async () => {
  const tp = TrackPlayer as unknown as Record<string, jest.Mock>;
  const queue = [
    { id: 'a', url: 'https://srv/api/reader/audio/1', headers: { Authorization: 'Bearer old' } },
    { id: 'b', url: 'https://srv/api/reader/audio/2', headers: { Authorization: 'Bearer old' } },
    { id: 'c', url: 'file:///local/3.m4b' },
    { id: 'd', url: 'https://srv/api/reader/audio/4', headers: { Authorization: 'Bearer old' } },
  ];
  tp.getQueue = jest.fn(async () => queue);
  tp.getActiveTrackIndex = jest.fn(async () => 1);
  tp.remove = jest.fn(async () => undefined);
  tp.add = jest.fn(async () => undefined);
  await refreshQueueAuth('https://srv', 'new');
  expect(tp.remove.mock.calls.map((c) => c[0])).toEqual([3, 0]);
  expect(tp.add.mock.calls).toEqual([
    [{ ...queue[3], headers: { Authorization: 'Bearer new' } }, 3],
    [{ ...queue[0], headers: { Authorization: 'Bearer new' } }, 0],
  ]);
});

it('no player queue: nothing happens', async () => {
  const tp = TrackPlayer as unknown as Record<string, jest.Mock>;
  tp.getQueue = jest.fn(async () => {
    throw new Error('player not set up');
  });
  await expect(refreshQueueAuth('https://srv', 'new')).resolves.toBeUndefined();
});

describe('the active track (MR-5 remainder)', () => {
  const setup = (state: string) => {
    const tp = TrackPlayer as unknown as Record<string, jest.Mock>;
    const queue = [
      { id: 'a', url: 'https://srv/api/reader/audio/1', headers: { Authorization: 'Bearer old' } },
    ];
    tp.getQueue = jest.fn(async () => queue);
    tp.getActiveTrackIndex = jest.fn(async () => 0);
    tp.remove = jest.fn(async () => undefined);
    tp.add = jest.fn(async () => undefined);
    tp.getPlaybackState = jest.fn(async () => ({ state }));
    tp.getProgress = jest.fn(async () => ({ position: 754, duration: 3600, buffered: 800 }));
    tp.load = jest.fn(async () => undefined);
    tp.seekTo = jest.fn(async () => undefined);
    return { tp, queue };
  };

  it('paused: reloads it with the new bearer at the same position (nothing audible)', async () => {
    setLiveCreds(creds('new'));
    const { tp, queue } = setup('paused');
    await refreshQueueAuth('https://srv', 'new');
    expect(tp.load).toHaveBeenCalledWith({ ...queue[0], headers: { Authorization: 'Bearer new' } });
    expect(tp.seekTo).toHaveBeenCalledWith(754);
  });

  it('playing: left alone, its open stream keeps going', async () => {
    const { tp } = setup('playing');
    await refreshQueueAuth('https://srv', 'new');
    expect(tp.load).not.toHaveBeenCalled();
    expect(tp.seekTo).not.toHaveBeenCalled();
  });
});

// MS2-2: the playing track gets the new bearer on its next pause, stop,
// playback error or track change, never while it plays fine.
describe('re-applying the bearer to the active track later', () => {
  type TP = Record<string, jest.Mock>;
  let position = 754;
  const setup = (state: string, bearer = 'Bearer old') => {
    const tp = TrackPlayer as unknown as TP;
    const queue = [
      { id: 'a', url: 'https://srv/api/reader/audio/1', headers: { Authorization: bearer } },
      { id: 'b', url: 'https://srv/api/reader/audio/2', headers: { Authorization: bearer } },
    ];
    tp.getQueue = jest.fn(async () => queue);
    tp.getActiveTrackIndex = jest.fn(async () => 0);
    tp.remove = jest.fn(async () => undefined);
    tp.add = jest.fn(async () => undefined);
    tp.getPlaybackState = jest.fn(async () => ({ state }));
    tp.getProgress = jest.fn(async () => ({ position, duration: 3600, buffered: 0 }));
    tp.load = jest.fn(async () => undefined);
    tp.seekTo = jest.fn(async () => undefined);
    tp.play = jest.fn(async () => undefined);
    return { tp, queue };
  };
  beforeEach(() => {
    position = 754;
    setLiveCreds(creds('new'));
  });

  it('a rotation while playing leaves the track alone', async () => {
    const { tp } = setup('playing');
    await refreshQueueAuth('https://srv', 'new');
    expect(tp.load).not.toHaveBeenCalled();
  });

  it('a playback error on a stale track reloads it at the saved position and plays on', async () => {
    const { tp, queue } = setup('playing');
    await refreshQueueAuth('https://srv', 'new'); // remembers 754
    position = 0; // the error reset the reported position
    await onPlayerAuthEvent({ type: 'error' });
    expect(tp.load).toHaveBeenCalledWith({ ...queue[0], headers: { Authorization: 'Bearer new' } });
    expect(tp.seekTo).toHaveBeenCalledWith(754);
    expect(tp.play).toHaveBeenCalled();
  });

  it('MS3-1: after an error that reset the position, the last progress event wins over the refresh-time one', async () => {
    const { tp } = setup('playing');
    await refreshQueueAuth('https://srv', 'new'); // saved 754 at refresh time
    await onPlayerAuthEvent({ type: 'progress', position: 900 });
    await onPlayerAuthEvent({ type: 'progress', position: 0 }); // ignored
    position = 0; // the error reset the reported position
    await onPlayerAuthEvent({ type: 'error' });
    expect(tp.seekTo).toHaveBeenCalledWith(900);
  });

  it('MS3-1: the player position after the error, when it has one, wins', async () => {
    const { tp } = setup('playing');
    await onPlayerAuthEvent({ type: 'progress', position: 900 });
    position = 910;
    await onPlayerAuthEvent({ type: 'error' });
    expect(tp.seekTo).toHaveBeenCalledWith(910);
  });

  it('MS3-1: a position saved on the previous track is dropped on a track change', async () => {
    const { tp } = setup('playing');
    await onPlayerAuthEvent({ type: 'progress', position: 900 });
    position = 0; // the new track starts at its beginning
    await onPlayerAuthEvent({ type: 'track-changed' });
    await onPlayerAuthEvent({ type: 'error' });
    expect(tp.seekTo).toHaveBeenCalledWith(0);
  });

  it('the next natural pause reloads it silently (no play)', async () => {
    const { tp } = setup('paused');
    await onPlayerAuthEvent({ type: 'state', state: 'paused' });
    expect(tp.load).toHaveBeenCalledTimes(1);
    expect(tp.seekTo).toHaveBeenCalledWith(754);
    expect(tp.play).not.toHaveBeenCalled();
  });

  it('a track that already has the live bearer is never reloaded', async () => {
    const { tp } = setup('paused', 'Bearer new');
    await onPlayerAuthEvent({ type: 'error' });
    await onPlayerAuthEvent({ type: 'state', state: 'paused' });
    expect(tp.load).not.toHaveBeenCalled();
  });

  it('a playing state change is ignored', async () => {
    const { tp } = setup('playing');
    await onPlayerAuthEvent({ type: 'state', state: 'playing' });
    expect(tp.load).not.toHaveBeenCalled();
  });

  it('a track change gives the track left behind the new bearer', async () => {
    const { tp, queue } = setup('playing');
    tp.getActiveTrackIndex = jest.fn(async () => 1);
    await onPlayerAuthEvent({ type: 'track-changed' });
    expect(tp.remove).toHaveBeenCalledWith(0);
    expect(tp.add).toHaveBeenCalledWith(
      { ...queue[0], headers: { Authorization: 'Bearer new' } },
      0,
    );
  });

  it('signed out: nothing is reloaded', async () => {
    setLiveCreds(null);
    const { tp } = setup('paused');
    expect(await reloadActiveIfStale({ resume: true })).toBe(false);
    expect(tp.load).not.toHaveBeenCalled();
  });

  it('one reload at a time', async () => {
    const { tp } = setup('paused');
    let release: () => void = () => undefined;
    tp.load = jest.fn(
      () =>
        new Promise<void>((r) => {
          release = r;
        }),
    );
    const first = reloadActiveIfStale({ resume: false });
    await new Promise((r) => setTimeout(r, 0));
    expect(await reloadActiveIfStale({ resume: false })).toBe(false);
    release();
    expect(await first).toBe(true);
  });
});

// ML6-1: an expired but refreshable token renews once instead of stopping the
// download with "Sign in again".
describe('download token renewal', () => {
  const reply = (status: number, body: unknown) => ({
    ok: status >= 200 && status < 300,
    status,
    headers: { get: () => null },
    json: async () => body,
  });
  beforeEach(() => {
    __resetSessionRefresh();
    setLiveCreds(creds('tok-1'));
    (globalThis as unknown as { fetch: jest.Mock }).fetch = jest.fn(async () =>
      reply(200, { token: 'tok-2', refreshToken: 'r2', expiresAt: '2999-06-01T00:00:00Z' }),
    );
  });

  it('the EPUB entries list renews on a 401 and asks again with the new bearer', async () => {
    const headers = liveAuthHeaders('https://srv', 'tok-1');
    const seen: string[] = [];
    const fetchJson = jest.fn(async (_url: string, h: Record<string, string>) => {
      seen.push(h.Authorization!);
      return seen.length === 1
        ? { status: 401, body: { error: 'unauthorized' } }
        : { status: 200, body: { entries: [{ path: 'a.html', size: 3 }] } };
    });
    const r = await fetchEpubEntries('https://srv', 5, headers, fetchJson, async () => {
      const { refreshSession } = jest.requireActual('@/auth/session-refresh');
      return (await refreshSession(creds('tok-1'))).kind === 'ok';
    });
    expect(r.entries).toEqual([{ path: 'a.html', size: 3 }]);
    expect(seen).toEqual(['Bearer tok-1', 'Bearer tok-2']);
  });

  it('a per-file 401 renews once and retries that file', async () => {
    const headers = liveAuthHeaders('https://srv', 'tok-1');
    const sent: string[] = [];
    const inner = jest.fn(async (_u: string, h: Record<string, string>) => {
      sent.push(h.Authorization!);
      if (sent.length === 1) throw new Error('download failed: 401 for https://srv/x');
      return '/saved';
    });
    const fetchFile = withTokenRenewal(inner, 'https://srv');
    await expect(fetchFile('https://srv/x', headers, '/saved', () => {})).resolves.toBe('/saved');
    expect(sent).toEqual(['Bearer tok-1', 'Bearer tok-2']);
  });

  it('a refused renewal keeps the 401 (the download stops as before)', async () => {
    (globalThis as unknown as { fetch: jest.Mock }).fetch = jest.fn(async () =>
      reply(401, { error: 'invalid_refresh_token' }),
    );
    const inner = jest.fn(async () => {
      throw new Error('download failed: 401 for https://srv/x');
    });
    const fetchFile = withTokenRenewal(inner, 'https://srv');
    await expect(
      fetchFile('https://srv/x', liveAuthHeaders('https://srv', 'tok-1'), '/s', () => {}),
    ).rejects.toThrow(/401/);
    expect(inner).toHaveBeenCalledTimes(1);
  });

  it('other failures are not retried', async () => {
    const inner = jest.fn(async () => {
      throw new Error('download failed: 500 for https://srv/x');
    });
    await expect(
      withTokenRenewal(inner, 'https://srv')('https://srv/x', {}, '/s', () => {}),
    ).rejects.toThrow(/500/);
    expect(inner).toHaveBeenCalledTimes(1);
  });
});
