/**
 * Pure helpers for the OAuth consent page (/oauth/authorize). No React, no
 * DOM: safe to import from the server page and the client card alike.
 */

export type AuthorizeQuery = {
  clientId: string;
  redirectUri: string;
  responseType: string;
  codeChallenge: string;
  codeChallengeMethod: string;
  state: string | null;
  scope: string | null;
  resource: string | null;
};

type SearchParams = Record<string, string | string[] | undefined>;

function first(sp: SearchParams, key: string): string | undefined {
  const v = sp[key];
  return Array.isArray(v) ? v[0] : v;
}

/** Reads the RFC 6749 authorize params; missing required -> '', optional -> null. */
export function parseAuthorizeQuery(sp: SearchParams): AuthorizeQuery {
  return {
    clientId: first(sp, 'client_id') ?? '',
    redirectUri: first(sp, 'redirect_uri') ?? '',
    responseType: first(sp, 'response_type') ?? '',
    codeChallenge: first(sp, 'code_challenge') ?? '',
    codeChallengeMethod: first(sp, 'code_challenge_method') ?? '',
    state: first(sp, 'state') ?? null,
    scope: first(sp, 'scope') ?? null,
    resource: first(sp, 'resource') ?? null,
  };
}

/** Snake_case query string for GET /api/oauth/authorize/request (nulls omitted). */
export function toRequestSearch(q: AuthorizeQuery): string {
  const sp = new URLSearchParams({
    client_id: q.clientId,
    redirect_uri: q.redirectUri,
    response_type: q.responseType,
    code_challenge: q.codeChallenge,
    code_challenge_method: q.codeChallengeMethod,
  });
  if (q.state !== null) sp.set('state', q.state);
  if (q.scope !== null) sp.set('scope', q.scope);
  if (q.resource !== null) sp.set('resource', q.resource);
  return sp.toString();
}

/**
 * The redirect_uri with `error` (and `state`) appended. Only used for
 * redirectable errors, where the server has already verified redirect_uri
 * belongs to the client.
 */
export function redirectWithError(q: AuthorizeQuery, error: string): string {
  const url = new URL(q.redirectUri);
  url.searchParams.append('error', error);
  if (q.state !== null) url.searchParams.append('state', q.state);
  return url.toString();
}

/**
 * How to show where the agent will send the user. A plain host is enough for
 * http(s); for custom schemes or host-less URIs the full URI is shown so a
 * look-alike client cannot hide its destination.
 */
export function displayRedirect(redirectUri: string): {
  host: string;
  full: string;
  showFull: boolean;
} {
  try {
    const url = new URL(redirectUri);
    const web = url.protocol === 'http:' || url.protocol === 'https:';
    return { host: url.host, full: redirectUri, showFull: !web || url.host === '' };
  } catch {
    return { host: '', full: redirectUri, showFull: true };
  }
}

const EXPIRY_FORMAT = new Intl.DateTimeFormat('en-GB', {
  weekday: 'short',
  day: 'numeric',
  month: 'short',
  year: 'numeric',
});

/** A short expiry date, e.g. `Mon, 14 Dec 2026`. */
export function formatExpiryDate(date: Date): string {
  return EXPIRY_FORMAT.format(date);
}

const DATE_TIME_FORMAT = new Intl.DateTimeFormat('en-GB', {
  weekday: 'short',
  day: 'numeric',
  month: 'short',
  year: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
});

/** An expiry-style date with the time, e.g. `Mon, 14 Dec 2026, 12:00`. */
export function formatDateTime(date: Date): string {
  return DATE_TIME_FORMAT.format(date);
}

/** The date access ends, e.g. `Mon, 14 Dec 2026`. */
export function expiryLabel(days: 7 | 30 | 90, now: Date): string {
  return formatExpiryDate(new Date(now.getTime() + days * 24 * 60 * 60 * 1000));
}
