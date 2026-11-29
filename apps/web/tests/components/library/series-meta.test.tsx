/** @vitest-environment jsdom */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { render } from '@testing-library/react';
import { SeriesCard } from '@/components/library/SeriesCard';
import { SeriesList } from '@/components/library/SeriesList';
import { cardMetaLine } from '@/components/library/seriesMeta';
import { StatusLegend } from '@/app/(app)/library/StatusLegend';
import type { SeriesRow } from '@/server/db/schema';

function makeSeries(over: Partial<SeriesRow> = {}): SeriesRow {
  return {
    id: 1,
    contentType: 'manga',
    granularity: 'volume',
    titleEnglish: 'Alpha',
    titleRomaji: null,
    titleNative: null,
    status: 'finished',
    totalVolumes: 42,
    coverUrl: null,
    ...over,
  } as unknown as SeriesRow;
}

describe('cardMetaLine', () => {
  it('shows owned / total volumes for manga', () => {
    expect(cardMetaLine(makeSeries(), { owned: 42, total: 42 }, null, null)).toBe('42 / 42 VOLS');
  });

  it('shows format and size for a single ebook', () => {
    const s = makeSeries({ contentType: 'ebook' });
    expect(cardMetaLine(s, { owned: 1, total: 1 }, 'EPUB', 3_984_588)).toBe('EPUB - 3.8 MiB');
  });

  it('falls back to the content type label with no counts, format or size', () => {
    expect(cardMetaLine(makeSeries(), undefined, null, null)).toBe('MANGA');
  });

  it('uses chapter figures for chapter-granularity series, not volume counts', () => {
    const s = makeSeries({
      granularity: 'chapter',
      totalVolumes: 42,
      ownedThroughChapter: 120,
      totalChapters: 200,
    });
    expect(cardMetaLine(s, { owned: 7, total: 42 }, null, null)).toBe('120 / 200 CH');
  });

  it('degrades to the type label for a chapter series with no chapter figures', () => {
    const s = makeSeries({ granularity: 'chapter', totalVolumes: 42 });
    expect(cardMetaLine(s, { owned: 7, total: 42 }, null, null)).toBe('MANGA');
    expect(cardMetaLine({ ...s, status: 'releasing' }, { owned: 7, total: 42 }, null, null)).toBe(
      'ONGOING',
    );
  });
});

describe('chapter files (manga / comics grabbed chapter by chapter)', () => {
  it('a manga with only chapter files counts its chapters, not 0 volumes', () => {
    const s = makeSeries({ totalChapters: 30 });
    expect(cardMetaLine(s, { owned: 0, total: 42, ownedChapters: 12 }, null, null)).toBe(
      '12 / 30 CH',
    );
  });

  it('the card acquisition badge reads Partial, not Missing', () => {
    const s = makeSeries({ totalChapters: 30 });
    const { container } = render(
      <SeriesCard series={s} acquisition={{ owned: 0, total: 42, ownedChapters: 12 }} />,
    );
    expect(container.querySelector('.badge-acq')?.textContent).toBe('Partial');
  });

  it('the list row badge reads Partial too', () => {
    const s = makeSeries({ totalChapters: 30 });
    const { container } = render(
      <SeriesList
        series={[s]}
        acquisition={new Map([[1, { owned: 0, total: 42, ownedChapters: 12 }]])}
      />,
    );
    expect(container.textContent).toContain('Partial');
    expect(container.textContent).not.toContain('Missing');
  });

  it('a chapter-granularity series with no chapter figures keeps its volume badge', () => {
    const s = makeSeries({ granularity: 'chapter' });
    const { container } = render(
      <SeriesCard series={s} acquisition={{ owned: 42, total: 42, ownedChapters: 0 }} />,
    );
    expect(container.querySelector('.badge-acq')?.textContent).toBe('Complete');
  });

  it('ebooks are untouched by chapter counts', () => {
    const s = makeSeries({ contentType: 'ebook' });
    const { container } = render(
      <SeriesCard series={s} acquisition={{ owned: 0, total: 1, ownedChapters: 3 }} />,
    );
    expect(container.querySelector('.badge-acq')?.textContent).toBe('Missing');
  });
});

describe('SeriesList details column', () => {
  it('heads the column Details and leaves status to its own column', () => {
    const s = makeSeries({ status: 'releasing' });
    const { container } = render(
      <SeriesList series={[s]} acquisition={new Map([[1, { owned: 3, total: 10 }]])} />,
    );
    const head = Array.from(container.querySelectorAll('.list-row.head span')).map(
      (el) => el.textContent,
    );
    expect(head).toContain('Details');
    expect(head).not.toContain('Vols');
    const cell = container.querySelector('a.list-row .num') as HTMLElement;
    expect(cell.textContent).toBe('3 / 10 VOLS');
    expect(cell.textContent).not.toContain('ONGOING');
    expect(cell.className).toContain('truncate');
    expect(cell.getAttribute('title')).toBe('3 / 10 VOLS');
  });
});

describe('cardMetaLine omitStatus', () => {
  it('drops the status part', () => {
    const s = makeSeries({ granularity: 'chapter', status: 'releasing' });
    expect(cardMetaLine(s, undefined, null, null, { omitStatus: true })).toBe('MANGA');
  });
});

describe('SeriesCard meta', () => {
  it('renders the meta line inside .meta .sub', () => {
    const { container } = render(<SeriesCard series={makeSeries()} meta="42 / 42 VOLS" />);
    expect(container.querySelector('.meta .sub')?.textContent).toBe('42 / 42 VOLS');
  });
});

describe('StatusLegend', () => {
  it('lists the three statuses with token-coloured dots', () => {
    const { getByText, getAllByTestId } = render(<StatusLegend />);
    for (const l of ['Releasing', 'Hiatus', 'Cancelled']) expect(getByText(l)).toBeTruthy();
    expect(getAllByTestId('legend-dot').map((d) => (d as HTMLElement).style.background)).toEqual([
      'var(--color-ok)',
      'var(--color-warn)',
      'var(--color-err)',
    ]);
  });
});

describe('globals.css .badge-status', () => {
  it('is solid: no alpha and no backdrop-filter', () => {
    const css = readFileSync(join(__dirname, '../../../src/app/globals.css'), 'utf8');
    const block = /\.lib-card \.badge-status \{[^}]*\}/.exec(css)?.[0] ?? '';
    expect(block).not.toBe('');
    expect(block).not.toMatch(/\/ 0\./);
    expect(block).not.toMatch(/backdrop-filter/);
  });
});
