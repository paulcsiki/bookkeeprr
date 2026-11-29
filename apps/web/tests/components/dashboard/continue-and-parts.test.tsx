/** @vitest-environment jsdom */
import { describe, expect, it } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import { Clock } from 'lucide-react';
import { ContinueWidget } from '@/components/dashboard/widgets/ContinueWidget';
import { Delta, StatStrip } from '@/components/dashboard/widgets/parts';
import type { ContinueItem } from '@/app/(app)/dashboard/data';

function item(i: number, over: Partial<ContinueItem> = {}): ContinueItem {
  return {
    readableKey: `k${i}`,
    title: `Title ${i}`,
    contentType: 'manga',
    coverUrl: null,
    pct: 40 + i,
    seriesId: 100 + i,
    readerHref: `/read/v/${i}`,
    positionLabel: `Vol. ${i}`,
    lastReadAt: new Date(Date.now() - 2 * 3600_000).toISOString(),
    ...over,
  };
}

describe('ContinueWidget', () => {
  it('centres the Up next hero vertically and links Resume + Series', () => {
    render(<ContinueWidget items={[item(1), item(2)]} />);
    const hero = screen.getByTestId('continue-hero');
    expect(hero.className).toContain('items-center');
    expect(within(hero).getByText('Up next')).toBeTruthy();
    expect(within(hero).getByText('Vol. 1 · 2h ago')).toBeTruthy();
    expect(
      within(hero)
        .getByRole('link', { name: /Resume reading/ })
        .getAttribute('href'),
    ).toBe('/read/v/1');
    expect(within(hero).getByRole('link', { name: 'Series' }).getAttribute('href')).toBe(
      '/library/101',
    );
  });

  it('audiobook hero says Resume listening', () => {
    render(<ContinueWidget items={[item(1, { contentType: 'audiobook' })]} />);
    expect(screen.getByRole('link', { name: /Resume listening/ })).toBeTruthy();
  });

  it('says Open, not Resume, when the hero falls back to the series page', () => {
    render(<ContinueWidget items={[item(1, { readerHref: null })]} />);
    const hero = within(screen.getByTestId('continue-hero'));
    expect(hero.queryByRole('link', { name: /Resume/ })).toBeNull();
    expect(hero.getByRole('link', { name: 'Open' }).getAttribute('href')).toBe('/library/101');
  });

  it('shelf shows the rest with a count and a discover tile when short', () => {
    render(<ContinueWidget items={[item(1), item(2), item(3)]} />);
    expect(screen.getByText('Also in progress')).toBeTruthy();
    expect(screen.getByRole('link', { name: /Title 2/ }).getAttribute('href')).toBe('/read/v/2');
    expect(screen.getByRole('link', { name: /Find something new/ }).getAttribute('href')).toBe(
      '/discover',
    );
    // Shelf pills are solid; covers with no image use the icon fallback.
    expect(document.querySelectorAll('[data-variant="solid"]').length).toBe(3);
    expect(screen.getAllByTestId('cover-fallback-icon').length).toBe(3);
  });

  it('empty state offers the library', () => {
    render(<ContinueWidget items={[]} />);
    expect(screen.getByText('Nothing in progress')).toBeTruthy();
    expect(screen.getByRole('link', { name: /Open library/ }).getAttribute('href')).toBe(
      '/library',
    );
  });
});

describe('StatStrip', () => {
  it('gives every tile the same fixed-height delta row so values align', () => {
    render(
      <StatStrip
        tiles={[
          { icon: Clock, label: 'Time read', value: '2h', delta: -12, deltaNote: 'vs last week' },
          { label: 'Streak', value: 3, unit: 'days', hint: 'best 9 days' },
          { label: 'Finished', value: 0 },
        ]}
      />,
    );
    const rows = screen.getAllByTestId('stat-delta-row');
    expect(rows).toHaveLength(3);
    for (const r of rows) expect(r.className).toContain('h-[18px]');
    expect(screen.getByText('vs last week')).toBeTruthy();
    expect(screen.getByText('best 9 days')).toBeTruthy();
  });
});

describe('Delta', () => {
  it('is a solid pill: ok fill when up, err fill when down', () => {
    const { rerender } = render(<Delta value={12} />);
    expect(screen.getByTestId('delta').style.background).toBe('var(--color-ok)');
    expect(screen.getByTestId('delta').textContent).toBe('12%');
    rerender(<Delta value={-5} />);
    expect(screen.getByTestId('delta').style.background).toBe('var(--color-err)');
    expect(screen.getByTestId('delta').textContent).toBe('5%');
  });
});
