import type { ContentType } from '@/server/content-type';
import { redactSecrets } from '@/server/util/redact-secrets';

/**
 * One metadata provider that failed (threw, errored or timed out) while
 * serving a Discover search or browse request. The other providers' results
 * are still returned; clients show a non-blocking notice naming `provider`.
 */
export type DiscoverProviderError = {
  /** Provider id, e.g. `anilist`, `mal`, `mangadex`, `comicvine`, `openlibrary`,
   *  `googlebooks`, `audnex`, `itunes`, `novelupdates`, `nyt`, `librivox`. */
  provider: string;
  /** The content type the provider was serving, when known. */
  contentType: ContentType | null;
  message: string;
};

export { redactSecrets };

export function providerErrorMessage(err: unknown): string {
  const raw = err instanceof Error ? err.message : String(err);
  return redactSecrets(raw);
}

/** Redacts every value of a legacy `{ key: message }` error map. */
export function redactErrorMap(errors: Record<string, string>): Record<string, string> {
  return Object.fromEntries(
    Object.entries(errors).map(([k, v]) => [k, providerErrorMessage(v)] as const),
  );
}

/** Collects provider failures for one request, one entry per provider + type. */
export class ProviderErrorCollector {
  private readonly entries: DiscoverProviderError[] = [];

  add(provider: string, contentType: ContentType | null, err: unknown): void {
    if (this.entries.some((e) => e.provider === provider && e.contentType === contentType)) return;
    this.entries.push({ provider, contentType, message: providerErrorMessage(err) });
  }

  list(): DiscoverProviderError[] {
    return [...this.entries];
  }
}
