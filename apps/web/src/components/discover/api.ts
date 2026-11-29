import { apiFetch } from '@/lib/api-fetch';
import type { DiscoverSource, SuwayomiDiscoverSource } from '@/app/api/discover/sources/route';

export type { DiscoverSource, SuwayomiDiscoverSource };

export type DiscoverSourcesResponse = {
  sources: DiscoverSource[];
  suwayomi?: { sources: SuwayomiDiscoverSource[]; error?: string };
};

export const DISCOVER_KEYS = { sources: ['discover-sources'] as const };

export async function getDiscoverSources(): Promise<DiscoverSourcesResponse> {
  const res = await apiFetch('/api/discover/sources');
  if (!res.ok) throw new Error(`Failed to load discover sources (${res.status})`);
  return (await res.json()) as DiscoverSourcesResponse;
}
