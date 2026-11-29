/** @vitest-environment jsdom */
import { describe, expect, it } from 'vitest';
import { render, screen } from '@testing-library/react';
import { ContinueShelf } from '@/components/library/ContinueShelf';
import type { ContinueItem } from '@/app/(app)/dashboard/data';

function item(overrides: Partial<ContinueItem> = {}): ContinueItem {
  return {
    readableKey: 'manga:vol:8',
    title: 'Berserk',
    contentType: 'manga',
    coverUrl: null,
    pct: 42,
    seriesId: 1,
    readerHref: '/read/v/8',
    positionLabel: 'Vol. 8',
    ...overrides,
  };
}

describe('ContinueShelf', () => {
  it('renders title, content type pill, percent in mono, position label and progress bar', () => {
    render(<ContinueShelf items={[item()]} />);
    expect(screen.getAllByText('Berserk').length).toBeGreaterThan(0);
    expect(screen.getByText('Vol. 8')).toBeTruthy();
    const pct = screen.getByText('42%');
    expect(pct.className).toContain('font-mono');
    expect(screen.getByTestId('minibook-progress')).toBeTruthy();
    expect(screen.getByText(/manga/i)).toBeTruthy();
    expect(screen.getByText(/continue reading/i)).toBeTruthy();
  });

  it('links each tile to the reader, falling back to the series page', () => {
    render(
      <ContinueShelf
        items={[item(), item({ readableKey: 'k2', title: 'Other', readerHref: null, seriesId: 5 })]}
      />,
    );
    const hrefs = screen.getAllByRole('link').map((a) => a.getAttribute('href'));
    expect(hrefs).toContain('/read/v/8');
    expect(hrefs).toContain('/library/5');
  });

  it('renders nothing for an empty list', () => {
    const { container } = render(<ContinueShelf items={[]} />);
    expect(container.innerHTML).toBe('');
  });

  it('See all links to the dashboard', () => {
    render(<ContinueShelf items={[item()]} />);
    const link = screen.getByRole('link', { name: /see all/i });
    expect(link.getAttribute('href')).toBe('/dashboard');
  });
});
