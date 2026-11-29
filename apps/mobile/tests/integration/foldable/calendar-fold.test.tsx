import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import CalendarScreen from '@/screens/calendar/CalendarScreen';
import { ThemeProvider } from '@/theme/ThemeProvider';
import { AuthProvider } from '@/auth/AuthContext';
import { KitPlatformProvider, type KitPlatform } from '@/components/kit';

/**
 * Calendar across a fold: the cover screen (390x844, phone class) shows the
 * phone calendar, the inner screen (foldable-unfolded) the tablet month grid
 * and a two-column Upcoming. The place in the calendar (view, month, selected
 * day, filter chips) is held above the swap and survives both directions.
 */
const mockWin = { width: 390, height: 844 };
const mockWinListeners = new Set<() => void>();
jest.mock('react-native/Libraries/Utilities/useWindowDimensions', () => {
  /* eslint-disable @typescript-eslint/no-require-imports */
  const { useEffect, useReducer } = require('react');
  /* eslint-enable @typescript-eslint/no-require-imports */
  return {
    __esModule: true,
    default: () => {
      const [, force] = useReducer((n: number) => n + 1, 0);
      useEffect(() => {
        mockWinListeners.add(force as () => void);
        return () => {
          mockWinListeners.delete(force as () => void);
        };
      }, []);
      return { ...mockWin };
    },
  };
});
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
jest.mock('@react-navigation/native', () => {
  const actual = jest.requireActual('@react-navigation/native');
  return {
    ...actual,
    useNavigation: () => ({
      navigate: jest.fn(),
      goBack: jest.fn(),
      getParent: () => ({ navigate: jest.fn(), dispatch: jest.fn() }),
    }),
  };
});

function ymdIn(day: number, months = 0): string {
  const now = new Date();
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + months, day))
    .toISOString()
    .slice(0, 10);
}

/** Window resize as the OS does it on a fold: consumers re-render, the tree stays. */
async function resize(width: number, height: number) {
  mockWin.width = width;
  mockWin.height = height;
  await act(async () => {
    mockWinListeners.forEach((f) => f());
  });
}

function renderCalendar(platform: KitPlatform = 'ios') {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <ThemeProvider>
      <AuthProvider>
        <QueryClientProvider client={qc}>
          <KitPlatformProvider platform={platform}>
            <CalendarScreen />
          </KitPlatformProvider>
        </QueryClientProvider>
      </AuthProvider>
    </ThemeProvider>,
  );
}

const text = (children: unknown): string => ([] as unknown[]).concat(children).join('');
const monthTitle = () => text(screen.getByTestId('cal-title').props.children);

beforeEach(() => {
  mockWin.width = 390;
  mockWin.height = 844;
  mockWinListeners.clear();
});

describe('Calendar across a fold', () => {
  it('folded is the phone calendar: month dots and the selected day list', async () => {
    await renderCalendar();
    await waitFor(() => expect(screen.getByTestId('cal-stats')).toBeTruthy(), { timeout: 15_000 });
    expect(screen.getByTestId('cal-selected-day')).toBeTruthy();
    expect(screen.getByTestId('cal-month-title')).toBeTruthy();
    expect(screen.queryByTestId('cal-toolbar')).toBeNull();
    expect(screen.queryByTestId(/^cal-cell-release-/)).toBeNull();
  }, 20_000);

  it('unfolded is the tablet month grid with releases in the cells', async () => {
    mockWin.width = 832;
    mockWin.height = 880;
    await renderCalendar();
    await waitFor(() => expect(screen.getByTestId('cal-stats')).toBeTruthy(), { timeout: 15_000 });
    expect(screen.getByTestId('cal-toolbar')).toBeTruthy();
    expect(screen.getAllByTestId(/^cal-cell-release-/).length).toBeGreaterThan(0);
    expect(screen.queryByTestId('cal-selected-day')).toBeNull();
  }, 20_000);

  it('keeps the month, the selected day and the filter across fold and unfold', async () => {
    await renderCalendar();
    await waitFor(() => expect(screen.getByTestId('cal-stats')).toBeTruthy(), { timeout: 15_000 });
    // Cover screen: next month, a content-type filter, a day.
    await fireEvent.press(screen.getByTestId('cal-next'));
    await waitFor(() => expect(screen.getByTestId('cal-stats')).toBeTruthy(), { timeout: 15_000 });
    const nextMonth = text(screen.getByTestId('cal-month-title').props.children);
    await fireEvent.press(screen.getByTestId('cal-chip-manga'));
    const day = ymdIn(15, 1);
    await fireEvent.press(screen.getByTestId(`cal-day-${day}`));

    // Unfold: the same month, filter and day on the tablet grid.
    await resize(832, 880);
    await waitFor(() => expect(screen.getByTestId('cal-toolbar')).toBeTruthy());
    expect(monthTitle()).toBe(nextMonth);
    expect(screen.getByTestId('cal-chip-manga').props.accessibilityState.selected).toBe(true);
    expect(screen.getByTestId(`cal-day-${day}`).props.accessibilityState.selected).toBe(true);

    // Move on the inner screen, then fold: the cover screen follows.
    await fireEvent.press(screen.getByTestId('cal-next'));
    await resize(390, 844);
    await waitFor(() => expect(screen.getByTestId('cal-selected-day')).toBeTruthy());
    expect(screen.getByTestId('cal-chip-manga').props.accessibilityState.selected).toBe(true);
    expect(text(screen.getByTestId('cal-month-title').props.children)).not.toBe(nextMonth);
  }, 40_000);

  it('keeps the Upcoming view, in two columns unfolded and one column folded', async () => {
    await renderCalendar();
    await waitFor(() => expect(screen.getByTestId('cal-stats')).toBeTruthy(), { timeout: 15_000 });
    await fireEvent.press(screen.getByTestId('cal-view-agenda'));
    await waitFor(() => expect(screen.getAllByTestId(/^cal-agenda-\d/).length).toBeGreaterThan(0));
    const folded = screen.getAllByTestId(/^cal-agenda-\d/)[0]!;
    expect(folded.props.style.width ?? '100%').not.toBe('48%');

    await resize(832, 880);
    await waitFor(() => expect(screen.getByTestId('cal-toolbar')).toBeTruthy());
    expect(monthTitle()).toBe('Upcoming');
    const groups = screen.getAllByTestId(/^cal-agenda-\d/);
    expect(groups[0]!.props.style.width).toBe('48%');

    await resize(390, 844);
    await waitFor(() => expect(screen.getAllByTestId(/^cal-agenda-\d/).length).toBeGreaterThan(0));
    expect(screen.queryByTestId('cal-toolbar')).toBeNull();
  }, 40_000);

  it('keeps an open Subscribe sheet', async () => {
    await renderCalendar();
    await waitFor(() => expect(screen.getByTestId('cal-stats')).toBeTruthy(), { timeout: 15_000 });
    await fireEvent.press(screen.getByTestId('cal-subscribe'));
    await resize(832, 880);
    await waitFor(() => expect(screen.getByTestId('cal-toolbar')).toBeTruthy());
    expect(screen.getByText(/Subscribe/i)).toBeTruthy();
  }, 40_000);
});
