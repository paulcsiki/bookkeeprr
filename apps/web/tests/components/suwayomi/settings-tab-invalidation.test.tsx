/** @vitest-environment jsdom */
import { describe, expect, it, vi } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { SettingsTab } from '@/app/(app)/library/[id]/tabs/SettingsTab';
import { SUWAYOMI_KEYS, seriesReleasesKey } from '@/components/suwayomi/api';
import { apiFetch } from '@/lib/api-fetch';
import type { SeriesRow, QualityProfileRow } from '@/server/db/schema';

vi.mock('@/lib/api-fetch', () => ({
  apiFetch: vi.fn(async () => new Response(JSON.stringify({ ok: true }), { status: 200 })),
}));
vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn(), warning: vi.fn() } }));
vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh: vi.fn(), push: vi.fn() }) }));
vi.mock('@/components/library/groups/useLibraryGroups', () => ({
  useLibraryGroups: () => ({ groups: [], loading: false }),
}));
vi.mock('@/components/library/groups/GroupPicker', () => ({ GroupPicker: () => null }));
vi.mock('@/app/(app)/library/[id]/tabs/SeriesMembershipControl', () => ({
  SeriesMembershipControl: () => null,
}));

const mockFetch = apiFetch as unknown as ReturnType<typeof vi.fn>;

/** Add an extra search term chip (type + Enter). */
function addTerm(v: string): void {
  const input = screen.getByLabelText('Extra search terms');
  fireEvent.change(input, { target: { value: v } });
  fireEvent.keyDown(input, { key: 'Enter' });
}
const save = (): HTMLElement => screen.getByRole('button', { name: 'Save changes' });

const series = {
  id: 5,
  rootPath: '/media/manga/Berserk',
  monitoring: 'all',
  granularity: 'volume',
  qualityProfileId: 1,
  extraSearchTermsJson: '[]',
  titleEnglish: 'Berserk',
  contentType: 'manga',
} as unknown as SeriesRow;

describe('series Settings tab save', () => {
  it('invalidates the Suwayomi link and releases queries so granularity changes show up', async () => {
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    qc.setQueryData(SUWAYOMI_KEYS.seriesLink(5), { link: null });
    qc.setQueryData(seriesReleasesKey(5), { releases: [] });
    render(
      <QueryClientProvider client={qc}>
        <SettingsTab
          series={series}
          qualityProfiles={[{ id: 1, name: 'Any' } as unknown as QualityProfileRow]}
        />
      </QueryClientProvider>,
    );
    addTerm('berserk');
    fireEvent.click(save());
    await waitFor(() =>
      expect(qc.getQueryState(SUWAYOMI_KEYS.seriesLink(5))!.isInvalidated).toBe(true),
    );
    expect(qc.getQueryState(seriesReleasesKey(5))!.isInvalidated).toBe(true);
  });

  it('a granularity switched elsewhere is not reverted by saving another setting', async () => {
    mockFetch.mockClear();
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const profiles = [{ id: 1, name: 'Any' } as unknown as QualityProfileRow];
    const ui = (s: SeriesRow): React.JSX.Element => (
      <QueryClientProvider client={qc}>
        <SettingsTab series={s} qualityProfiles={profiles} />
      </QueryClientProvider>
    );
    const { rerender } = render(ui(series));
    // The link card switches the series to chapters; router.refresh() hands new props.
    rerender(ui({ ...series, granularity: 'chapter' } as SeriesRow));
    addTerm('berserk');
    fireEvent.click(save());
    await waitFor(() => expect(mockFetch).toHaveBeenCalled());
    const patch = mockFetch.mock.calls.find(
      (c) => (c[1] as RequestInit | undefined)?.method === 'PATCH',
    )!;
    expect(JSON.parse((patch[1] as RequestInit).body as string).granularity).not.toBe('volume');
  });

  it('PATCHes only the fields that were edited', async () => {
    mockFetch.mockClear();
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={qc}>
        <SettingsTab
          series={series}
          qualityProfiles={[{ id: 1, name: 'Any' } as unknown as QualityProfileRow]}
        />
      </QueryClientProvider>,
    );
    addTerm('berserk');
    fireEvent.click(save());
    await waitFor(() => expect(mockFetch).toHaveBeenCalled());
    const patch = mockFetch.mock.calls.find(
      (c) => (c[1] as RequestInit | undefined)?.method === 'PATCH',
    )!;
    expect(JSON.parse((patch[1] as RequestInit).body as string)).toEqual({
      extraSearchTermsJson: '["berserk"]',
    });
  });
});

describe('series Settings tab baseline vs server', () => {
  const profiles = [{ id: 1, name: 'Any' } as unknown as QualityProfileRow];
  const patches = (): Record<string, unknown>[] =>
    mockFetch.mock.calls
      .filter((c) => (c[1] as RequestInit | undefined)?.method === 'PATCH')
      .map((c) => JSON.parse((c[1] as RequestInit).body as string) as Record<string, unknown>);

  function mount(): { rerenderWith: (s: Partial<SeriesRow>) => void } {
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const ui = (s: SeriesRow): React.JSX.Element => (
      <QueryClientProvider client={qc}>
        <SettingsTab series={s} qualityProfiles={profiles} />
      </QueryClientProvider>
    );
    const { rerender } = render(ui(series));
    return { rerenderWith: (s) => rerender(ui({ ...series, ...s } as SeriesRow)) };
  }

  it('an edit typed while a save is in flight stays unsaved', async () => {
    mockFetch.mockClear();
    let release: () => void = () => undefined;
    mockFetch.mockImplementationOnce(
      () =>
        new Promise<Response>((r) => {
          release = () => r(new Response(JSON.stringify({ ok: true }), { status: 200 }));
        }),
    );
    mount();
    addTerm('A');
    fireEvent.click(save());
    await waitFor(() => expect(patches()).toHaveLength(1));
    addTerm('B');
    release();
    await waitFor(() => expect((save() as HTMLButtonElement).disabled).toBe(false));
    fireEvent.click(save());
    await waitFor(() => expect(patches()).toHaveLength(2));
    expect(patches()[0]).toEqual({ extraSearchTermsJson: '["A"]' });
    expect(patches()[1]).toEqual({ extraSearchTermsJson: '["A","B"]' });
  });

  it('after an external switch to chapters, choosing Volume again is a real change', async () => {
    mockFetch.mockClear();
    const { rerenderWith } = mount();
    rerenderWith({ granularity: 'chapter' });
    fireEvent.click(screen.getByRole('radio', { name: 'Volumes' }));
    fireEvent.click(save());
    await waitFor(() => expect(patches()).toHaveLength(1));
    expect(patches()[0]).toEqual({ granularity: 'volume' });
  });

  it('the same holds for other fields that change on the server (monitoring)', async () => {
    mockFetch.mockClear();
    const { rerenderWith } = mount();
    rerenderWith({ monitoring: 'none' } as Partial<SeriesRow>);
    fireEvent.click(screen.getByRole('radio', { name: 'All' }));
    fireEvent.click(save());
    await waitFor(() => expect(patches()).toHaveLength(1));
    expect(patches()[0]).toEqual({ monitoring: 'all' });
  });

  it('a saved value is the new baseline: re-saving unchanged sends nothing', async () => {
    mockFetch.mockClear();
    mount();
    addTerm('A');
    fireEvent.click(save());
    await waitFor(() => expect(patches()).toHaveLength(1));
    // Saved: nothing is unsaved any more, so the save bar goes away.
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Save changes' })).toBeNull());
    expect(patches()).toHaveLength(1);
  });
});
