import { describe, it, expect } from 'vitest';
import { normalizeServerUrl, buildPairLink } from '../src/pair-link';

describe('normalizeServerUrl', () => {
  it('keeps a plain https origin', () => {
    expect(normalizeServerUrl('https://bk.example.com')).toBe('https://bk.example.com');
  });
  it('trims whitespace and one trailing slash', () => {
    expect(normalizeServerUrl('  https://bk.example.com/  ')).toBe('https://bk.example.com');
  });
  it('keeps a port and a sub-path', () => {
    expect(normalizeServerUrl('http://10.0.0.5:8080/books')).toBe('http://10.0.0.5:8080/books');
  });
  it('rejects a non-http scheme', () => {
    expect(normalizeServerUrl('ftp://bk.example.com')).toBeNull();
  });
  it('rejects junk', () => {
    expect(normalizeServerUrl('not a url')).toBeNull();
  });
  it('rejects an empty string', () => {
    expect(normalizeServerUrl('   ')).toBeNull();
  });
  // React Native's URL accepts almost anything, so the shape check must not
  // lean on the URL constructor throwing.
  it('rejects a scheme with no host', () => {
    expect(normalizeServerUrl('http://')).toBeNull();
  });
  it('rejects a host with whitespace in it', () => {
    expect(normalizeServerUrl('https://bk example.com')).toBeNull();
  });
  it('rejects a bare host with no scheme', () => {
    expect(normalizeServerUrl('bk.example.com')).toBeNull();
  });
  // Pin the rejected shapes the mobile URL field relies on.
  it.each(['http://', 'https:// x', 'ftp://a', 'localhost:3000', 'http:host'])(
    'rejects %j',
    (raw) => {
      expect(normalizeServerUrl(raw)).toBeNull();
    },
  );
});

describe('buildPairLink', () => {
  it('encodes the server url and the code', () => {
    expect(buildPairLink('https://bk.example.com', 'abc_123')).toBe(
      'bookkeeprr://pair?u=https%3A%2F%2Fbk.example.com&c=abc_123',
    );
  });
  it('encodes a url carrying a port and path', () => {
    expect(buildPairLink('http://10.0.0.5:8080/books', 'x')).toBe(
      'bookkeeprr://pair?u=http%3A%2F%2F10.0.0.5%3A8080%2Fbooks&c=x',
    );
  });
});
