/**
 * Tablet series detail: the identity column / stacked identity, tabs per
 * platform, press-point menus (More, Download, volume), the delete dialog and
 * the tablet sheets, plus the single-item header fact on a tablet.
 */
import { render, screen, waitFor, fireEvent, within } from '@testing-library/react-native';
import { http, HttpResponse } from 'msw';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import SeriesOverview from '@/screens/library/SeriesOverview';
import { ThemeProvider } from '@/theme/ThemeProvider';
import { KitPlatformProvider } from '@/components/kit';
import { AuthProvider } from '@/auth/AuthContext';
import { fixtureDetail } from '../../mocks/fixtures';
import { server } from '../../mocks/server';
import { isTabletDevice } from '@/responsive/deviceKind';

const BASE = 'https://srv';
const mockWin = { width: 1180, height: 820 };
jest.mock('react-native/Libraries/Utilities/useWindowDimensions', () => ({
  __esModule: true,
  default: () => mockWin,
}));
jest.mock('@/auth/token-store', () => ({
  tokenStore: {
    load: jest.fn().mockResolvedValue({
      serverUrl: 'https://srv',
      token: 't',
      refreshToken: 'r',
      expiresAt: '2999-01-01T00:00:00Z',
      certFingerprint: null,
    }),
    save: jest.fn(),
    clear: jest.fn(),
  },
}));
const mockNavigate = jest.fn();
let mockSeriesId = '1';
jest.mock('@react-navigation/native', () => {
  const actual = jest.requireActual('@react-navigation/native');
  return {
    ...actual,
    useIsFocused: () => true,
    useNavigation: () => ({
      navigate: mockNavigate,
      goBack: jest.fn(),
      getParent: () => undefined,
    }),
    useRoute: () => ({ params: { seriesId: mockSeriesId } }),
  };
});

function renderScreen(platform: 'ios' | 'android' = 'ios') {
  const qc = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  return render(
    <ThemeProvider>
      <KitPlatformProvider platform={platform}>
        <AuthProvider>
          <QueryClientProvider client={qc}>
            <SeriesOverview />
          </QueryClientProvider>
        </AuthProvider>
      </KitPlatformProvider>
    </ThemeProvider>,
  );
}
const settle = () =>
  waitFor(() => expect(screen.getByTestId('btn-primary-action')).toBeTruthy(), { timeout: 15_000 });

beforeEach(() => {
  mockNavigate.mockClear();
  mockSeriesId = '1';
  mockWin.width = 1180;
  mockWin.height = 820;
});

