import { artworkFor } from '@/features/reader/lib/track-player-setup';
// eslint-disable-next-line @typescript-eslint/no-require-imports
const blob = require('react-native-blob-util') as typeof import('../../mocks/blob-util');

const SERVER = 'https://srv.example';
const TOKEN = 'tok-1';
const KEY = 'audio:vol:7';

beforeEach(() => blob.__resetBlobUtil());

it('uses the offline copy’s cached cover when the book is downloaded', async () => {
  const local = '/mock/Documents/reader/audio_vol_7/cover.img';
  blob.__setExists(local, true);
  await blob.default.fs.writeFile(
    '/mock/Documents/reader/audio_vol_7/offline.json',
    JSON.stringify({ coverPath: 'reader/audio_vol_7/cover.img' }),
  );
  const art = await artworkFor({ readableKey: KEY, coverUrl: '/api/img?u=x' }, SERVER, TOKEN, [
    'reader/audio_vol_7/track-0',
  ]);
  expect(art).toBe(`file://${local}`);
  expect(blob.__getFetchCalls()).toHaveLength(0);
});

it('downloads a server cover once WITH the bearer and points at the cached file', async () => {
  const art = await artworkFor({ readableKey: KEY, coverUrl: '/api/img?u=x' }, SERVER, TOKEN);
  const calls = blob.__getFetchCalls();
  expect(calls).toHaveLength(1);
  expect(calls[0]!.url).toBe(`${SERVER}/api/img?u=x`);
  expect(calls[0]!.headers.Authorization).toBe(`Bearer ${TOKEN}`);
  expect(art).toBe('file:///mock/Caches/artwork/audio_vol_7.img');
});

it('an absolute same-origin cover is also fetched with the bearer', async () => {
  await artworkFor({ readableKey: KEY, coverUrl: `${SERVER}/api/img?u=y` }, SERVER, TOKEN);
  expect(blob.__getFetchCalls()[0]!.headers.Authorization).toBe(`Bearer ${TOKEN}`);
});

it('an external CDN cover is used as-is and never sent the token', async () => {
  const cdn = 'https://covers.example.org/a.jpg';
  const art = await artworkFor({ readableKey: KEY, coverUrl: cdn }, SERVER, TOKEN);
  expect(art).toBe(cdn);
  expect(blob.__getFetchCalls()).toHaveLength(0);
});

it('no cover, or a failed download, gives no artwork', async () => {
  expect(await artworkFor({ readableKey: KEY, coverUrl: null }, SERVER, TOKEN)).toBeNull();
  blob.__failNextFetch();
  expect(
    await artworkFor({ readableKey: KEY, coverUrl: '/api/img?u=z' }, SERVER, TOKEN),
  ).toBeNull();
});

it('ignores a cover.img the sidecar does not list (an old saved error body) and uses the server cover', async () => {
  const local = '/mock/Documents/reader/audio_vol_7/cover.img';
  blob.__setExists(local, true);
  await blob.default.fs.writeFile(
    '/mock/Documents/reader/audio_vol_7/offline.json',
    JSON.stringify({ localPaths: ['reader/audio_vol_7/track-0'] }),
  );
  const art = await artworkFor({ readableKey: KEY, coverUrl: '/api/img?u=x' }, SERVER, TOKEN, [
    'reader/audio_vol_7/track-0',
  ]);
  expect(art).toBe('file:///mock/Caches/artwork/audio_vol_7.img');
});

it('a server cover answered with an HTML/JSON body is not used as artwork', async () => {
  blob.__setNextResponse({ status: 200, headers: { 'Content-Type': 'text/html' } });
  const art = await artworkFor({ readableKey: KEY, coverUrl: '/api/img?u=h' }, SERVER, TOKEN);
  expect(art).toBeNull();
  expect(blob.__getUnlinked()).toContain('/mock/Caches/artwork/audio_vol_7.img');
});
