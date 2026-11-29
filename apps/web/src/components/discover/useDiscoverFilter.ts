'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import type { ContentType } from '@bookkeeprr/types';
import {
  PROVIDER_CONTENT_TYPES,
  providerServes,
  type DiscoverProvider,
} from '@/server/discover/providers';
import {
  DISCOVER_KEYS,
  getDiscoverSources,
  type DiscoverSource,
  type SuwayomiDiscoverSource,
} from './api';

export type DiscoverFilter = {
  provider: DiscoverProvider | 'all';
  sourceId: string | null;
  /** True once the stored values have been read (false on the first render). */
  hydrated: boolean;
  setProvider(p: DiscoverProvider | 'all'): void;
  setSourceId(id: string | null): void;
  /** Re-fetches the provider / Suwayomi source list (after a connection error). */
  reloadSources(): void;
  options: {
    providers: DiscoverSource[];
    suwayomiSources: SuwayomiDiscoverSource[];
    /** Suwayomi's connection error, or the source list request's own failure. */
    suwayomiError?: string;
  };
};

function readStored(key: string): string | null {
  try {
    return window.localStorage.getItem(key);
  } catch {
    return null;
  }
}

function writeStored(key: string, value: string | null): void {
  try {
    if (value === null) window.localStorage.removeItem(key);
    else window.localStorage.setItem(key, value);
  } catch {
    // Storage unavailable: the choice just does not persist.
  }
}

const NO_SOURCES: SuwayomiDiscoverSource[] = [];

export function useDiscoverFilter(
  contentType: ContentType | 'all',
  storageKeyPrefix: string,
): DiscoverFilter {
  const providerKey = `${storageKeyPrefix}.provider`;
  const sourceKey = `${storageKeyPrefix}.suwayomiSource`;
  const [rawProvider, setRawProvider] = useState<string>('all');
  const [rawSource, setRawSource] = useState<string | null>(null);
  const [hydrated, setHydrated] = useState(false);

  // Read after mount so server and first client render agree.
  useEffect(() => {
    setRawProvider(readStored(providerKey) ?? 'all');
    setRawSource(readStored(sourceKey));
    setHydrated(true);
  }, [providerKey, sourceKey]);

  const query = useQuery({ queryKey: DISCOVER_KEYS.sources, queryFn: getDiscoverSources });
  const data = query.data;

  const providers = useMemo<DiscoverSource[]>(() => {
    if (!data) return [];
    const list = [...data.sources];
    // Suwayomi is not a metadata provider row; it is offered when the server reports it.
    if (data.suwayomi) {
      list.push({
        id: 'suwayomi',
        label: 'Suwayomi',
        configured: true,
        enabled: true,
        contentTypes: PROVIDER_CONTENT_TYPES.suwayomi,
      });
    }
    return list;
  }, [data]);

  const suwayomiSources = data?.suwayomi?.sources ?? NO_SOURCES;
  const suwayomiError = data?.suwayomi?.error ?? (query.isError ? query.error.message : undefined);

  let provider: DiscoverProvider | 'all' = 'all';
  if (rawProvider !== 'all' && rawProvider in PROVIDER_CONTENT_TYPES) {
    const p = rawProvider as DiscoverProvider;
    // Until the list loads, keep the stored value rather than flash to All.
    const offered = data ? providers.some((o) => o.id === p && o.enabled && o.configured) : true;
    if (offered && providerServes(p, contentType)) provider = p;
  }

  let sourceId = rawSource;
  // Only drop an unknown source on a clean response; an error leaves the list empty.
  if (
    sourceId !== null &&
    data &&
    !suwayomiError &&
    !suwayomiSources.some((s) => s.id === sourceId)
  ) {
    sourceId = null;
  }

  const setProvider = useCallback(
    (p: DiscoverProvider | 'all') => {
      setRawProvider(p);
      writeStored(providerKey, p);
    },
    [providerKey],
  );
  const { refetch } = query;
  const reloadSources = useCallback(() => void refetch(), [refetch]);
  const setSourceId = useCallback(
    (id: string | null) => {
      setRawSource(id);
      writeStored(sourceKey, id);
    },
    [sourceKey],
  );

  return {
    provider,
    sourceId,
    hydrated,
    setProvider,
    setSourceId,
    reloadSources,
    options: { providers, suwayomiSources, suwayomiError },
  };
}
