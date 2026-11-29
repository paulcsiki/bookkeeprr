import { verifyPkceS256 } from './crypto';
import {
  consumeAuthCode,
  createGrant,
  getClientByClientId,
  issueTokenPair,
  rotateRefreshToken,
  type OauthAccess,
} from './store';

export interface TokenResult {
  status: number;
  body: Record<string, unknown>;
}

function err(status: number, error: string, description: string): TokenResult {
  return { status, body: { error, error_description: description } };
}

const scopeFor = (access: OauthAccess): string => (access === 'full' ? 'read write' : 'read');

function success(
  access: OauthAccess,
  pair: { accessToken: string; refreshToken: string; accessExpiresAt: Date },
  now: Date,
): TokenResult {
  return {
    status: 200,
    body: {
      access_token: pair.accessToken,
      token_type: 'Bearer',
      expires_in: Math.max(0, Math.floor((pair.accessExpiresAt.getTime() - now.getTime()) / 1000)),
      refresh_token: pair.refreshToken,
      scope: scopeFor(access),
    },
  };
}

/**
 * OAuth token endpoint logic (authorization_code and refresh_token grants).
 * Unauthenticated by design: validating the code/refresh token IS the gate.
 * `origin` is accepted for parity with the other OAuth handlers.
 */
export async function handleTokenRequest(
  form: URLSearchParams,
  _origin: string,
): Promise<TokenResult> {
  const grantType = form.get('grant_type');
  if (grantType === null || grantType === '') {
    return err(400, 'invalid_request', 'grant_type is required');
  }
  if (grantType !== 'authorization_code' && grantType !== 'refresh_token') {
    return err(400, 'unsupported_grant_type', 'Unsupported grant_type');
  }
  const clientIdParam = form.get('client_id');
  if (!clientIdParam) return err(400, 'invalid_request', 'client_id is required');
  const client = await getClientByClientId(clientIdParam);
  if (client === null) return err(401, 'invalid_client', 'Unknown client');
  const now = new Date();

  if (grantType === 'authorization_code') {
    const code = form.get('code');
    const redirectUri = form.get('redirect_uri');
    const verifier = form.get('code_verifier');
    if (!code || !redirectUri || !verifier) {
      return err(400, 'invalid_request', 'code, redirect_uri and code_verifier are required');
    }
    const row = await consumeAuthCode(code, now);
    if (row === null) return err(400, 'invalid_grant', 'Invalid or expired authorization code');
    // The code is burned from here on, whatever the outcome.
    if (row.clientId !== client.id) {
      return err(401, 'invalid_client', 'Code was not issued to this client');
    }
    if (row.redirectUri !== redirectUri) {
      return err(400, 'invalid_grant', 'redirect_uri does not match');
    }
    if (!verifyPkceS256(verifier, row.codeChallenge)) {
      return err(400, 'invalid_grant', 'PKCE verification failed');
    }
    const resource = form.get('resource');
    if (row.resource !== null && resource !== null && resource !== row.resource) {
      return err(400, 'invalid_grant', 'resource does not match');
    }
    const grant = await createGrant({
      userId: row.userId,
      clientId: row.clientId,
      access: row.access as OauthAccess,
      days: row.days as 7 | 30 | 90,
      now,
    });
    return success(grant.access as OauthAccess, await issueTokenPair(grant, now), now);
  }

  const refreshToken = form.get('refresh_token');
  if (!refreshToken) return err(400, 'invalid_request', 'refresh_token is required');
  const result = await rotateRefreshToken(refreshToken, now, client.id);
  if (result.kind === 'invalid') return err(400, 'invalid_grant', 'Invalid refresh token');
  if (result.kind === 'wrong_client') {
    return err(401, 'invalid_client', 'Refresh token was not issued to this client');
  }
  if (result.kind === 'reuse_revoked') {
    return err(400, 'invalid_grant', 'Refresh token reuse detected; grant revoked');
  }
  return success(result.grant.access as OauthAccess, result, now);
}
