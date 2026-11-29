import { render, act } from '@testing-library/react-native';
import { setNowPlaying, setPlayerOpen, type NowPlaying } from '@/state/nowPlayingStore';

const mockCommit = jest.fn();
jest.mock('@/api/hooks/useReadingProgress', () => ({
  useReadingProgress: () => ({ commit: mockCommit }),
}));
jest.mock('react-native-track-player', () => ({
  __esModule: true,
  default: {},
  State: { Playing: 'playing' },
  useActiveTrack: () => ({ id: 'track-9' }),
  useProgress: () => ({ position: 100, duration: 1800, buffered: 0 }),
  usePlaybackState: () => ({ state: 'playing' }),
}));

import { AudioPositionSaver } from '@/features/reader/MiniPlayer';

const NP: NowPlaying = {
  readableKey: 'audio:vol:5',
  volumeId: 5,
  seriesId: 1,
  contentType: 'audiobook',
  title: 'Project Hail Mary',
  coverUrl: null,
  timeline: [1800, 1200],
  trackIds: ['track-9', 'track-10'],
  chapters: [{ title: 'Chapter 1', sec: 0 }],
  totalSec: 3000,
  skipBack: 15,
};

beforeEach(() => {
  mockCommit.mockClear();
  setNowPlaying(null);
  setPlayerOpen(false);
});

describe('AudioPositionSaver (headless, independent of any mini player chrome)', () => {
  it('commits the listening position while audio plays and the full player is closed', async () => {
    setNowPlaying(NP);
    await render(<AudioPositionSaver />);
    expect(mockCommit).toHaveBeenCalledTimes(1);
    expect(mockCommit.mock.calls[0]![1]).toEqual({ sec: 100 });
  });

  it('does nothing with nothing loaded or while the full player is open (it saves itself)', async () => {
    await render(<AudioPositionSaver />);
    expect(mockCommit).not.toHaveBeenCalled();
    await act(async () => {
      setNowPlaying(NP);
      setPlayerOpen(true);
    });
    expect(mockCommit).not.toHaveBeenCalled();
  });
});
