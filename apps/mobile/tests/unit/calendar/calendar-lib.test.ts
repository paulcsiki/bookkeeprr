import { unitLabelBesideTitle } from '@/lib/calendar';
import type { CalendarEntry } from '@/api/schemas';

function entry(over: Partial<CalendarEntry>): CalendarEntry {
  return {
    date: '2026-06-15',
    volumeId: 1,
    volumeNumber: 51,
    volumeTitle: null,
    seriesId: 1,
    seriesTitle: 'Saga',
    contentType: 'comic',
    coverUrl: null,
    author: null,
    publisher: null,
    monitoring: 'all',
    onDisk: false,
    download: null,
    ...over,
  };
}

describe('unitLabelBesideTitle', () => {
  it('labels comics as an issue number', () => {
    expect(unitLabelBesideTitle(entry({ contentType: 'comic', volumeNumber: 51 }))).toBe('#51');
  });

  it('labels manga and novels as a volume', () => {
    expect(unitLabelBesideTitle(entry({ contentType: 'manga', volumeNumber: 3 }))).toBe('Vol. 3');
    expect(unitLabelBesideTitle(entry({ contentType: 'novel', volumeNumber: 7 }))).toBe('Vol. 7');
  });

  it('drops the label when it would repeat the series title (audiobook)', () => {
    const e = entry({ contentType: 'audio', seriesTitle: 'Dune', volumeTitle: null });
    expect(unitLabelBesideTitle(e)).toBeNull();
  });

  it('keeps an audiobook volume title that differs from the series title', () => {
    const e = entry({ contentType: 'audio', seriesTitle: 'Dune', volumeTitle: 'Part One' });
    expect(unitLabelBesideTitle(e)).toBe('Part One');
  });
});
