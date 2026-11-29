import { getSessionByToken } from '@/server/db/sessions';
import { getUser } from '@/server/db/users';
import { readSessionCookie } from '@/server/auth/session-cookie';
import type { OauthClientRow, UserRow } from '@/server/db/schema';
import { mcpResourceUrl } from './public-url';
import { getClientByClientId, type OauthAccess } from './store';

export type AuthorizeParams = {
  clientId: string;
  redirectUri: string;
  responseType: string;
  codeChallenge: string;
  codeChallengeMethod: string;
  state: string | null;
  scope: string | null;
  resource: string | null;
};

export type AuthorizeValidation =
  | { ok: true; client: OauthClientRow; requestedAccess: OauthAccess }
  | { ok: false; redirectable: false; error: 'invalid_client' | 'invalid_redirect_uri' }
  | {
      ok: false;
      redirectable: true;
      error: 'invalid_request' | 'unsupported_response_type' | 'invalid_scope' | 'invalid_target';
      description: string;
    };

const SUPPORTED_SCOPES = new Set(['read', 'write']);

function registeredUris(client: OauthClientRow): string[] {
  try {
    const v: unknown = JSON.parse(client.redirectUrisJson);
    return Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : [];
  } catch {
    return [];
  }
}

export async function validateAuthorizeParams(
  p: AuthorizeParams,
  origin: string,
): Promise<AuthorizeValidation> {
  const client = await getClientByClientId(p.clientId);
  if (client === null || client.isManual) {
    return { ok: false, redirectable: false, error: 'invalid_client' };
  }
  if (!registeredUris(client).includes(p.redirectUri)) {
    return { ok: false, redirectable: false, error: 'invalid_redirect_uri' };
  }
  const bad = (
    error: 'invalid_request' | 'unsupported_response_type' | 'invalid_scope' | 'invalid_target',
    description: string,
  ): AuthorizeValidation => ({ ok: false, redirectable: true, error, description });

  if (p.responseType !== 'code') {
    return bad('unsupported_response_type', 'response_type must be "code"');
  }
  if (p.codeChallengeMethod !== 'S256') {
    return bad('invalid_request', 'code_challenge_method must be S256');
  }
  if (p.codeChallenge.length < 43 || p.codeChallenge.length > 128) {
    return bad('invalid_request', 'code_challenge must be 43-128 characters');
  }
  if (p.resource !== null && p.resource !== mcpResourceUrl(origin)) {
    return bad('invalid_target', 'resource does not match this server');
  }
  const tokens = (p.scope ?? '').split(/\s+/).filter((t) => t !== '');
  if (!tokens.every((t) => SUPPORTED_SCOPES.has(t))) {
    return bad('invalid_scope', 'Supported scopes are "read" and "write"');
  }
  const requestedAccess: OauthAccess =
    tokens.length === 1 && tokens[0] === 'read' ? 'read' : 'full';
  return { ok: true, client, requestedAccess };
}

/** Appends query params to the redirect URI, dropping nulls. */
export function buildRedirect(redirectUri: string, params: Record<string, string | null>): string {
  const url = new URL(redirectUri);
  for (const [k, v] of Object.entries(params)) {
    if (v !== null) url.searchParams.append(k, v);
  }
  return url.toString();
}

/** Cookie-session-only user lookup (no bearer, no API key, no agent context). */
export async function requireCookieUser(req: Request): Promise<UserRow | null> {
  const token = readSessionCookie(req);
  if (token === null) return null;
  const session = await getSessionByToken(token);
  if (session === null || session.expiresAt <= new Date()) return null;
  const user = await getUser(session.userId);
  if (user === null || user.disabled) return null;
  return user;
}
