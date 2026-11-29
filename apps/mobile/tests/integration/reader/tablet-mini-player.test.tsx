import { render, screen, act } from '@testing-library/react-native';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ThemeProvider } from '@/theme/ThemeProvider';
import { KitPlatformProvider } from '@/components/kit';
import { setNowPlaying, setPlayerOpen, type NowPlaying } from '@/state/nowPlayingStore';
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
import { MiniPlayer } from '@/features/reader/MiniPlayer';

const NP: NowPlaying = {
  readableKey: 'audio:vol:5',
  volumeId: 5,
  seriesId: 1,
  contentType: 'audiobook',
  title: 'Project Hail Mary',
  coverUrl: null,
  timeline: [1800, 1200],
  trackIds: ['track-9', 'track-10'],
  chapters: [
    { title: 'Chapter 1', sec: 0 },
    { title: 'Chapter 2', sec: 1800 },
  ],
  totalSec: 3000,
  skipBack: 15,
};

async function renderMini(platform: 'ios' | 'android') {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  await render(
    <ThemeProvider>
      <AuthProvider>
        <QueryClientProvider client={qc}>
          <KitPlatformProvider platform={platform}>
            <MiniPlayer onOpen={jest.fn()} />
          </KitPlatformProvider>
        </QueryClientProvider>
      </AuthProvider>
    </ThemeProvider>,
  );
}

beforeEach(async () => {
  mockSize = { width: 1180, height: 820 };
  await act(async () => {
    setNowPlaying(NP);
    setPlayerOpen(false);
  });
});

it('iPad: a centred capsule, 560 wide at most, no phone margins', async () => {
  await renderMini('ios');
  const s = styleOf(screen.getByTestId('mini-player'));
  expect(s.maxWidth).toBe(560);
  expect(s.marginHorizontal).toBe(0);
  expect(s.borderRadius).toBe(999);
});

it('Android tablet: a docked full-width bar with rounded top corners and the progress line', async () => {
  await renderMini('android');
  const s = styleOf(screen.getByTestId('mini-player'));
  expect(s.width).toBe('100%');
  expect(s.marginHorizontal).toBe(0);
  expect(s.borderTopLeftRadius).toBe(16);
  expect(s.borderBottomLeftRadius).toBeUndefined();
  expect(screen.getByTestId('mini-player-progress')).toBeTruthy();
});

it('phone: the floating card with side margins', async () => {
  mockSize = { width: 390, height: 844 };
  await renderMini('ios');
  const s = styleOf(screen.getByTestId('mini-player'));
  expect(s.marginHorizontal).toBe(16);
  expect(s.maxWidth).toBeUndefined();
});
