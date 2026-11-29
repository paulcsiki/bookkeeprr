/**
 * Move file entry points on chapters (sheet, long press) and the offline
 * copy rules of a partial move.
 */
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { ThemeProvider } from '@/theme/ThemeProvider';
import { ChapterSheet } from '@/features/series/sheets';
import { ChaptersTab } from '@/features/series/ChaptersTab';
import { settleOfflineCopies, type RerouteSource } from '@/features/series/RerouteSheet';
import type { SeriesChapter, SeriesDetail } from '@/api/schemas';
import type { AcquiredUnit } from '@/features/series/model';
import { useReaderDownloads } from '@/state/readerDownloadsStore';
import { __resetBlobUtil } from '../../mocks/blob-util';

jest.mock('@/components/Cover', () => ({ Cover: () => null }));
jest.mock('@/api/hooks/useSeriesDetail', () => ({
  useSetChapterRead: () => ({ mutate: jest.fn() }),
}));

const s = {
  id: 1,
  title: 'Alpha',
  contentType: 'manga',
  coverUrl: null,
  volumesList: [],
  totalChapters: 3,
} as unknown as SeriesDetail;

const chap = (id: number, extra: Partial<AcquiredUnit<SeriesChapter>> = {}) =>
  ({
    id,
    number: String(id),
    numberSort: id,
    title: `Chapter ${id}`,
    released: null,
    volumeNumber: null,
    present: true,
    downloading: false,
    loose: true,
    read: false,
    fileId: 100 + id,
    ...extra,
  }) as AcquiredUnit<SeriesChapter>;

describe('ChapterSheet', () => {
  const base = { c: chap(1), s, onClose: jest.fn(), onRead: jest.fn() };

  it('members get Read only', async () => {
    await render(
      <ThemeProvider>
        <ChapterSheet {...base} />
      </ThemeProvider>,
    );
    await waitFor(() => expect(screen.getByTestId('chapter-action-read')).toBeTruthy());
    expect(screen.queryByTestId('chapter-action-move')).toBeNull();
  });

  it('admins get Move file; offline it is disabled with a hint', async () => {
    const onMove = jest.fn();
    const view = await render(
      <ThemeProvider>
        <ChapterSheet {...base} onMove={onMove} online />
      </ThemeProvider>,
    );
    await waitFor(() => expect(screen.getByTestId('chapter-action-move')).toBeTruthy());
    await act(async () => {
      await fireEvent.press(screen.getByTestId('chapter-action-move'));
    });
    expect(onMove).toHaveBeenCalledWith(base.c);
    await view.rerender(
      <ThemeProvider>
        <ChapterSheet {...base} onMove={onMove} online={false} />
      </ThemeProvider>,
    );
    expect(screen.getByTestId('chapter-action-move').props.accessibilityState.disabled).toBe(true);
    expect(screen.getByText('Connect to move files')).toBeTruthy();
  });
});

describe('chapter long press', () => {
  const tab = (onChapterActions?: (c: SeriesChapter) => void) => (
    <ThemeProvider>
      <ChaptersTab
        s={s}
        admin={!!onChapterActions}
        chapters={[chap(1), chap(2, { present: false, fileId: null })]}
        loading={false}
        error={false}
        onRetry={jest.fn()}
        onRead={jest.fn()}
        onFind={jest.fn()}
        {...(onChapterActions ? { onChapterActions } : {})}
      />
    </ThemeProvider>
  );

  it('opens the actions of an owned chapter (loose too) for admins', async () => {
    const onChapterActions = jest.fn();
    await render(tab(onChapterActions));
    await act(async () => {
      await fireEvent(screen.getByTestId('chapter-1'), 'longPress');
    });
    expect(onChapterActions).toHaveBeenCalledWith(expect.objectContaining({ id: 1 }), undefined);
    await act(async () => {
      await fireEvent(screen.getByTestId('chapter-2'), 'longPress');
    });
    expect(onChapterActions).toHaveBeenCalledTimes(1);
  });

  it('members have no long press', async () => {
    await render(tab());
    expect(screen.getByTestId('chapter-1').props.onLongPress).toBeUndefined();
  });
});

describe('offline copies after a move', () => {
  const audio = { contentType: 'audio' } as SeriesDetail;
  const src: RerouteSource = {
    kind: 'volume',
    number: '1',
    volumeId: 7,
    files: [
      { id: 21, format: 'mp3', sizeBytes: 1 },
      { id: 22, format: 'mp3', sizeBytes: 1 },
    ],
  };
  const dest = { id: 2, title: 'B', contentType: 'audio' as const, coverUrl: null };
  const moved = [{ oldPath: '/a', newPath: '/b', libraryFileId: 21 }];

  beforeEach(() => {
    __resetBlobUtil();
    useReaderDownloads.setState({
      downloads: { 'audio:vol:7': { state: 'done', pct: 100, bytes: 1 } },
    });
  });

  it('a partial move keeps the volume audio copy', async () => {
    await settleOfflineCopies(audio, src, moved, dest, 'volume', '1', false);
    expect(useReaderDownloads.getState().downloads['audio:vol:7']).toBeDefined();
  });

  it('the last files leaving drop it', async () => {
    await settleOfflineCopies(audio, src, moved, dest, 'volume', '1', true);
    expect(useReaderDownloads.getState().downloads['audio:vol:7']).toBeUndefined();
  });
});
