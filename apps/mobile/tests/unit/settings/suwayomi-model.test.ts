import {
  CONFIDENT_SCORE,
  confidentLinks,
  kitType,
  linkSourceOptions,
  moveSource,
  ORIGIN,
  parseThrough,
  scorePercent,
  sourceRows,
} from '@/features/settings/suwayomi/model';
import type { SuwayomiLinkItem, SuwayomiSource } from '@/api/schemas/suwayomi';

const link = (over: Partial<SuwayomiLinkItem>): SuwayomiLinkItem => ({
  id: 1,
  seriesId: 1,
  sourceId: '1',
  sourceName: 'MangaDex',
  mangaId: 1,
  mangaTitle: 'X',
  chapterCount: 1,
  status: 'proposed',
  score: 0.95,
  brokenReason: null,
  lastCheckedAt: null,
  series: { id: 1, title: 'X', contentType: 'manga', granularity: 'chapter', coverUrl: null },
  needsGranularityChoice: false,
  matchReason: null,
  ...over,
});
const src = (id: string, name: string, over: Partial<SuwayomiSource> = {}): SuwayomiSource => ({
  id,
  displayName: name,
  lang: 'en',
  isNsfw: false,
  ...over,
});

describe('links', () => {
  it('confident means 90% or more with no volume question open', () => {
    expect(CONFIDENT_SCORE).toBe(0.9);
    const rows = [
      link({ id: 1, score: 0.9 }),
      link({ id: 2, score: 0.89 }),
      link({ id: 3, score: null }),
      link({ id: 4, score: 0.99, needsGranularityChoice: true }),
    ];
    expect(confidentLinks(rows).map((l) => l.id)).toEqual([1]);
  });

  it('turns a score into a rounded percentage, or nothing for a manual pick', () => {
    expect(scorePercent(0.974)).toBe(97);
    expect(scorePercent(null)).toBeNull();
  });

  it('maps the API content type names to the app', () => {
    expect(kitType('light_novel')).toBe('novel');
    expect(kitType('audiobook')).toBe('audio');
    expect(kitType('comic')).toBe('comic');
  });
});

describe('parseThrough', () => {
  it('accepts blank, whole and decimal chapters, and rejects the rest', () => {
    expect(parseThrough('')).toEqual({ ok: true });
    expect(parseThrough(' 182 ')).toEqual({ ok: true, value: 182 });
    expect(parseThrough('12,5')).toEqual({ ok: true, value: 12.5 });
    expect(parseThrough('abc').ok).toBe(false);
    expect(parseThrough('-3').ok).toBe(false);
  });
});

describe('preferred sources', () => {
  const installed = [
    src('0', 'Local source'),
    src('1', 'MangaDex'),
    src('2', 'Comick'),
    src('3', 'Asura'),
  ];

  it('lists the chosen sources first in order, then the rest, and never Local', () => {
    const rows = sourceRows(
      [
        { id: '2', name: 'old name' },
        { id: '9', name: 'Gone' },
      ],
      installed,
    );
    expect(rows.map((r) => [r.id, r.name, r.on, r.index])).toEqual([
      ['2', 'Comick', true, 0],
      ['9', 'Gone', true, 1],
      ['1', 'MangaDex', false, -1],
      ['3', 'Asura', false, -1],
    ]);
  });

  it('shows the saved choice while the installed list is not loaded', () => {
    expect(sourceRows([{ id: '1', name: 'MangaDex' }], undefined)).toHaveLength(1);
  });

  it('moves a source up or down and stops at the ends', () => {
    expect(moveSource(['a', 'b', 'c'], 1, -1)).toEqual(['b', 'a', 'c']);
    expect(moveSource(['a', 'b', 'c'], 1, 1)).toEqual(['a', 'c', 'b']);
    expect(moveSource(['a', 'b'], 0, -1)).toEqual(['a', 'b']);
    expect(moveSource(['a', 'b'], 1, 1)).toEqual(['a', 'b']);
  });

  it('link chips put the preferred sources first', () => {
    expect(linkSourceOptions([{ id: '3', name: 'Asura' }], installed).map((o) => o.id)).toEqual([
      '3',
      '1',
      '2',
    ]);
  });
});

describe('ORIGIN', () => {
  it('compares addresses by origin', () => {
    expect(ORIGIN('http://a:4567/x')).toBe('http://a:4567');
    expect(ORIGIN('not a url')).toBeNull();
  });
});
