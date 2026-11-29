// Activity across a fold (spec: 2026-11-23-foldable-reader-activity-design.md):
// folded (390x844) is the phone screen, unfolded (832x880, foldable-unfolded) is
// the two-pane split cut at the fold, and the user's place (view, selected
// download, open dialog) survives a resize.
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react-native';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { View } from 'react-native';
import { server } from '../../mocks/server';
import Activity from '@/screens/Activity';
import { ThemeProvider } from '@/theme/ThemeProvider';
import { AuthProvider } from '@/auth/AuthContext';
import { KitPlatformProvider } from '@/components/kit';
import { usePendingRemovals } from '@/api/hooks';
import { useFoldStore } from '@/responsive/foldStore';

void server;

const FOLDED = { width: 390, height: 844 };
const UNFOLDED = { width: 832, height: 880 };
let mockSize = FOLDED;
jest.mock('react-native/Libraries/Utilities/useWindowDimensions', () => ({
  __esModule: true,
  default: () => mockSize,
}));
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

beforeEach(async () => {
  mockSize = FOLDED;
  await AsyncStorage.clear();
  usePendingRemovals.setState({ ids: new Set() });
  useFoldStore.getState().setRaw(null);
  jest
    .spyOn(View.prototype as unknown as { measureInWindow: () => void }, 'measureInWindow')
    .mockImplementation(function (this: unknown, ...args: unknown[]) {
      const cb = args[0] as (x: number, y: number, w: number, h: number) => void;
      // The content sits 40 right of the window edge, as in the app.
      cb(40, 0, UNFOLDED.width - 80, 600);
    });
});
afterEach(() => jest.restoreAllMocks());

function tree(qc: QueryClient) {
  return (
    <ThemeProvider>
      <AuthProvider>
        <QueryClientProvider client={qc}>
          <KitPlatformProvider platform="ios">
            <Activity />
          </KitPlatformProvider>
        </QueryClientProvider>
      </AuthProvider>
    </ThemeProvider>
  );
}

/** One QueryClient across the resize, so the data stays (as in the app). */
async function renderActivity() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const view = await render(tree(qc));
  const resize = async (size: typeof FOLDED) => {
    mockSize = size;
    await act(async () => {
      await view.rerender(tree(qc));
    });
  };
  return { ...view, resize };
}

const flatStyle = (id: string) => {
  const style = screen.getByTestId(id).props.style as unknown;
  return Object.assign({}, ...(Array.isArray(style) ? style.flat(2) : [style])) as Record<
    string,
    unknown
  >;
};

it('folded renders the phone screen (no split); unfolded renders the split', async () => {
  const { resize } = await renderActivity();
  await waitFor(() => expect(screen.getByTestId('queue-row-1')).toBeTruthy());
  expect(screen.queryByTestId('activity-split')).toBeNull();
  await resize(UNFOLDED);
  await waitFor(() => expect(screen.getByTestId('activity-split')).toBeTruthy());
  expect(screen.getByTestId('queue-detail')).toBeTruthy();
});

it('the open detail becomes the selected row on unfold, and folding closes it', async () => {
  const { resize } = await renderActivity();
  await waitFor(() => expect(screen.getByTestId('queue-open-2')).toBeTruthy());
  await fireEvent.press(screen.getByTestId('queue-open-2'));
  await waitFor(() => expect(screen.getByTestId('queue-detail-sheet')).toBeTruthy());

  await resize(UNFOLDED);
  await waitFor(() => expect(screen.getByTestId('queue-detail')).toBeTruthy());
  // Row 2 (Saga) is the selected download, not the first row.
  expect(within(screen.getByTestId('queue-detail')).getByText('Saga')).toBeTruthy();
  expect(screen.queryByTestId('queue-detail-sheet')).toBeNull();

  await fireEvent.press(screen.getByTestId('queue-open-1'));
  await resize(FOLDED);
  await waitFor(() => expect(screen.getByTestId('queue-row-1')).toBeTruthy());
  expect(screen.queryByTestId('queue-detail')).toBeNull();
  expect(screen.queryByTestId('queue-detail-sheet')).toBeNull();
});

it('keeps the chosen view across a fold and an unfold', async () => {
  const { resize } = await renderActivity();
  await waitFor(() => expect(screen.getByTestId('tab-history')).toBeTruthy());
  await fireEvent.press(screen.getByTestId('tab-history'));
  await waitFor(() => expect(screen.getByTestId('history-row-5')).toBeTruthy());
  await resize(UNFOLDED);
  await waitFor(() => expect(screen.getByTestId('history-row-5')).toBeTruthy());
  expect(screen.queryByTestId('activity-split')).toBeNull();
  await resize(FOLDED);
  await waitFor(() => expect(screen.getByTestId('history-row-5')).toBeTruthy());
});

it('keeps an open Remove dialog (and its target) across a fold', async () => {
  const { resize } = await renderActivity();
  await waitFor(() => expect(screen.getByTestId('queue-open-1')).toBeTruthy());
  await resize(UNFOLDED);
  await waitFor(() => expect(screen.getByTestId('queue-detail-remove')).toBeTruthy());
  await fireEvent.press(screen.getByTestId('queue-detail-remove'));
  await waitFor(() => expect(screen.getByTestId('remove-confirm')).toBeTruthy());
  await resize(FOLDED);
  // The phone's Remove sheet, same target.
  await waitFor(() => expect(screen.getByTestId('remove-sheet')).toBeTruthy());
  expect(screen.getByTestId('remove-confirm')).toBeTruthy();
});

it('cuts the unfolded split exactly at the fold line, gap centred on it', async () => {
  const { resize } = await renderActivity();
  await resize(UNFOLDED);
  await waitFor(() => expect(screen.getByTestId('activity-split')).toBeTruthy());
  await act(async () => {
    screen
      .getByTestId('activity-split')
      .props.onLayout?.({ nativeEvent: { layout: { x: 0, y: 0, width: 752, height: 600 } } });
  });
  // Frame x 40, width 752, fold at the window centre (416): left pane is 376 wide,
  // each pane keeps half the 20 gap on its fold side.
  await waitFor(() => expect(flatStyle('activity-split-left').width).toBe(376));
  expect(flatStyle('activity-split-left').paddingRight).toBe(10);
  expect(flatStyle('activity-split-right').paddingLeft).toBe(10);
});
