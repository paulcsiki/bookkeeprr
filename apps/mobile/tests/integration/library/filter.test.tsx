import { render, screen, fireEvent, waitFor } from '@testing-library/react-native';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { LibraryFilterSheet } from '@/features/library/LibraryFilterSheet';
import { KitPlatformProvider } from '@/components/kit';
import { fixtureSeries } from '../../mocks/fixtures';
import { ThemeProvider } from '@/theme/ThemeProvider';
import { AuthProvider } from '@/auth/AuthContext';
import { useLibraryFilter } from '@/state/libraryFilterStore';

jest.mock('@/auth/token-store', () => ({
  tokenStore: {
    load: jest.fn().mockResolvedValue({
      serverUrl: 'https://srv',
      token: 't',
      refreshToken: 'r',
      expiresAt: '2026-08-25T00:00:00Z',
      certFingerprint: null,
    }),
    save: jest.fn(),
    clear: jest.fn(),
  },
}));

async function wrap(ui: React.ReactElement, platform: 'ios' | 'android' = 'ios') {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <ThemeProvider>
      <AuthProvider>
        <QueryClientProvider client={qc}>
          <KitPlatformProvider platform={platform}>{ui}</KitPlatformProvider>
        </QueryClientProvider>
      </AuthProvider>
    </ThemeProvider>,
  );
}

beforeEach(() => useLibraryFilter.getState().reset());

const sheet = (shown = fixtureSeries.length, onClose = jest.fn()) => (
  <LibraryFilterSheet open onClose={onClose} pool={fixtureSeries} shown={shown} />
);

it('picks a sort from the radio list', async () => {
  await wrap(sheet());
  await fireEvent.press(screen.getByTestId('filter-sort-title:desc'));
  await waitFor(() => expect(useLibraryFilter.getState().sort).toBe('title:desc'));
  expect(screen.getByTestId('filter-sort-title:desc').props.accessibilityState).toEqual({
    checked: true,
  });
});

it('facet chips set reading, monitoring and on-disk', async () => {
  await wrap(sheet());
  await fireEvent.press(screen.getByTestId('filter-read-finished'));
  await fireEvent.press(screen.getByTestId('filter-mon-unmonitored'));
  await fireEvent.press(screen.getByTestId('filter-health-missing'));
  const s = useLibraryFilter.getState();
  expect([s.read, s.mon, s.health]).toEqual(['finished', 'unmonitored', 'missing']);
  expect(s.facetCount()).toBe(3);
});

it('facet chips carry live counts', async () => {
  await wrap(sheet());
  const all = fixtureSeries.length;
  expect(screen.getByTestId('filter-mon-all')).toHaveTextContent(new RegExp(`All${all}`));
});

it('Reset clears facets and sort but keeps the view and type chip', async () => {
  useLibraryFilter.getState().setContentTypes(['manga']);
  useLibraryFilter.getState().setView('list');
  useLibraryFilter.getState().setSort('type');
  useLibraryFilter.getState().setHealth('error');
  await wrap(sheet());
  await fireEvent.press(screen.getByTestId('btn-filter-reset'));
  const s = useLibraryFilter.getState();
  expect(s.sort).toBe('added_at:desc');
  expect(s.health).toBe('all');
  expect(s.view).toBe('list');
  expect(s.contentTypes).toEqual(['manga']);
});

it('the view segmented switches grid / list', async () => {
  await wrap(sheet());
  await fireEvent.press(screen.getByTestId('filter-view-list'));
  expect(useLibraryFilter.getState().view).toBe('list');
});

it('the footer shows the match count and closes; no matches disables it', async () => {
  const onClose = jest.fn();
  await wrap(sheet(7, onClose));
  expect(screen.getByText('Show 7 series')).toBeTruthy();
  await fireEvent.press(screen.getByTestId('btn-filter-apply'));
  expect(onClose).toHaveBeenCalled();
});

it('no matches reads "No series match" and is disabled', async () => {
  await wrap(sheet(0));
  expect(screen.getByText('No series match')).toBeTruthy();
  expect(screen.getByTestId('btn-filter-apply')).toBeDisabled();
});

it('Android renders the same sheet with M3 chips', async () => {
  await wrap(sheet(), 'android');
  expect(screen.getByTestId('filter-read-all')).toBeTruthy();
  expect(screen.queryByTestId('sheet-close')).toBeNull();
});
