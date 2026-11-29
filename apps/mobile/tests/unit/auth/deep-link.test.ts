import { parseCallback, parsePairLink } from '@/auth/deep-link';

describe('parseCallback', () => {
  it('extracts exchange code', () => {
    expect(parseCallback('bookkeeprr://auth/callback?exchange=abc123')).toEqual({
      ok: true,
      exchangeCode: 'abc123',
    });
  });
  it('returns error when exchange is missing', () => {
    expect(parseCallback('bookkeeprr://auth/callback')).toEqual({
      ok: false,
      error: 'missing exchange code',
    });
  });
  it('rejects wrong path', () => {
    expect(parseCallback('bookkeeprr://other?exchange=x')).toEqual({
      ok: false,
      error: 'unexpected deep-link path',
    });
  });
  it('rejects wrong scheme', () => {
    expect(parseCallback('https://x/auth/callback?exchange=x')).toEqual({
      ok: false,
      error: 'unexpected scheme',
    });
  });

  // On-device URL shapes that RN's broken `URL` mis-parsed:
  it('accepts a triple-slash authority-less form', () => {
    expect(parseCallback('bookkeeprr:///auth/callback?exchange=abc123')).toEqual({
      ok: true,
      exchangeCode: 'abc123',
    });
  });
  it('accepts a trailing slash before the query', () => {
    expect(parseCallback('bookkeeprr://auth/callback/?exchange=abc123')).toEqual({
      ok: true,
      exchangeCode: 'abc123',
    });
  });
  it('url-decodes the exchange code and stops at the next param', () => {
    expect(parseCallback('bookkeeprr://auth/callback?exchange=a%2Bb&x=1')).toEqual({
      ok: true,
      exchangeCode: 'a+b',
    });
  });
  it('rejects a deeper path that merely starts with auth/callback', () => {
    expect(parseCallback('bookkeeprr://auth/callbackish?exchange=x')).toEqual({
      ok: false,
      error: 'unexpected deep-link path',
    });
  });
  it('ignores unrelated deep links (e.g. push)', () => {
    expect(parseCallback('bookkeeprr://library/series/1').ok).toBe(false);
  });
});

describe('parsePairLink', () => {
  it('extracts the server url and code', () => {
    expect(parsePairLink('bookkeeprr://pair?u=https%3A%2F%2Fbk.example.com&c=abc123')).toEqual({
      ok: true,
      serverUrl: 'https://bk.example.com',
      code: 'abc123',
    });
  });
  it('accepts the parameters in either order', () => {
    expect(parsePairLink('bookkeeprr://pair?c=abc123&u=https%3A%2F%2Fbk.example.com')).toEqual({
      ok: true,
      serverUrl: 'https://bk.example.com',
      code: 'abc123',
    });
  });
  it('accepts a triple-slash authority-less form', () => {
    expect(parsePairLink('bookkeeprr:///pair?u=https%3A%2F%2Fbk.example.com&c=x')).toEqual({
      ok: true,
      serverUrl: 'https://bk.example.com',
      code: 'x',
    });
  });
  it('accepts a trailing slash before the query', () => {
    expect(parsePairLink('bookkeeprr://pair/?u=https%3A%2F%2Fbk.example.com&c=x')).toEqual({
      ok: true,
      serverUrl: 'https://bk.example.com',
      code: 'x',
    });
  });
  it('decodes a url carrying a port and a path', () => {
    expect(parsePairLink('bookkeeprr://pair?u=http%3A%2F%2F10.0.0.5%3A8080%2Fbooks&c=x')).toEqual({
      ok: true,
      serverUrl: 'http://10.0.0.5:8080/books',
      code: 'x',
    });
  });
  it('rejects the auth callback path', () => {
    expect(parsePairLink('bookkeeprr://auth/callback?exchange=x')).toEqual({
      ok: false,
      error: 'unexpected deep-link path',
    });
  });
  it('rejects a deeper path that merely starts with pair', () => {
    expect(parsePairLink('bookkeeprr://pairing?u=https%3A%2F%2Fx&c=y')).toEqual({
      ok: false,
      error: 'unexpected deep-link path',
    });
  });
  it('rejects a wrong scheme', () => {
    expect(parsePairLink('https://bk.example.com/pair?u=https%3A%2F%2Fx&c=y')).toEqual({
      ok: false,
      error: 'unexpected scheme',
    });
  });
  it('rejects a missing code', () => {
    expect(parsePairLink('bookkeeprr://pair?u=https%3A%2F%2Fbk.example.com')).toEqual({
      ok: false,
      error: 'missing pairing code',
    });
  });
  it('rejects a missing server url', () => {
    expect(parsePairLink('bookkeeprr://pair?c=abc')).toEqual({
      ok: false,
      error: 'missing server url',
    });
  });
  it('rejects a non-http server url', () => {
    expect(parsePairLink('bookkeeprr://pair?u=ftp%3A%2F%2Fbk.example.com&c=x')).toEqual({
      ok: false,
      error: 'unsupported server url',
    });
  });
  it('rejects junk', () => {
    expect(parsePairLink('just some text')).toEqual({ ok: false, error: 'unexpected scheme' });
  });
  it('rejects an empty string', () => {
    expect(parsePairLink('')).toEqual({ ok: false, error: 'malformed url' });
  });
  it('returns malformed encoding rather than throwing on a lone percent in the url', () => {
    expect(parsePairLink('bookkeeprr://pair?u=%&c=x')).toEqual({
      ok: false,
      error: 'malformed encoding',
    });
  });
  it('returns malformed encoding rather than throwing on an invalid escape in the code', () => {
    expect(parsePairLink('bookkeeprr://pair?u=https%3A%2F%2Fbk.example.com&c=%ZZ')).toEqual({
      ok: false,
      error: 'malformed encoding',
    });
  });
  it('does not let a fragment masquerade as query parameters', () => {
    expect(parsePairLink('bookkeeprr://pair?c=validcode#/x?u=http://evil.com')).toEqual({
      ok: false,
      error: 'missing server url',
    });
  });
  it('still parses valid parameters followed by a trailing fragment', () => {
    expect(
      parsePairLink('bookkeeprr://pair?u=https%3A%2F%2Fbk.example.com&c=abc123#/some/route'),
    ).toEqual({
      ok: true,
      serverUrl: 'https://bk.example.com',
      code: 'abc123',
    });
  });
  it('resolves a repeated u parameter to the first occurrence', () => {
    expect(
      parsePairLink(
        'bookkeeprr://pair?u=https%3A%2F%2Ffirst.example.com&u=https%3A%2F%2Fsecond.example.com&c=abc123',
      ),
    ).toEqual({
      ok: true,
      serverUrl: 'https://first.example.com',
      code: 'abc123',
    });
  });
});
