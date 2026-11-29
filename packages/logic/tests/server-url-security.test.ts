import { describe, expect, it } from 'vitest';
import {
  INVALID_SERVER_URL_MESSAGE,
  PUBLIC_HTTP_MESSAGE,
  classifyServerUrl,
  hostOfUrl,
  isHomeNetworkHost,
  serverUrlRefusal,
} from '../src/server-url-security';

describe('isHomeNetworkHost: IPv4 ranges and their boundaries', () => {
  it.each([
    ['10.0.0.0', true],
    ['10.255.255.255', true],
    ['9.255.255.255', false],
    ['11.0.0.0', false],
    ['172.16.0.0', true],
    ['172.31.255.255', true],
    ['172.15.255.255', false],
    ['172.32.0.0', false],
    ['192.168.0.0', true],
    ['192.168.255.255', true],
    ['192.167.255.255', false],
    ['192.169.0.0', false],
    ['127.0.0.1', true],
    ['127.255.255.255', true],
    ['128.0.0.0', false],
    ['126.255.255.255', false],
    ['169.254.0.0', true],
    ['169.254.255.255', true],
    ['169.253.255.255', false],
    ['169.255.0.0', false],
    ['100.64.0.0', true],
    ['100.127.255.255', true],
    ['100.63.255.255', false],
    ['100.128.0.0', false],
    ['8.8.8.8', false],
    ['1.1.1.1', false],
    ['0.0.0.0', false],
    ['255.255.255.255', false],
  ])('%s -> %s', (host, ok) => {
    expect(isHomeNetworkHost(host)).toBe(ok);
  });

  it.each([
    // Non-canonical forms are not read as addresses (the platform may parse
    // them as octal or hex): fail safe and refuse.
    '010.0.0.1',
    '192.168.1.01',
    '0x0a.0.0.1',
    '10.1',
    '167772161',
    '10.0.0.256',
    '10.0.0.1.5',
    '10..0.1',
    '-10.0.0.1',
  ])('non-canonical %s is refused', (host) => {
    expect(isHomeNetworkHost(host)).toBe(false);
  });
});

describe('isHomeNetworkHost: IPv6', () => {
  it.each([
    ['::1', true],
    ['[::1]', true],
    ['0:0:0:0:0:0:0:1', true],
    ['fc00::', true],
    ['fdff:ffff:ffff:ffff:ffff:ffff:ffff:ffff', true],
    ['fd7a:115c:a1e0::1234', true],
    ['[fd7a:115c:a1e0:ab12:4843:cd96:6258:b240]', true],
    ['fbff::1', false],
    ['fe00::1', false],
    ['fe80::1', true],
    ['febf:ffff::1', true],
    ['fec0::1', false],
    ['fe7f::1', false],
    ['[fe80::1%25en0]', true],
    ['fe80::1%en0', true],
    ['::', false],
    ['::2', false],
    ['2001:db8::1', false],
    ['[2606:4700::1111]', false],
    // IPv4-mapped is not in the list: refused.
    ['::ffff:192.168.1.1', false],
    ['not:an:ipv6:::', false],
    ['fd00::1::2', false],
    ['fd00:1:2:3:4:5:6:7:8', false],
  ])('%s -> %s', (host, ok) => {
    expect(isHomeNetworkHost(host)).toBe(ok);
  });
});

describe('isHomeNetworkHost: names', () => {
  it.each([
    ['localhost', true],
    ['LOCALHOST', true],
    ['localhost.', true],
    ['nas.local', true],
    ['NAS.Local', true],
    ['nas.local.', true],
    ['nas.lan', true],
    ['box.home.arpa', true],
    ['bookkeeprr.internal', true],
    ['bookkeeprr.tail1234.ts.net', true],
    ['ts.net', false],
    ['.local', false],
    ['evil.local.com', false],
    ['nas.local.example.com', false],
    ['bookkeeprr.example.com', false],
    ['xts.net', false],
    ['home.arpa', false],
    ['', false],
    // Characters a URL parser would rewrite or reject never pass.
    ['evil.com\\.local', false],
    ['evil.com;.local', false],
    ['evil.com .local', false],
    ['nas%2elocal', false],
    ['näs.local', false],
    ['nas..local', false],
  ])('%s -> %s', (host, ok) => {
    expect(isHomeNetworkHost(host)).toBe(ok);
  });
});

describe('isHomeNetworkHost: single-label names', () => {
  it.each([
    // No dot: only local DNS or a search domain can resolve these.
    ['nas', true],
    ['NAS', true],
    ['my-nas', true],
    ['unraid', true],
    ['rtorrent', true],
    ['my_nas', true],
    ['local', true],
    ['nas.', true],
    // Numeric single labels are IPv4 in another notation, not names.
    ['167772161', false],
    ['0x0a000001', false],
    ['0x', false],
    ['-nas', false],
  ])('%s -> %s', (host, ok) => {
    expect(isHomeNetworkHost(host)).toBe(ok);
  });
});

