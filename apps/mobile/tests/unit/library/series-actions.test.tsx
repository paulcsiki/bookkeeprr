import { BookOpen } from 'lucide-react-native';
import { pickReadTarget, seriesActionItems } from '@/features/library/SeriesActionsSheet';
import type { SeriesSummary, Volume } from '@/api/schemas';

const vol = (o: Partial<Volume> & { id: number; number: number | string }): Volume =>
  ({
    title: null,
    status: 'imported',
    publishedAt: null,
    libraryFileId: null,
    read: 'unread',
    ...o,
  }) as Volume;

const series = {
  id: 1,
  title: 'Vinland Saga',
  contentType: 'manga',
  coverUrl: null,
  monitored: true,
  volumes: 3,
  downloaded: 2,
  readState: 'reading',
  groupId: null,
  groupPath: '',
} as SeriesSummary;

describe('pickReadTarget', () => {
  it('opens the first owned, unfinished volume by number', () => {
    const vols = [
      vol({ id: 13, number: 3, libraryFileId: 103 }),
      vol({ id: 11, number: 1, libraryFileId: 101, read: 'finished' }),
      vol({ id: 12, number: '2', libraryFileId: 102 }),
      vol({ id: 14, number: 4 }),
    ];
    expect(pickReadTarget('manga', vols)).toEqual({ fileId: '102' });
  });
  it('falls back to the first owned volume when all are finished; audio opens by volume', () => {
    const vols = [vol({ id: 21, number: 1, libraryFileId: 201, read: 'finished' })];
    expect(pickReadTarget('audio', vols)).toEqual({ volumeId: '21' });
  });
  it('nothing owned means nothing to read', () => {
    expect(pickReadTarget('manga', [vol({ id: 1, number: 1 })])).toBeNull();
  });
  it('prefers the volume in progress over an earlier unread one', () => {
    const vols = [
      vol({ id: 11, number: 1, libraryFileId: 101 }),
      vol({ id: 12, number: 2, libraryFileId: 102 }),
      vol({ id: 13, number: 3, libraryFileId: 103, read: 'reading' }),
    ];
    expect(pickReadTarget('manga', vols)).toEqual({ fileId: '103' });
  });
  it('without one in progress, opens the first unfinished after the furthest finished', () => {
    const vols = [
      vol({ id: 11, number: 1, libraryFileId: 101 }),
      vol({ id: 12, number: 2, libraryFileId: 102, read: 'finished' }),
      vol({ id: 13, number: 3, libraryFileId: 103 }),
    ];
    expect(pickReadTarget('manga', vols)).toEqual({ fileId: '103' });
  });
});

describe('seriesActionItems', () => {
  const h = {
    onRead: jest.fn(),
    onOpen: jest.fn(),
    onMove: jest.fn(),
    onToggleMonitor: jest.fn(),
    onDownload: jest.fn(),
    onRemoveFromPhone: jest.fn(),
  };
  it('offers Resume reading when a volume is readable, then the library actions', () => {
    const { primary, secondary } = seriesActionItems(series, { fileId: '9' }, false, h, true);
    expect(primary.map((i) => i.label)).toEqual(['Resume reading', 'Open series']);
    expect(primary[0]!.icon).toBe(BookOpen);
    expect(secondary.map((i) => i.label)).toEqual([
      'Move to group',
      'Stop monitoring',
      'Download to this phone',
    ]);
    primary[0]!.onPress();
    expect(h.onRead).toHaveBeenCalledWith({ fileId: '9' });
  });
  it('offers Convert to collection to admins only when the caller allows it', () => {
    const onConvert = jest.fn();
    const ebook = { ...series, contentType: 'ebook' } as SeriesSummary;
    const admin = seriesActionItems(ebook, null, false, { ...h, onConvert }, true);
    const convert = admin.secondary.find((i) => i.id === 'convert');
    expect(convert?.label).toBe('Convert to collection');
    convert!.onPress();
    expect(onConvert).toHaveBeenCalled();
    const member = seriesActionItems(ebook, null, false, { ...h, onConvert }, false);
    expect(member.secondary.find((i) => i.id === 'convert')).toBeUndefined();
    const none = seriesActionItems(ebook, null, false, h, true);
    expect(none.secondary.find((i) => i.id === 'convert')).toBeUndefined();
  });
  it('hides Read while nothing is readable and offers Remove when saved on the phone', () => {
    const { primary, secondary } = seriesActionItems(
      { ...series, monitored: false },
      null,
      true,
      h,
      true,
    );
    expect(primary.map((i) => i.id)).toEqual(['open']);
    expect(secondary.map((i) => i.label)).toEqual([
      'Move to group',
      'Monitor new releases',
      'Remove from this phone',
    ]);
  });
  it('names the tablet in the download items', () => {
    const save = seriesActionItems(series, null, false, h, false, 'this iPad').secondary;
    expect(save.map((i) => i.label)).toEqual(['Download to this iPad']);
    const remove = seriesActionItems(series, null, true, h, false, 'this tablet').secondary;
    expect(remove.map((i) => i.label)).toEqual(['Remove from this tablet']);
  });
});

describe('seriesActionItems for members', () => {
  const h = {
    onRead: jest.fn(),
    onOpen: jest.fn(),
    onMove: jest.fn(),
    onToggleMonitor: jest.fn(),
    onDownload: jest.fn(),
    onRemoveFromPhone: jest.fn(),
  };
  it('leaves out Move to group and monitoring (series PATCH is admin-only)', () => {
    const { secondary } = seriesActionItems(series, null, false, h, false);
    expect(secondary.map((i) => i.id)).toEqual(['download']);
  });
});
