/**
 * Read a JSON body without throwing: null when the body is empty, not JSON
 * (an HTML error page from a proxy, a plain-text 502) or not an object.
 */
export async function readJson<T extends object>(r: Response): Promise<T | null> {
  const body: unknown = await r.json().catch(() => null);
  return body !== null && typeof body === 'object' ? (body as T) : null;
}

/**
 * Surface the server's error message (JSON `{message}` or `{error}`) when
 * present, falling back to the HTTP status, so action failures aren't silent.
 * A body that is not JSON, or whose message is not text, never reaches the
 * toast: the fallback is used instead.
 */
export async function errorMessage(r: Response, fallback: string): Promise<string> {
  const body = await readJson<{ message?: unknown; error?: unknown }>(r);
  for (const v of [body?.message, body?.error]) {
    if (typeof v === 'string' && v.trim().length > 0) return v;
  }
  return `${fallback} (HTTP ${r.status})`;
}
