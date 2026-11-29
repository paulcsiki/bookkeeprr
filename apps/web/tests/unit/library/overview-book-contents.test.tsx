// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { cleanup, render } from '@testing-library/react';
import React from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { ContentType } from '@bookkeeprr/types';

const apiFetch = vi.fn(
  async (_url: string) => new Response(JSON.stringify({ fileId: null, entries: [] })),
);
vi.mock('@/lib/api-fetch', () => ({ apiFetch: (url: string) => apiFetch(url) }));

import { OverviewTab, showsBookContents } from '@/app/(app)/library/[id]/tabs/OverviewTab';

function renderTab(contentType: ContentType, single: boolean): void {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={qc}>
      <OverviewTab
        seriesId={1}
        contentType={contentType}
        description={null}
        tiles={null}
        single={single}
        audioVolumeId={null}
        format="EPUB"
      />
    </QueryClientProvider>,
  );
}

describe('OverviewTab in-book contents', () => {
  beforeEach(() => apiFetch.mockClear());
  afterEach(() => cleanup());

  it('shows for ebook and light novel series, and for single items of any book type', () => {
    expect(showsBookContents('ebook', false)).toBe(true);
    expect(showsBookContents('light_novel', false)).toBe(true);
    expect(showsBookContents('manga', true)).toBe(true);
    expect(showsBookContents('comic', true)).toBe(true);
  });

  it('is hidden for multi-volume manga/comic series and for audiobooks', () => {
    expect(showsBookContents('manga', false)).toBe(false);
    expect(showsBookContents('comic', false)).toBe(false);
    expect(showsBookContents('audiobook', true)).toBe(false);
    expect(showsBookContents('audiobook', false)).toBe(false);
  });

  it('does not fetch the toc for a multi-volume manga series', () => {
    renderTab('manga', false);
    expect(apiFetch).not.toHaveBeenCalled();
  });

  it('fetches the toc for a single manga item', () => {
    renderTab('manga', true);
    expect(apiFetch).toHaveBeenCalledWith('/api/series/1/toc');
  });
});
