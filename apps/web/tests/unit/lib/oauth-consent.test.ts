import { describe, expect, it } from 'vitest';
import {
  displayRedirect,
  expiryLabel,
  parseAuthorizeQuery,
  redirectWithError,
  toRequestSearch,
  type AuthorizeQuery,
} from '@/lib/oauth-consent';

const Q: AuthorizeQuery = {
  clientId: 'cid_abc',
  redirectUri: 'http://127.0.0.1:33418/cb',
  responseType: 'code',
  codeChallenge: 'x'.repeat(43),
  codeChallengeMethod: 'S256',
  state: 'st&ate=1',
  scope: 'read write',
  resource: 'https://books.example/api/mcp',
};

describe('parseAuthorizeQuery', () => {
  it('maps snake_case params and takes the first array value', () => {
    const q = parseAuthorizeQuery({
      client_id: ['cid_1', 'cid_2'],
      redirect_uri: 'https://a/cb',
      response_type: 'code',
      code_challenge: 'abc',
      code_challenge_method: 'S256',
      state: ['s1', 's2'],
      scope: 'read',
      resource: 'https://r',
    });
    expect(q).toEqual({
      clientId: 'cid_1',
      redirectUri: 'https://a/cb',
      responseType: 'code',
      codeChallenge: 'abc',
      codeChallengeMethod: 'S256',
      state: 's1',
      scope: 'read',
      resource: 'https://r',
    });
  });

  it('defaults missing required params to empty strings and optionals to null', () => {
    expect(parseAuthorizeQuery({})).toEqual({
      clientId: '',
      redirectUri: '',
      responseType: '',
      codeChallenge: '',
      codeChallengeMethod: '',
      state: null,
      scope: null,
      resource: null,
    });
  });
});

describe('toRequestSearch', () => {
  it('round-trips through URLSearchParams with snake_case keys', () => {
    const sp = new URLSearchParams(toRequestSearch(Q));
    expect(sp.get('client_id')).toBe(Q.clientId);
    expect(sp.get('redirect_uri')).toBe(Q.redirectUri);
    expect(sp.get('response_type')).toBe('code');
    expect(sp.get('code_challenge')).toBe(Q.codeChallenge);
    expect(sp.get('code_challenge_method')).toBe('S256');
    expect(sp.get('state')).toBe('st&ate=1');
    expect(sp.get('scope')).toBe('read write');
    expect(sp.get('resource')).toBe(Q.resource);
  });

  it('omits null optionals', () => {
    const sp = new URLSearchParams(
      toRequestSearch({ ...Q, state: null, scope: null, resource: null }),
    );
    expect(sp.has('state')).toBe(false);
    expect(sp.has('scope')).toBe(false);
    expect(sp.has('resource')).toBe(false);
  });
});

describe('redirectWithError', () => {
  it('keeps existing query params and appends error + state', () => {
    const url = new URL(
      redirectWithError({ ...Q, redirectUri: 'https://a/cb?x=1' }, 'invalid_scope'),
    );
    expect(url.origin + url.pathname).toBe('https://a/cb');
    expect(url.searchParams.get('x')).toBe('1');
    expect(url.searchParams.get('error')).toBe('invalid_scope');
    expect(url.searchParams.get('state')).toBe('st&ate=1');
  });

  it('omits state when null', () => {
    const url = new URL(redirectWithError({ ...Q, state: null }, 'invalid_request'));
    expect(url.searchParams.has('state')).toBe(false);
  });
});

describe('displayRedirect', () => {
  it('shows the full URI for a custom scheme', () => {
    const d = displayRedirect('cursor://anysphere/cb');
    expect(d.showFull).toBe(true);
    expect(d.full).toBe('cursor://anysphere/cb');
  });

  it('shows just the host for loopback http', () => {
    const d = displayRedirect('http://127.0.0.1:33418/cb');
    expect(d.host).toBe('127.0.0.1:33418');
    expect(d.showFull).toBe(false);
  });

  it('shows the full URI when the host is empty or the URI is unparseable', () => {
    expect(displayRedirect('myapp:/cb').showFull).toBe(true);
    expect(displayRedirect('not a url').showFull).toBe(true);
  });
});

describe('expiryLabel', () => {
  // Inputs are built in local time: the label is formatted in the machine's zone.
  it('formats now + days in en-GB short form', () => {
    expect(expiryLabel(30, new Date(2026, 10, 14, 18))).toBe('Mon, 14 Dec 2026');
  });

  it('handles 7 and 90 days', () => {
    expect(expiryLabel(7, new Date(2026, 10, 14, 12))).toBe('Sat, 21 Nov 2026');
    expect(expiryLabel(90, new Date(2026, 10, 14, 12))).toBe('Fri, 12 Feb 2027');
  });
});