describe.each(['ios', 'android'] as const)('tablet series detail (%s)', (platform) => {
  it('landscape: sticky identity column beside the tabs, chips wrap', async () => {
    await renderScreen(platform);
    await settle();
    const left = screen.getByTestId('series-split-left');
    expect(within(left).getByTestId('series-hero')).toBeTruthy();
    expect(within(left).getByTestId('series-chips')).toBeTruthy();
    expect(within(left).getByTestId('btn-primary-action')).toBeTruthy();
    const right = screen.getByTestId('series-split-right');
    expect(within(right).getByTestId('series-tabs')).toBeTruthy();
  }, 40_000);

  it('tabs: glass segmented on iPad, M3 primary tabs with an indicator on Android', async () => {
    await renderScreen(platform);
    await settle();
    if (platform === 'android') {
      expect(screen.getByTestId('series-tabs').props.accessibilityRole).toBe('tablist');
      expect(screen.getByTestId('btn-overview-indicator')).toBeTruthy();
      await fireEvent.press(screen.getByTestId('btn-volumes'));
      await waitFor(() => expect(screen.getByTestId('btn-volumes-indicator')).toBeTruthy());
      expect(screen.queryByTestId('btn-overview-indicator')).toBeNull();
    } else {
      expect(screen.getByTestId('series-tabs').props.accessibilityRole).toBe('radiogroup');
      await fireEvent.press(screen.getByTestId('btn-volumes'));
    }
    await waitFor(() => expect(screen.getByTestId('screen-series-volumes')).toBeTruthy());
  }, 40_000);

  it('portrait stacks the identity above the tabs (no split)', async () => {
    mockWin.width = 820;
    mockWin.height = 1180;
    await renderScreen(platform);
    await settle();
    expect(screen.queryByTestId('series-split')).toBeNull();
    expect(screen.getByTestId('series-chips')).toBeTruthy();
    expect(screen.getByTestId('series-tabs')).toBeTruthy();
  }, 40_000);

  it('More opens a press-point menu with the device named; Delete is a dialog', async () => {
    await renderScreen(platform);
    await settle();
    await fireEvent.press(screen.getByTestId('btn-series-more'));
    await waitFor(() => expect(screen.getByTestId('ctx-menu')).toBeTruthy());
    expect(
      screen.getByText(
        platform === 'ios' ? 'Download all to this iPad' : 'Download all to this tablet',
      ),
    ).toBeTruthy();
    expect(screen.queryByTestId('more-sheet')).toBeNull();
    await fireEvent.press(screen.getByTestId('ctx-delete'));
    await waitFor(() => expect(screen.getByTestId('delete')).toBeTruthy(), { timeout: 5000 });
    expect(screen.queryByTestId('delete-sheet')).toBeNull();
    expect(screen.getByTestId('delete-confirm')).toBeDisabled();
    await fireEvent.changeText(screen.getByTestId('delete-confirm-input'), 'Vinland Saga');
    expect(screen.getByTestId('delete-confirm')).not.toBeDisabled();
  }, 40_000);

  it('Download all opens a menu at the press point with the choices', async () => {
    await renderScreen(platform);
    await settle();
    await fireEvent.press(screen.getByTestId('btn-download-phone'), {
      nativeEvent: { pageX: 200, pageY: 600 },
    });
    await waitFor(() => expect(screen.getByTestId('ctx-menu')).toBeTruthy());
    expect(screen.getByTestId('ctx-choice-0')).toBeTruthy();
    expect(screen.queryByTestId('download-sheet')).toBeNull();
  }, 40_000);

  it('a volume tile opens its context menu; Read opens the reader', async () => {
    await renderScreen(platform);
    await settle();
    await fireEvent.press(screen.getByTestId('btn-volumes'));
    await waitFor(() => expect(screen.getByTestId('vol-1')).toBeTruthy());
    await fireEvent.press(screen.getByTestId('vol-1'), { nativeEvent: { pageX: 500, pageY: 300 } });
    await waitFor(() => expect(screen.getByTestId('ctx-read')).toBeTruthy());
    expect(screen.queryByTestId('volume-sheet')).toBeNull();
    await fireEvent.press(screen.getByTestId('ctx-read'));
    await waitFor(() =>
      expect(mockNavigate).toHaveBeenCalledWith(
        'Reader',
        expect.objectContaining({ fileId: '1000' }),
      ),
    );
  }, 40_000);

  it('a missing volume still opens release search as a tablet sheet', async () => {
    await renderScreen(platform);
    await settle();
    await fireEvent.press(screen.getByTestId('btn-volumes'));
    await waitFor(() => expect(screen.getByTestId('vol-missing-23')).toBeTruthy());
    await fireEvent.press(screen.getByTestId('vol-23'));
    await waitFor(() => expect(screen.getByTestId('releases-sheet')).toBeTruthy());
    expect(screen.getByTestId('releases-sheet-panel')).toBeTruthy();
  }, 40_000);
});

it('an audiobook keeps its single-item fact in normal case in the identity column', async () => {
  mockSeriesId = '6';
  server.use(
    http.get(`${BASE}/api/series/6`, () =>
      HttpResponse.json({ ...fixtureDetail(6), runtimeMinutes: 970 }),
    ),
  );
  await renderScreen('ios');
  await settle();
  expect(screen.getByTestId('series-kind')).toHaveTextContent('16 h 10 min');
  expect(screen.getByTestId('series-kind')).not.toHaveStyle({ textTransform: 'uppercase' });
  expect(screen.queryByTestId('btn-volumes')).toBeNull();
  expect(screen.getByTestId('btn-primary-action')).toHaveTextContent(/Listen/);
}, 40_000);

// iOS wording follows the iPad idiom only; these suites simulate an iPad by window size.
beforeEach(() => (isTabletDevice as jest.Mock).mockReturnValue(true));
afterEach(() => (isTabletDevice as jest.Mock).mockReturnValue(false));
