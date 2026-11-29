import { act, render, screen } from '@testing-library/react-native';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { RenamePromptHost } from '@/features/library/RenamePromptHost';
import { requestRenameAll, requestSeriesRename, useRenamePrompt } from '@/state/renamePromptStore';
import { ThemeProvider } from '@/theme/ThemeProvider';
import { AuthProvider } from '@/auth/AuthContext';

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

const mockDispatch = jest.fn();
let mockState: unknown = undefined;
jest.mock('@react-navigation/native', () => {
  const actual = jest.requireActual('@react-navigation/native');
  return {
    ...actual,
    useNavigation: () => ({ dispatch: mockDispatch, getState: () => mockState }),
  };
});

function mount() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <ThemeProvider>
      <AuthProvider>
        <QueryClientProvider client={qc}>
          <RenamePromptHost />
        </QueryClientProvider>
      </AuthProvider>
    </ThemeProvider>,
  );
}

beforeEach(() => {
  mockDispatch.mockClear();
  mockState = undefined;
  useRenamePrompt.setState({ seriesId: null, all: false });
});

it('renders nothing until a rename is requested', async () => {
  await mount();
  expect(screen.queryByTestId('rename-all-sheet')).toBeNull();
  expect(mockDispatch).not.toHaveBeenCalled();
});

it('opens Rename all when asked', async () => {
  await mount();
  await act(async () => requestRenameAll());
  expect(screen.getByTestId('rename-all-sheet')).toBeTruthy();
});

it('a series request opens that series in the Library stack', async () => {
  await mount();
  await act(async () => requestSeriesRename(5));
  expect(mockDispatch).toHaveBeenCalledTimes(1);
  expect(mockDispatch.mock.calls[0][0]).toMatchObject({
    type: 'NAVIGATE',
    payload: {
      name: 'Library',
      params: {
        state: {
          routes: [{ name: 'LibraryHome' }, { name: 'SeriesOverview', params: { seriesId: '5' } }],
        },
      },
    },
  });
});

it('does not navigate when that series is already focused', async () => {
  mockState = {
    index: 0,
    routes: [
      {
        name: 'App',
        state: {
          index: 0,
          routes: [
            {
              name: 'Library',
              state: {
                index: 1,
                routes: [
                  { name: 'LibraryHome' },
                  { name: 'SeriesOverview', params: { seriesId: '5' } },
                ],
              },
            },
          ],
        },
      },
    ],
  };
  await mount();
  await act(async () => requestSeriesRename(5));
  expect(mockDispatch).not.toHaveBeenCalled();
});
