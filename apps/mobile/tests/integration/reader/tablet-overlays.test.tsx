import { render, screen } from '@testing-library/react-native';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ThemeProvider } from '@/theme/ThemeProvider';
import { ReaderThemeProvider } from '@/features/reader/ReaderThemeContext';
import type { ReaderManifest } from '@/api/schemas';
import { styleOf } from '../../unit/components/kit/helpers';

let mockSize = { width: 1180, height: 820 };
jest.mock('react-native/Libraries/Utilities/useWindowDimensions', () => ({
  __esModule: true,
  default: () => mockSize,
}));
jest.mock('@/auth/token-store', () => ({
  tokenStore: {
    load: jest.fn().mockResolvedValue({
      serverUrl: 'https://srv.example',
      token: 'tok-123',
      refreshToken: 'r',
      expiresAt: '2099-01-01T00:00:00Z',
      certFingerprint: null,
    }),
    save: jest.fn(),
    clear: jest.fn(),
  },
}));

import { AuthProvider } from '@/auth/AuthContext';
import { FinishedView } from '@/features/reader/FinishedView';

const manifest: ReaderManifest = {
  readableKey: 'page:file:42',
  contentType: 'comic',
  reader: 'comics',
  format: 'cbz',
  title: 'Saga',
  seriesId: 1,
  volumeId: 7,
  volumeLabel: 'Vol. 1',
  pageCount: 6,
  progress: {
    readableKey: 'page:file:42',
    position: 1,
    locator: { page: 5 },
    finished: true,
    restartedFromFinish: false,
  },
};
const stats = [
  { label: 'Read in', value: '2h' },
  { label: 'Pages', value: '6' },
  { label: 'Pace', value: '3 p/h' },
  { label: 'Finished', value: 'Today' },
];

async function renderFinished() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  await render(
    <ThemeProvider>
      <AuthProvider>
        <QueryClientProvider client={qc}>
          <ReaderThemeProvider initialThemeKey="paper">
            <FinishedView
              manifest={manifest}
              stats={stats}
              onStartOver={jest.fn()}
              onBackToSeries={jest.fn()}
            />
          </ReaderThemeProvider>
        </QueryClientProvider>
      </AuthProvider>
    </ThemeProvider>,
  );
}

beforeEach(() => {
  mockSize = { width: 1180, height: 820 };
});

it('tablet: four stat tiles on one row, still offering Back and Start over', async () => {
  await renderFinished();
  expect(styleOf(screen.getByTestId('reader-finished-stat-pace')).flexBasis).toBe('23%');
  expect(screen.getByTestId('reader-finished-back')).toBeTruthy();
  expect(screen.getByTestId('reader-finished-start-over')).toBeTruthy();
});

it('phone: the 2 x 2 stat grid', async () => {
  mockSize = { width: 390, height: 844 };
  await renderFinished();
  expect(styleOf(screen.getByTestId('reader-finished-stat-pace')).width).toBe('48.5%');
});
