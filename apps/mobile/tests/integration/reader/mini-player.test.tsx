import { render, screen, fireEvent, act } from '@testing-library/react-native';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import TrackPlayer from 'react-native-track-player';
import { ThemeProvider } from '@/theme/ThemeProvider';
import { KitPlatformProvider } from '@/components/kit';
import { setNowPlaying, setPlayerOpen, type NowPlaying } from '@/state/nowPlayingStore';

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

async function renderMini(platform: 'ios' | 'android', onOpen = jest.fn()) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  await render(
    <ThemeProvider>
      <AuthProvider>
        <QueryClientProvider client={qc}>
          <KitPlatformProvider platform={platform}>
            <MiniPlayer onOpen={onOpen} />
          </KitPlatformProvider>
        </QueryClientProvider>
      </AuthProvider>
    </ThemeProvider>,
  );
  return onOpen;
}

beforeEach(() => {
  setNowPlaying(null);
  setPlayerOpen(false);
  (TrackPlayer.play as jest.Mock).mockClear();
  (TrackPlayer.seekBy as jest.Mock).mockClear();
  (TrackPlayer.reset as jest.Mock).mockClear();
});

it('stays hidden with nothing loaded or while the full player is open', async () => {
  await renderMini('ios');
  expect(screen.queryByTestId('mini-player')).toBeNull();
  await act(async () => {
    setNowPlaying(NP);
    setPlayerOpen(true);
  });
  expect(screen.queryByTestId('mini-player')).toBeNull();
});

it('shows the book with its chapter, plays, skips back and opens the player', async () => {
  setNowPlaying(NP);
  const onOpen = await renderMini('ios');
  expect(screen.getByText('Project Hail Mary')).toBeTruthy();
  expect(screen.getByText('Chapter 1 · -30:00')).toBeTruthy();
  // iOS: glass pill, no progress line.
  expect(screen.queryByTestId('mini-player-progress')).toBeNull();
  await fireEvent.press(screen.getByTestId('mini-player-playpause'));
  expect(TrackPlayer.play).toHaveBeenCalled();
  await fireEvent.press(screen.getByTestId('mini-player-back'));
  expect(TrackPlayer.seekBy).toHaveBeenCalledWith(-15);
  await fireEvent.press(screen.getByTestId('mini-player-open'));
  expect(onOpen).toHaveBeenCalledWith(NP);
});

it('Android shows the progress line; long-press stops and dismisses', async () => {
  setNowPlaying(NP);
  await renderMini('android');
  expect(screen.getByTestId('mini-player-progress')).toBeTruthy();
  await fireEvent(screen.getByTestId('mini-player-open'), 'longPress');
  expect(TrackPlayer.reset).toHaveBeenCalled();
  expect(screen.queryByTestId('mini-player')).toBeNull();
});
