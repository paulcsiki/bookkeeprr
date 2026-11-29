import { seriesMetaLine, seriesStatus, seriesAcquisition } from '@/features/library/seriesMeta';
import type { SeriesSummary } from '@/api/schemas';

function row(o: Partial<SeriesSummary> = {}): SeriesSummary {
  return {
    id: 1,
    title: 'T',
    contentType: 'manga',
    coverUrl: null,
    monitored: true,
    volumes: 0,
    downloaded: 0,
    groupId: null,
    groupPath: '',
    ...o,
  };
}

describe('seriesMetaLine', () => {
  it('manga volumes owned / total', () => {
    expect(
      seriesMetaLine(row({ volumes: 42, downloaded: 42, totalVolumes: 42, status: 'finished' })),
    ).toBe('42 / 42 VOLS');
  });

  it('prefers totalVolumes over the tracked volume count', () => {
    expect(seriesMetaLine(row({ volumes: 10, downloaded: 4, totalVolumes: 27 }))).toBe(
      '4 / 27 VOLS',
    );
  });

  it('novel releasing shows ONGOING', () => {
    expect(
      seriesMetaLine(
        row({ contentType: 'novel', volumes: 16, downloaded: 16, status: 'releasing' }),
      ),
    ).toContain('ONGOING');
  });

  it('ebook shows format and size', () => {
    expect(
      seriesMetaLine(
        row({
          contentType: 'ebook',
          volumes: 1,
          downloaded: 1,
          primaryFormat: 'EPUB',
          sizeBytes: 3_984_588,
        }),
      ),
    ).toBe('EPUB - 3.8 MiB');
  });

  it('chapter granularity counts chapters, not volumes', () => {
    expect(
      seriesMetaLine(
        row({
          volumes: 12,
          downloaded: 12,
          granularity: 'chapter',
          ownedThroughChapter: 120.5,
          totalChapters: 200,
        }),
      ),
    ).toBe('120 / 200 CH');
  });

  it('old-server row with no new fields never prints undefined', () => {
    const line = seriesMetaLine(row());
    expect(line).toBe('MANGA');
    expect(line).not.toContain('undefined');
    expect(seriesMetaLine(row({ volumes: 5, downloaded: 2 }))).toBe('2 / 5 VOLS');
  });
});

describe('seriesStatus (publication)', () => {
  it('maps releasing/hiatus/cancelled', () => {
    expect(seriesStatus(row({ status: 'releasing' }))).toBe('ok');
    expect(seriesStatus(row({ status: 'hiatus' }))).toBe('warn');
    expect(seriesStatus(row({ status: 'cancelled' }))).toBe('err');
  });

  it('falls back to info for finished, unknown or missing status', () => {
    expect(seriesStatus(row({ status: 'finished' }))).toBe('info');
    expect(seriesStatus(row({ status: 'weird-new-value' }))).toBe('info');
    expect(seriesStatus(row())).toBe('info');
  });
});

describe('seriesAcquisition', () => {
  it('missing / partial / complete from owned vs total', () => {
    expect(seriesAcquisition(row({ volumes: 10, downloaded: 0 }))).toBe('missing');
    expect(seriesAcquisition(row({ volumes: 10, downloaded: 4 }))).toBe('partial');
    expect(seriesAcquisition(row({ volumes: 10, downloaded: 10 }))).toBe('complete');
    expect(seriesAcquisition(row({ volumes: 0, downloaded: 1 }))).toBe('partial');
    expect(seriesAcquisition(row({ volumes: 0, downloaded: 0 }))).toBe('missing');
  });
});
