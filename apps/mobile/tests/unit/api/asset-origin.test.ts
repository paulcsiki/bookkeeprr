import { isServerAssetUri, resolveAssetUri, serverAssetHeaders } from '@/api/asset';

// ML3-1: one origin check for every place that attaches the bearer to an image.
describe('isServerAssetUri', () => {
  it.each([
    ['https://srv', 'https://srv/api/img?u=1', true],
    ['https://srv/', 'https://srv/api/img?u=1', true],
    ['https://srv', 'https://srv', true],
    ['http://192.168.1.5', 'http://192.168.1.5/api/covers/1', true],
    // Look-alike hosts: a plain prefix test would send the token to these.
    ['http://192.168.1.5', 'http://192.168.1.50/x.jpg', false],
    ['https://bk.example.com', 'https://bk.example.com.evil.net/x.jpg', false],
    ['https://bk.example.com', 'https://bk.example.com@evil.net/x.jpg', false],
    ['http://nas:8787', 'http://nas:87870/x.jpg', false],
    ['https://srv', 'https://srv\\@evil.net/x.jpg', false],
    ['https://srv', 'https://cdn.example.com/x.jpg', false],
    ['', 'https://srv/x.jpg', false],
  ])('%s + %s -> %s', (server, uri, ok) => {
    expect(isServerAssetUri(server, uri)).toBe(ok);
  });
});

it('serverAssetHeaders gives the bearer only for the server origin', () => {
  expect(serverAssetHeaders('https://srv', 't', 'https://srv/api/img')).toEqual({
    Authorization: 'Bearer t',
  });
  expect(serverAssetHeaders('https://srv', 't', 'https://srv.evil.net/x')).toBeUndefined();
  expect(serverAssetHeaders('https://srv', '', 'https://srv/api/img')).toBeUndefined();
});

// MP3-6: a public cover over plain http is loaded over https instead; the
// server's own (home-network) http URLs and other home hosts are left alone.
describe('resolveAssetUri upgrades public http covers', () => {
  it.each([
    ['https://srv', 'http://books.google.com/x.jpg', 'https://books.google.com/x.jpg'],
    [
      'http://192.168.1.5:8787',
      'http://192.168.1.5:8787/api/img?u=1',
      'http://192.168.1.5:8787/api/img?u=1',
    ],
    ['https://srv', 'http://nas.local/x.jpg', 'http://nas.local/x.jpg'],
    ['https://srv', 'https://cdn.example.com/x.jpg', 'https://cdn.example.com/x.jpg'],
    ['https://srv', '/api/img?u=1', 'https://srv/api/img?u=1'],
  ])('%s + %s -> %s', (server, uri, out) => {
    expect(resolveAssetUri(server, uri)).toBe(out);
  });
});
