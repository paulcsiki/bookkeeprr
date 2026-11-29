import {
  rerouteNumberError,
  rerouteTargetLabel,
  rerouteUnits,
  volumeFiles,
  chapterFiles,
} from '@/features/series/model';
import { SeriesChapter as SeriesChapterSchema } from '@/api/schemas';
import { chapterMenu, volumeMenu } from '@/features/series/tablet/menus';
import type { SeriesChapter, SeriesDetail, Volume } from '@/api/schemas';
import type { AcquiredUnit } from '@/features/series/model';

describe('rerouteUnits', () => {
  const kinds = (ct: Parameters<typeof rerouteUnits>[0]) =>
    rerouteUnits(ct).map((u) => `${u.kind}:${u.label}`);
  it('follows the content type', () => {
    expect(kinds('manga')).toEqual(['volume:Volume', 'chapter:Chapter']);
    expect(kinds('novel')).toEqual(['volume:Volume', 'chapter:Chapter']);
    expect(kinds('comic')).toEqual(['volume:Trade', 'chapter:Issue']);
    expect(kinds('ebook')).toEqual(['volume:Book']);
    expect(kinds('audio')).toEqual(['volume:Part']);
  });
  it('labels the destination', () => {
    expect(rerouteTargetLabel('manga', 'volume', '1')).toBe('Volume 1');
    expect(rerouteTargetLabel('manga', 'chapter', '12.5')).toBe('Chapter 12.5');
    expect(rerouteTargetLabel('comic', 'volume', '2')).toBe('Trade 2');
    expect(rerouteTargetLabel('comic', 'chapter', '14')).toBe('Issue #14');
    expect(rerouteTargetLabel('ebook', 'volume', '1')).toBe('Book 1');
    expect(rerouteTargetLabel('audio', 'volume', '1')).toBe('Part 1');
  });
  it('validates the number like the server', () => {
    expect(rerouteNumberError('volume', '3')).toBeNull();
    expect(rerouteNumberError('volume', '0')).not.toBeNull();
    expect(rerouteNumberError('volume', '1.5')).not.toBeNull();
    expect(rerouteNumberError('volume', '')).not.toBeNull();
    expect(rerouteNumberError('chapter', '0')).toBeNull();
    expect(rerouteNumberError('chapter', '12.5')).toBeNull();
    expect(rerouteNumberError('chapter', ' ')).not.toBeNull();
  });
});

describe('tablet menus: Move file', () => {
  const s = { id: 1, title: 'A', contentType: 'manga' } as unknown as SeriesDetail;
  const v = {
    id: 3,
    number: 3,
    title: null,
    status: 'imported',
    publishedAt: null,
    read: 'unread',
    libraryFileId: 9,
  } as AcquiredUnit<Volume>;
  const noop = () => undefined;
  const base = {
    onRead: noop,
    onToggleRead: noop,
    onDownload: noop,
    onFind: noop,
    onOpenActivity: noop,
  };
  it('members see no Move file', () => {
    const m = volumeMenu(v, s, 'this iPad', base);
    expect(m.groups.flat().some((i) => i.id === 'move')).toBe(false);
  });
  it('admins get Move file, disabled offline', () => {
    const onMove = jest.fn();
    const on = volumeMenu(v, s, 'this iPad', { ...base, onMove, online: true });
    const item = on.groups.flat().find((i) => i.id === 'move')!;
    expect(item.label).toBe('Move file');
    expect(item.disabled).toBe(false);
    item.onPress();
    expect(onMove).toHaveBeenCalledWith(v);
    const off = volumeMenu(v, s, 'this iPad', { ...base, onMove, online: false });
    const offItem = off.groups.flat().find((i) => i.id === 'move')!;
    expect(offItem.disabled).toBe(true);
    expect(offItem.hint).toBe('Connect to move files');
  });
  it('chapter menu: Read and Move file', () => {
    const c = { id: 5, number: '12', fileId: 4 } as SeriesChapter;
    const m = chapterMenu(
      c,
      { ...s, contentType: 'comic' },
      {
        onRead: noop,
        onMove: noop,
        online: true,
      },
    );
    expect(m.title).toBe('Issue #12');
    expect(m.groups[0]!.map((i) => i.label)).toEqual(['Read', 'Move file']);
  });
});

describe('volumeFiles (Move file is hidden without one)', () => {
  it('lists every volume file, falls back to the first, else none', () => {
    const f = [
      { id: 1, format: 'mp3', sizeBytes: 5 },
      { id: 2, format: 'mp3', sizeBytes: 6 },
    ];
    expect(volumeFiles({ libraryFileId: 1, libraryFiles: f })).toEqual(f);
    expect(volumeFiles({ libraryFileId: 9 })).toEqual([{ id: 9, format: null, sizeBytes: null }]);
    expect(volumeFiles({ libraryFileId: null, libraryFiles: [] })).toEqual([]);
  });
});

it('chapter menu: Move file is disabled offline', () => {
  const c = { id: 5, number: '12', fileId: 4 } as SeriesChapter;
  const s = { id: 1, title: 'A', contentType: 'manga' } as unknown as SeriesDetail;
  const noop = () => undefined;
  const item = chapterMenu(c, s, { onRead: noop, onMove: noop, online: false }).groups[0]![1]!;
  expect(item.disabled).toBe(true);
  expect(item.hint).toBe('Connect to move files');
});

describe('chapterFiles (chapter Move file)', () => {
  it('uses the listed files, hides Move for none, and falls back to fileId', () => {
    const f = [
      { id: 41, format: 'CBZ', sizeBytes: 5 },
      { id: 42, format: 'PDF', sizeBytes: 6 },
    ];
    expect(chapterFiles({ fileId: 41, libraryFiles: f })).toEqual(f);
    // Held only inside a volume file: fileId is the volume's, nothing to move.
    expect(chapterFiles({ fileId: 9, libraryFiles: [] })).toEqual([]);
    // Older server: no libraryFiles, so the one fileId.
    expect(chapterFiles({ fileId: 9 })).toEqual([{ id: 9, format: null, sizeBytes: null }]);
    expect(chapterFiles({ fileId: null })).toEqual([]);
  });

  it('the chapter schema accepts rows with and without libraryFiles', () => {
    const row = {
      id: 5,
      number: '12',
      numberSort: 12,
      title: 'Chapter 12',
      released: null,
      volumeNumber: null,
      present: true,
      downloading: false,
      loose: true,
      read: false,
      fileId: 41,
    };
    expect(SeriesChapterSchema.parse(row).libraryFiles).toBeUndefined();
    expect(
      SeriesChapterSchema.parse({
        ...row,
        libraryFiles: [{ id: 41, format: 'CBZ', sizeBytes: 10 }],
      }).libraryFiles,
    ).toEqual([{ id: 41, format: 'CBZ', sizeBytes: 10 }]);
  });

  it('the chapter menu has no Move file without a move handler', () => {
    const c = { id: 5, number: '12', fileId: 4 } as SeriesChapter;
    const s = { id: 1, title: 'A', contentType: 'manga' } as unknown as SeriesDetail;
    const m = chapterMenu(c, s, { onRead: () => undefined, online: true });
    expect(m.groups[0]!.map((i) => i.label)).toEqual(['Read']);
  });
});
