// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, cleanup } from '@testing-library/react';
import React from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { ReaderManifest } from '@bookkeeprr/types';

vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn() }) }));
vi.mock('@/lib/api-fetch', () => ({
  apiFetch: vi.fn(async () => new Response('{}', { status: 200 })),
}));

import { ReaderShell } from '@/components/reader/ReaderShell';

const manifest = {
  readableKey: 'page:file:1',
  contentType: 'comic',
  reader: 'comics',
  format: 'cbz',
  title: 'Solo Leveling',
  author: 'A',
  seriesId: 1,
  volumeId: 1,
  pageCount: 2,
  volumeLabel: 'Volume 1',
  progress: {
    readableKey: 'page:file:1',
    position: 0,
    locator: null,
    finished: false,
    restartedFromFinish: false,
  },
} as unknown as ReaderManifest;

function mount(): void {
  render(
    <QueryClientProvider client={new QueryClient()}>
      <ReaderShell
        manifest={manifest}
        kind="comics"
        position={0.2}
        save="saved"
        sub="Vol 1"
        rail={<div data-testid="rail-content" />}
        bookmark={null}
        onGoBookmark={() => {}}
        display={() => null}
      >
        {() => <div />}
      </ReaderShell>
    </QueryClientProvider>,
  );
}

afterEach(() => cleanup());

describe('ReaderShell document title', () => {
  beforeEach(() => {
    document.title = 'Library - bookkeeprr';
  });

  it('restores the previous title when nothing else renamed the tab', () => {
    mount();
    expect(document.title).toBe('Solo Leveling · Volume 1 · bookkeeprr');
    cleanup();
    expect(document.title).toBe('Library - bookkeeprr');
  });

  it('leaves a title the destination page set during navigation', () => {
    mount();
    document.title = 'Settings - bookkeeprr';
    cleanup();
    expect(document.title).toBe('Settings - bookkeeprr');
  });
});
