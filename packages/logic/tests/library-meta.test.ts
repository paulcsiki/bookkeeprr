import { describe, expect, it } from 'vitest';
import {
  contentTypeLabel,
  seriesMetaLine,
  toContentTypeKey,
  type ContentTypeKey,
  type SeriesMetaInput,
} from '../src';

const base: SeriesMetaInput = {
  contentType: 'manga',
  granularity: 'volume',
  owned: 0,
  total: null,
  status: null,
  primaryFormat: null,
  sizeBytes: null,
};
const line = (o: Partial<SeriesMetaInput>) => seriesMetaLine({ ...base, ...o });

describe('seriesMetaLine', () => {
  it('manga volumes with known total', () => {
    expect(line({ owned: 42, total: 42, status: 'finished' })).toBe('42 / 42 VOLS');
  });
  it('light novel ongoing, unknown total', () => {
    expect(line({ contentType: 'light_novel', owned: 16, total: 0, status: 'releasing' })).toBe(
      '16 VOLS - ONGOING',
    );
  });
  it('chapter granularity', () => {
    expect(line({ granularity: 'chapter', owned: 142, total: 160 })).toBe('142 / 160 CH');
    expect(line({ granularity: 'chapter', owned: 142, total: null })).toBe('142 CH');
  });
  it('comic issues', () => {
    expect(line({ contentType: 'comic', owned: 66 })).toBe('66 ISSUES');
    expect(line({ contentType: 'comic', owned: 1 })).toBe('1 ISSUE');
  });
  it('ebook with format and size', () => {
    expect(
      line({ contentType: 'ebook', owned: 1, primaryFormat: 'EPUB', sizeBytes: 3_984_588 }),
    ).toBe('EPUB - 3.8 MiB');
    expect(
      line({ contentType: 'ebook', owned: 3, primaryFormat: 'EPUB', sizeBytes: 12_582_912 }),
    ).toBe('3 BOOKS - EPUB - 12.0 MiB');
  });
  it('audiobook without size', () => {
    expect(line({ contentType: 'audiobook', owned: 1, primaryFormat: 'M4B' })).toBe('M4B');
  });
  it('falls back to the content type label when empty', () => {
    const all: ContentTypeKey[] = ['manga', 'light_novel', 'comic', 'ebook', 'audiobook'];
    for (const ct of all) {
      expect(line({ contentType: ct })).toBe(contentTypeLabel(ct));
    }
    expect(contentTypeLabel('light_novel')).toBe('LIGHT NOVEL');
  });
});

describe('toContentTypeKey', () => {
  it('maps the mobile short forms to canonical keys', () => {
    expect(toContentTypeKey('novel')).toBe('light_novel');
    expect(toContentTypeKey('audio')).toBe('audiobook');
  });
  it('leaves canonical keys unchanged', () => {
    for (const ct of ['manga', 'light_novel', 'comic', 'ebook', 'audiobook'] as const) {
      expect(toContentTypeKey(ct)).toBe(ct);
    }
  });
});
