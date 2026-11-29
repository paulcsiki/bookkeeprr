import { apiFetch } from '@/lib/api-fetch';

/**
 * JSON request for the metadata source settings: throws the server's `error`
 * message (or `HTTP <status>`) when the response is not ok.
 */
export async function sendJson(url: string, method: 'PUT' | 'POST', body: unknown): Promise<void> {
  const r = await apiFetch(url, {
    method,
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });
  if (!r.ok) {
    const b = await r.json().catch(() => ({}));
    throw new Error((b as { error?: string }).error ?? `HTTP ${r.status}`);
  }
}