describe('hostOfUrl', () => {
  it.each([
    ['http://192.168.1.5:8787', '192.168.1.5'],
    ['http://[fd7a::1]:8787/', '[fd7a::1]'],
    ['HTTP://Box.LAN', 'box.lan'],
    ['http://h?x=1', 'h'],
    ['http://h#frag', 'h'],
    ['http://nas:8787', 'nas'],
    ['http://nas.local./x', 'nas.local.'],
    ['nope', null],
    ['http://', null],
    // Refused, not parsed: anything a platform URL parser would rewrite.
    ['http://user:pw@nas.local:8787/x', null],
    ['http://evil.com\\.local', null],
    ['http://evil.com\\@192.168.1.5', null],
    ['http:///evil.com', null],
    ['http://evil.com\t.local', null],
    ['http://nas%2elocal', null],
    ['http://nas:', null],
    ['http://nas:87a', null],
    ['http://nas:65536', null],
    ['http://nas:0', null],
    ['http://nas:00000', null],
    ['http://[fe80::1]x:80', null],
  ])('%s -> %s', (url, host) => {
    expect(hostOfUrl(url)).toBe(host);
  });
});

describe('classifyServerUrl', () => {
  it.each([
    ['https://bookkeeprr.example.com', 'https'],
    ['HTTPS://8.8.8.8', 'https'],
    ['http://192.168.1.5:8787', 'home-http'],
    ['http://100.101.102.103:8787', 'home-http'],
    ['http://bookkeeprr.tail1234.ts.net:8787', 'home-http'],
    ['http://nas.local:8787', 'home-http'],
    ['http://[fe80::1%25en0]:8787', 'home-http'],
    ['http://nas:8787', 'home-http'],
    ['http://unraid', 'home-http'],
    ['http://8.8.8.8:8787', 'public-http'],
    ['http://bookkeeprr.example.com', 'public-http'],
    // A public name that resolves to a private IP still counts as public:
    // the rule is by literal host, never DNS.
    ['http://10.0.0.1.nip.io', 'public-http'],
    // Userinfo is refused outright, so it cannot smuggle a host past the check.
    ['http://192.168.1.5@evil.example.com', 'invalid'],
    ['http://evil.example.com@192.168.1.5', 'invalid'],
    // OkHttp and WHATWG read a backslash as `/`: these would connect to evil.example.com.
    ['http://evil.example.com\\.local', 'invalid'],
    ['http://evil.example.com\\@192.168.1.5', 'invalid'],
    ['https://evil.example.com\\.local', 'invalid'],
    ['http://evil.com;.local', 'invalid'],
    ['http://evil.com%2f.local', 'invalid'],
    ['http://ev%69l.local', 'invalid'],
    ['http://evil.com .local', 'invalid'],
    ['http://evil.com\n.local', 'invalid'],
    ['http:///evil.example.com', 'invalid'],
    ['http://n\u00e4s.local', 'invalid'],
    ['ftp://nas.local', 'invalid'],
    ['nas.local', 'invalid'],
    ['', 'invalid'],
  ])('%s -> %s', (url, kind) => {
    expect(classifyServerUrl(url)).toBe(kind);
  });

  it('refuses every hostile form through serverUrlRefusal', () => {
    for (const url of [
      'http://evil.example.com\\.local',
      'http://192.168.1.5@evil.example.com',
      'http:///evil.example.com',
      'http://evil.com;.local',
    ]) {
      expect(serverUrlRefusal(url)).toBe(INVALID_SERVER_URL_MESSAGE);
    }
    expect(serverUrlRefusal('http://8.8.8.8')).toBe(PUBLIC_HTTP_MESSAGE);
    expect(serverUrlRefusal('http://nas:8787')).toBeNull();
    expect(serverUrlRefusal('https://bookkeeprr.example.com')).toBeNull();
  });

  // Every URL the classifier accepts must have the host a real URL parser
  // (WHATWG, as in browsers) connects to: raw authority == parsed host.
  it.each([
    'https://bookkeeprr.example.com',
    'http://192.168.1.5:8787',
    'http://NAS:8787/x',
    'http://nas.local.:8787',
    'http://bookkeeprr.tail1234.ts.net:8787',
    'http://[fd7a:115c:a1e0::1]:8787',
    'http://my_nas:8787',
    'http://localhost',
  ])('%s: accepted host matches the URL parser', (url) => {
    expect(['https', 'home-http']).toContain(classifyServerUrl(url));
    expect(hostOfUrl(url)).toBe(new URL(url).hostname);
  });

  it.each([
    'http://evil.example.com\\.local',
    'http://evil.example.com\\@192.168.1.5',
    'http://192.168.1.5@evil.example.com',
    'http:///evil.example.com',
    'http://evil.com\t.local',
    'http://ev%69l.local',
  ])('%s: the URL parser would rewrite it, so it is refused', (url) => {
    // The parser really does land somewhere other than the raw authority...
    expect(new URL(url).hostname).not.toBe(/^[a-z]+:\/\/([^/?#]*)/i.exec(url)?.[1]);
    // ...and the classifier does not hand out a home or https verdict.
    expect(classifyServerUrl(url)).toBe('invalid');
  });

  it('has the agreed copy', () => {
    expect(PUBLIC_HTTP_MESSAGE).toBe('Use https for servers outside your home network');
  });
});
