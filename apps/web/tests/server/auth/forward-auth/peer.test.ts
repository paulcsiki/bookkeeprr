import { afterEach, describe, it, expect } from 'vitest';
import {
  extractPeerIp,
  extractClientIp,
  PEER_HEADER,
  trustedProxyList,
} from '@/server/auth/forward-auth/peer';

function mkReq(headers: Record<string, string>): Request {
  return new Request('http://localhost/', { headers });
}

afterEach(() => {
  delete process.env.BOOKKEEPRR_DEV_PEER_FROM_XFF;
  delete process.env.BOOKKEEPRR_TRUSTED_PROXIES;
});

describe('extractPeerIp', () => {
  it('reads the internal peer header set by the server wrapper', () => {
    expect(extractPeerIp(mkReq({ [PEER_HEADER]: '10.0.0.1' }))).toBe('10.0.0.1');
  });

  it('unwraps IPv4-mapped IPv6 addresses', () => {
    expect(extractPeerIp(mkReq({ [PEER_HEADER]: '::ffff:10.0.0.1' }))).toBe('10.0.0.1');
  });

  it('ignores X-Forwarded-For entirely', () => {
    expect(extractPeerIp(mkReq({ 'x-forwarded-for': '1.2.3.4, 10.0.0.1' }))).toBe(null);
  });

  it('ignores the peer header when the server was not started through the wrapper', () => {
    delete process.env.BOOKKEEPRR_PEER_STAMPED;
    try {
      expect(extractPeerIp(mkReq({ [PEER_HEADER]: '10.0.0.1' }))).toBe(null);
    } finally {
      process.env.BOOKKEEPRR_PEER_STAMPED = '1';
    }
  });

  it('returns null without the peer header', () => {
    expect(extractPeerIp(mkReq({}))).toBe(null);
  });

  it('dev override falls back to the rightmost X-Forwarded-For entry outside production', () => {
    process.env.BOOKKEEPRR_DEV_PEER_FROM_XFF = '1';
    expect(extractPeerIp(mkReq({ 'x-forwarded-for': '1.2.3.4, 10.0.0.1' }))).toBe('10.0.0.1');
  });
});

describe('extractClientIp', () => {
  const trusted = ['10.0.0.0/8'];

  it('is the peer when the peer is not a trusted proxy (X-Forwarded-For ignored)', () => {
    expect(
      extractClientIp(
        mkReq({ [PEER_HEADER]: '203.0.113.9', 'x-forwarded-for': '10.0.0.5, 198.51.100.1' }),
        trusted,
      ),
    ).toBe('203.0.113.9');
  });

  it('behind a trusted proxy, takes the rightmost untrusted X-Forwarded-For entry', () => {
    expect(
      extractClientIp(
        mkReq({
          [PEER_HEADER]: '10.0.0.2',
          'x-forwarded-for': '6.6.6.6, 198.51.100.7, 10.0.0.3',
        }),
        trusted,
      ),
    ).toBe('198.51.100.7');
  });

  it('behind a trusted proxy without X-Forwarded-For, is the peer', () => {
    expect(extractClientIp(mkReq({ [PEER_HEADER]: '10.0.0.2' }), trusted)).toBe('10.0.0.2');
  });

  it('skips unparseable entries rather than returning them', () => {
    expect(
      extractClientIp(mkReq({ [PEER_HEADER]: '10.0.0.2', 'x-forwarded-for': 'garbage' }), trusted),
    ).toBe('10.0.0.2');
  });

  it('honours BOOKKEEPRR_TRUSTED_PROXIES for client-IP resolution', () => {
    process.env.BOOKKEEPRR_TRUSTED_PROXIES = '172.16.0.0/12';
    expect(
      extractClientIp(
        mkReq({ [PEER_HEADER]: '172.18.0.4', 'x-forwarded-for': '198.51.100.7' }),
        [],
      ),
    ).toBe('198.51.100.7');
  });

  it('accepts a bare IP in BOOKKEEPRR_TRUSTED_PROXIES as a single-host range', () => {
    process.env.BOOKKEEPRR_TRUSTED_PROXIES = '172.17.0.1, fd00::1';
    expect(trustedProxyList([])).toEqual(['172.17.0.1/32', 'fd00::1/128']);
    expect(
      extractClientIp(
        mkReq({ [PEER_HEADER]: '172.17.0.1', 'x-forwarded-for': '198.51.100.7' }),
        [],
      ),
    ).toBe('198.51.100.7');
  });

  it('drops an unparseable BOOKKEEPRR_TRUSTED_PROXIES entry', () => {
    process.env.BOOKKEEPRR_TRUSTED_PROXIES = 'not-an-ip,10.0.0.0/8';
    expect(trustedProxyList([])).toEqual(['10.0.0.0/8']);
  });

  it('is null without a peer', () => {
    expect(extractClientIp(mkReq({ 'x-forwarded-for': '1.2.3.4' }), trusted)).toBe(null);
  });
});
