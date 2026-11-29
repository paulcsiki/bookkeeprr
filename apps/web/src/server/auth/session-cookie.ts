import type { NextResponse } from 'next/server';

const COOKIE_NAME = 'bookkeeprr_session';
const COOKIE_MAX_AGE_SECONDS = 30 * 24 * 60 * 60; // 30 days

function isSecureRequest(req: Request): boolean {
  if (req.url.startsWith('https://')) return true;
  const xfp = req.headers.get('x-forwarded-proto');
  return xfp === 'https';
}

function serializeCookie(opts: {
  name: string;
  value: string;
  /** Omitted => a browser-session cookie (no Max-Age; dropped when the browser closes). */
  maxAge?: number;
  secure: boolean;
}): string {
  // Hand-rolled serializer to guarantee canonical casing (`SameSite=Lax`, `HttpOnly`).
  // Next's res.cookies.set lowercases the SameSite value, which downstream code and tests
  // may inspect via string match.
  const parts = [`${opts.name}=${opts.value}`, 'Path=/'];
  if (opts.maxAge !== undefined) parts.push(`Max-Age=${opts.maxAge}`);
  parts.push('HttpOnly', 'SameSite=Lax');
  if (opts.secure) parts.push('Secure');
  return parts.join('; ');
}

export type SetSessionCookieOpts = {
  /**
   * "Keep me signed in". True (the default) sets the 30-day persistent cookie;
   * false sets a browser-session cookie without Max-Age. The server-side
   * session lifetime is the same either way.
   */
  remember?: boolean;
};

export function setSessionCookie(
  res: NextResponse,
  token: string,
  req: Request,
  opts: SetSessionCookieOpts = {},
): void {
  res.headers.append('set-cookie', buildSessionCookie(token, req, opts));
}

/**
 * The Set-Cookie value for a session cookie: every sign-in path (password,
 * OIDC, forward-auth) uses it, so all get `Secure` on HTTPS and honour
 * "Keep me signed in".
 */
export function buildSessionCookie(
  token: string,
  req: Request,
  opts: SetSessionCookieOpts = {},
): string {
  const remember = opts.remember ?? true;
  return serializeCookie({
    name: COOKIE_NAME,
    value: token,
    ...(remember ? { maxAge: COOKIE_MAX_AGE_SECONDS } : {}),
    secure: isSecureRequest(req),
  });
}

/** Set-Cookie value that re-issues a remembered session cookie with a fresh 30-day Max-Age. */
export function buildRenewedSessionCookie(token: string, req: Request): string {
  return serializeCookie({
    name: COOKIE_NAME,
    value: token,
    maxAge: COOKIE_MAX_AGE_SECONDS,
    secure: isSecureRequest(req),
  });
}

export function clearSessionCookie(res: NextResponse): void {
  res.headers.append(
    'set-cookie',
    serializeCookie({
      name: COOKIE_NAME,
      value: '',
      maxAge: 0,
      secure: false,
    }),
  );
}

export function readSessionCookie(req: Request): string | null {
  const cookieHeader = req.headers.get('cookie');
  if (cookieHeader === null) return null;
  const parts = cookieHeader.split(';').map((s) => s.trim());
  for (const part of parts) {
    if (part.startsWith(`${COOKIE_NAME}=`)) {
      return part.slice(COOKIE_NAME.length + 1);
    }
  }
  return null;
}
