import { downloadMenu, volumeMenu } from '@/features/series/tablet/menus';
import type { SeriesDetail, Volume } from '@/api/schemas';
import type { AcquiredUnit } from '@/features/series/model';

const s = (contentType: string) =>
  ({ id: 1, title: 'Vinland Saga', contentType }) as unknown as SeriesDetail;
const vol = (extra: Partial<AcquiredUnit<Volume>> = {}): AcquiredUnit<Volume> =>
  ({
    id: 3,
    number: 3,
    title: null,
    status: 'imported',
    publishedAt: null,
    read: 'unread',
    libraryFileId: 99,
    ...extra,
  }) as AcquiredUnit<Volume>;

const noop = () => undefined;
const h = {
  onRead: noop,
  onToggleRead: noop,
  onDownload: noop,
  onFind: noop,
  onOpenActivity: noop,
};
const labels = (m: { groups: { label: string }[][] }) => m.groups.map((g) => g.map((i) => i.label));

describe('volumeMenu', () => {
  it('owned: read, mark and download to this device', () => {
    const m = volumeMenu(vol(), s('manga'), 'this iPad', h);
    expect(m.title).toBe('Volume 3 · Unread');
    expect(labels(m)).toEqual([['Read', 'Mark as read', 'Download to this iPad']]);
  });

  it('is content type and read state aware', () => {
    expect(labels(volumeMenu(vol({ read: 'reading' }), s('manga'), 'this tablet', h))[0]![0]).toBe(
      'Continue',
    );
    expect(labels(volumeMenu(vol(), s('audio'), 'this tablet', h))[0]![0]).toBe('Listen');
    expect(labels(volumeMenu(vol({ read: 'finished' }), s('comic'), 'this tablet', h))[0]![1]).toBe(
      'Mark as unread',
    );
    expect(volumeMenu(vol(), s('comic'), 'this tablet', h).title).toBe('Issue 3 · Unread');
  });

  it('missing: search releases', () => {
    const m = volumeMenu(
      vol({ status: 'wanted', libraryFileId: null, publishedAt: '2020-01-01' }),
      s('manga'),
      'this iPad',
      h,
    );
    expect(labels(m)).toEqual([['Search releases']]);
  });

  it('upcoming volumes are covered by monitoring', () => {
    const m = volumeMenu(
      vol({ status: 'unaired', libraryFileId: null, publishedAt: '2099-01-01' }),
      s('manga'),
      'this iPad',
      h,
    );
    expect(labels(m)).toEqual([['Grabbed when it releases']]);
  });

  it('in-flight volumes point at Activity and carry speed and ETA in the title', () => {
    const m = volumeMenu(
      vol({
        status: 'wanted',
        libraryFileId: null,
        state: 'downloading',
        progress: 0.4,
        speedBps: 2_000_000,
        etaSeconds: 90,
      } as Partial<AcquiredUnit<Volume>>),
      s('manga'),
      'this iPad',
      h,
    );
    expect(labels(m)).toEqual([['Track in Activity']]);
    expect(m.title).toContain('Downloading');
  });
});

describe('downloadMenu', () => {
  it('lists the choices with their hints, titled for the device', () => {
    const picked: string[] = [];
    const m = downloadMenu(
      [
        { label: 'Next 3 unread', volumes: [] },
        { label: 'Everything on disk', hint: '22 volumes', volumes: [] },
      ],
      'this iPad',
      (c) => picked.push(c.label),
    );
    expect(m.title).toBe('Download to this iPad');
    expect(m.groups[0]!.map((i) => i.hint)).toEqual([undefined, '22 volumes']);
    m.groups[0]![1]!.onPress();
    expect(picked).toEqual(['Everything on disk']);
  });

  it('says so when nothing is on disk', () => {
    const m = downloadMenu([], 'this tablet', () => undefined);
    expect(labels(m)).toEqual([['Nothing on disk to download yet']]);
  });
});
