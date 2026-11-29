import { ApiError } from '@/api/client';

/**
 * The server's own wording for a rejected request (a 400/409/422 body's
 * `error` or `message`, e.g. "host: host must not contain credentials (use the
 * username/password fields instead)"), else `fallback`. Auth and server errors
 * keep the fallback: their bodies are not written for people.
 */
export function apiErrorMessage(err: unknown, fallback: string): string {
  if (err instanceof ApiError && (err.status === 400 || err.status === 409 || err.status === 422)) {
    const body = err.body as { error?: unknown; message?: unknown } | null;
    if (body && typeof body.error === 'string' && body.error !== '') return body.error;
    if (body && typeof body.message === 'string' && body.message !== '') return body.message;
  }
  return fallback;
}
