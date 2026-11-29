import { createHash, timingSafeEqual } from 'node:crypto';
import { apiKeySetting, isApiKeyEnabled } from '@/server/db/settings/api-key';

export type ValidateApiKeyResult = 'ok-key-set' | 'ok-no-key-set' | 'unauthorized';

function digest(v: string): Buffer {
  return createHash('sha256').update(v, 'utf8').digest();
}

/**
 * True when `provided` is exactly the stored system key. Compares fixed-length
 * SHA-256 digests with timingSafeEqual, so the check leaks neither the key
 * nor its length. A missing or empty value never matches.
 */
export function apiKeyMatches(provided: string | null, key: string): boolean {
  if (provided === null || provided.length === 0 || key.length === 0) return false;
  return timingSafeEqual(digest(provided), digest(key));
}

export async function validateApiKey(req: Request): Promise<ValidateApiKeyResult> {
  const cfg = await apiKeySetting.get();
  if (!isApiKeyEnabled(cfg)) return 'ok-no-key-set';
  if (apiKeyMatches(req.headers.get('x-api-key'), cfg.key ?? '')) return 'ok-key-set';
  return 'unauthorized';
}

export function readarrError(status: number, message: string, description?: string): Response {
  const body = description ? { message, description } : { message };
  return Response.json(body, { status });
}
