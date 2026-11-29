import { describe, expect, it } from 'vitest';
import { providerErrorMessage, redactErrorMap } from '@/server/discover/provider-errors';

describe('providerErrorMessage', () => {
  it.each([
    ['api-key', 'fetch failed for https://api.nytimes.com/x.json?api-key=SEKRIT'],
    ['api_key', 'fetch failed for https://comicvine.example/api/?api_key=SEKRIT&format=json'],
    ['apikey', 'HTTP 500 for http://prowlarr:9696/api?t=search&apikey=SEKRIT'],
    ['key', 'fetch failed for https://www.googleapis.com/books/v1/volumes?q=x&key=SEKRIT'],
    ['token', 'boom https://host/x?token=SEKRIT'],
    ['access_token', 'boom https://host/x?access_token=SEKRIT'],
    ['client_id', 'boom https://host/x?client_id=SEKRIT'],
    ['client_secret', 'boom https://host/x?a=1&client_secret=SEKRIT'],
    ['password', 'boom https://host/x?password=SEKRIT'],
    ['secret', 'boom https://host/x?secret=SEKRIT'],
    ['passkey', 'boom https://host/api.php?passkey=SEKRIT'],
  ])('redacts %s query params', (_name, msg) => {
    const out = providerErrorMessage(new Error(msg));
    expect(out).not.toContain('SEKRIT');
    expect(out).toContain('[redacted]');
  });

  it('redacts case-insensitively', () => {
    expect(providerErrorMessage('x?API-KEY=SEKRIT')).not.toContain('SEKRIT');
  });

  it('strips URL userinfo', () => {
    const out = providerErrorMessage(
      new Error('fetch failed for http://admin:hunter2@rt.local:8080/RPC2'),
    );
    expect(out).not.toContain('hunter2');
    expect(out).not.toContain('admin');
    expect(out).toContain('rt.local:8080/RPC2');
  });

  it('leaves ordinary messages alone', () => {
    expect(providerErrorMessage(new Error('AniList HTTP 429'))).toBe('AniList HTTP 429');
    expect(providerErrorMessage('fetch failed for https://host/x?q=monkey&page=2')).toBe(
      'fetch failed for https://host/x?q=monkey&page=2',
    );
  });
});

describe('redactErrorMap', () => {
  it('redacts every value and keeps keys', () => {
    expect(redactErrorMap({ audiobook: 'x?api-key=SEKRIT', manga: 'HTTP 429' })).toEqual({
      audiobook: 'x?api-key=[redacted]',
      manga: 'HTTP 429',
    });
  });
});
