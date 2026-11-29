// The audiobook loaded in the native player, so the mini player can show it
// (and keep syncing its progress) after the full player is minimized. Set by
// the AudioReader once its queue is enqueued; cleared when the mini player is
// dismissed or another readable takes the player.

import { create } from 'zustand';
import type { ReaderContentType } from '@/api/schemas';

export interface NowPlaying {
  readableKey: string;
  volumeId: number | null;
  seriesId: number;
  contentType: ReaderContentType;
  title: string;
  coverUrl: string | null;
  /** Track durations in queue order (seconds; null = unknown). */
  timeline: (number | null)[];
  /** Native queue track ids in order (`track-<fileId>`). */
  trackIds: string[];
  /** Chapter starts on the book timeline. */
  chapters: { title: string; sec: number }[];
  totalSec: number;
  /** The player's skip-back interval, mirrored for the mini player button. */
  skipBack: number;
}

interface NowPlayingStore {
  current: NowPlaying | null;
  /** True while the full player for `current` is on screen. */
  playerOpen: boolean;
}

export const useNowPlaying = create<NowPlayingStore>(() => ({ current: null, playerOpen: false }));

export function setNowPlaying(np: NowPlaying | null): void {
  useNowPlaying.setState({ current: np });
}

export function setPlayerOpen(open: boolean): void {
  useNowPlaying.setState({ playerOpen: open });
}

export function updateNowPlaying(patch: Partial<NowPlaying>): void {
  const cur = useNowPlaying.getState().current;
  if (cur) useNowPlaying.setState({ current: { ...cur, ...patch } });
}
