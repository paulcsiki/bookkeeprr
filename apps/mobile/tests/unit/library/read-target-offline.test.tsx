// Offline the chapters query pauses and never settles: Read must still offer
// the volume on disk rather than waiting forever.
import { renderHook } from '@testing-library/react-native';
import type { SeriesSummary, Volume } from '@/api/schemas';
import { useReadTarget } from '@/features/library/SeriesActionsSheet';

const vol: Volume = {
  id: 1,
  number: 1,
  title: null,
  status: 'imported',
  publishedAt: null,
  coverUrl: null,
  libraryFileId: 101,
  read: 'unread',
};

let mockChapters: { data?: unknown; isError: boolean; fetchStatus: string } = {
  isError: false,
  fetchStatus: 'paused',
};
jest.mock('@/api/hooks', () => ({
  ...jest.requireActual('@/api/hooks'),
  useSeries: () => ({ data: { volumesList: [vol] }, isError: false }),
}));
jest.mock('@/api/hooks/useSeriesDetail', () => ({
  useSeriesChapters: () => mockChapters,
}));

const series = {
  id: 1,
  title: 'Mixed',
  contentType: 'manga',
  coverUrl: null,
  monitored: true,
  volumes: 2,
  downloaded: 1,
  downloadedChapters: 4,
  groupId: null,
  groupPath: '',
} as SeriesSummary;

it('falls back to the volume when the chapters query is paused (offline)', async () => {
  mockChapters = { isError: false, fetchStatus: 'paused' };
  const { result } = await renderHook(() => useReadTarget(series));
  expect(result.current).toEqual({ fileId: '101' });
});

it('still waits while the chapters are actually loading', async () => {
  mockChapters = { isError: false, fetchStatus: 'fetching' };
  const { result } = await renderHook(() => useReadTarget(series));
  expect(result.current).toBeUndefined();
});
