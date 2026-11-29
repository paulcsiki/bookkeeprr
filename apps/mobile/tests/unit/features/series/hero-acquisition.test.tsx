import { fireEvent, render, screen, within } from '@testing-library/react-native';
import { ThemeProvider } from '@/theme/ThemeProvider';
import { Hero } from '@/features/series/Hero';
import type { SeriesDetail } from '@/api/schemas';

jest.mock('@/components/Cover', () => ({ Cover: () => null }));

const base = (ct: string) =>
  ({
    id: 7,
    title: 'Vinland Saga',
    contentType: ct,
    coverUrl: null,
    volumesList: [],
  }) as unknown as SeriesDetail;

async function renderHero(
  counts: { owned: number; total: number; inFlight: number } | undefined,
  ct = 'manga',
  onOpenActivity = jest.fn(),
  granularity = 'volume',
) {
  await render(
    <ThemeProvider>
      <Hero
        s={{ ...base(ct), granularity } as SeriesDetail}
        single={false}
        hold={{ owned: 1, total: 4, missing: 0, nothing: false }}
        cta={null}
        hydrating={false}
        onRead={jest.fn()}
        onFind={jest.fn()}
        onDownload={jest.fn()}
        acquisition={counts}
        onOpenActivity={onOpenActivity}
      />
    </ThemeProvider>,
  );
  return onOpenActivity;
}

const flat = (node: unknown): string => {
  if (node == null || typeof node === 'boolean') return '';
  if (typeof node === 'string' || typeof node === 'number') return String(node);
  if (Array.isArray(node)) return node.map(flat).join('');
  return flat((node as { props?: { children?: unknown } }).props?.children);
};

it('shows one holdings chip, "{owned} of {total} {noun} on disk"', async () => {
  await renderHero({ owned: 3, total: 12, inFlight: 0 });
  expect(flat(screen.getByTestId('series-acq-count'))).toBe('1 of 4 volumes on disk');
  // No second count line under the chips.
  expect(screen.getAllByText(/on disk$/)).toHaveLength(1);
  expect(screen.queryByTestId('series-acq-downloading')).toBeNull();
});

it('uses issues for comics', async () => {
  await renderHero({ owned: 1, total: 5, inFlight: 0 }, 'comic');
  expect(flat(screen.getByTestId('series-acq-count'))).toBe('1 of 4 issues on disk');
});

it('uses chapters for a chapter-granularity series', async () => {
  await renderHero({ owned: 1, total: 5, inFlight: 0 }, 'manga', jest.fn(), 'chapter');
  expect(flat(screen.getByTestId('series-acq-count'))).toBe('1 of 4 chapters on disk');
});

it('links in-flight downloads to Activity from inside the chip row', async () => {
  const open = await renderHero({ owned: 3, total: 12, inFlight: 2 });
  const link = screen.getByTestId('series-acq-downloading');
  expect(flat(link)).toBe('2 downloading · View in Activity');
  expect(link.props.accessibilityRole).toBe('link');
  // Lives inside the wrapping chip row (series-chips), as on web.
  expect(within(screen.getByTestId('series-chips')).getByTestId('series-acq-downloading')).toBe(
    link,
  );
  await fireEvent.press(link);
  expect(open).toHaveBeenCalledTimes(1);
});

it('keeps the holdings chip without acquisition data', async () => {
  await renderHero(undefined);
  expect(flat(screen.getByTestId('series-acq-count'))).toBe('1 of 4 volumes on disk');
  expect(screen.queryByTestId('series-acq-downloading')).toBeNull();
});
