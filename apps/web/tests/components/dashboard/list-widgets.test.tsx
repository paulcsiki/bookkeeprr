/** @vitest-environment jsdom */
import { describe, expect, it } from 'vitest';
import { render, screen } from '@testing-library/react';
import { FeedWidget } from '@/components/dashboard/widgets/FeedWidget';
import { ReleasesWidget } from '@/components/dashboard/widgets/ReleasesWidget';
import { RecentWidget } from '@/components/dashboard/widgets/RecentWidget';
import type { ActivityFeedItem } from '@/server/db/activity-events';

function ev(id: number, kind: string, userId: number | null): ActivityFeedItem {
  return {
    id,
    userId,
    kind,
    seriesId: 10 + id,
    volumeId: null,
    meta: {},
    createdAt: new Date(Date.now() - 3600_000),
    seriesTitle: `Series ${id}`,
    coverUrl: null,
    contentType: 'manga',
    volumeNumber: null,
    volumeTitle: null,
  } as ActivityFeedItem;
}

describe('FeedWidget', () => {
  it('renders solid verb pills, the actor and a bot tile for system events', () => {
    render(
      <FeedWidget
        items={[ev(1, 'finished', 7), ev(2, 'grabbed', null)]}
        actorFor={(id) => (id === 7 ? { name: 'Ann', avatarUrl: null } : null)}
        multiMember
      />,
    );
    const verbs = screen.getAllByTestId('feed-verb');
    expect(verbs.map((v) => v.textContent)).toEqual(['Finished', 'Grabbed']);
    expect(verbs[0]!.style.background).toBe('var(--color-ok)');
    expect(screen.getByText('Ann')).toBeTruthy();
    expect(screen.getByText('bookkeeprr')).toBeTruthy();
    expect(screen.getByRole('link', { name: /Series 1/ }).getAttribute('href')).toBe('/library/11');
  });

  it("the actor is not a link: other members' profiles are private", () => {
    render(
      <FeedWidget
        items={[ev(1, 'finished', 7), ev(2, 'grabbed', null)]}
        actorFor={(id) => (id === 7 ? { name: 'Ann', avatarUrl: null } : null)}
        multiMember
      />,
    );
    expect(screen.getByText('Ann')).toBeTruthy();
    expect(screen.queryByRole('link', { name: /Ann/ })).toBeNull();
    expect(document.querySelector('a[href^="/profile/"]')).toBeNull();
    expect(screen.queryByRole('link', { name: /bookkeeprr/ })).toBeNull();
  });

  it('solo empty state offers invites', () => {
    render(<FeedWidget items={[]} actorFor={() => null} multiMember={false} />);
    expect(screen.getByText('No recent activity')).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Invite members' })).toBeTruthy();
  });
});

describe('ReleasesWidget', () => {
  it('renders a date tile (filled when soon) and a solid type pill', () => {
    render(
      <ReleasesWidget
        items={[
          {
            seriesId: 1,
            volumeId: 2,
            title: 'Frieren',
            contentType: 'manga',
            coverUrl: null,
            date: '2026-11-21',
            whenLabel: 'Tomorrow',
            detail: 'Vol. 14',
            soon: true,
          },
        ]}
      />,
    );
    const tile = screen.getByTestId('release-date');
    expect(tile.textContent).toBe('Nov21');
    expect(tile.className).toContain('bg-primary');
    expect(screen.getByText('Tomorrow')).toBeTruthy();
    expect(document.querySelector('[data-variant="solid"]')?.textContent).toBe('Manga');
  });
});

describe('RecentWidget', () => {
  it('rail tiles carry a solid pill and the icon cover fallback', () => {
    render(
      <RecentWidget
        items={[
          {
            seriesId: 4,
            title: 'Dune',
            contentType: 'ebook',
            coverUrl: null,
            author: 'Frank Herbert',
            addedAt: new Date(Date.now() - 2 * 86_400_000).toISOString(),
          },
        ]}
      />,
    );
    expect(screen.getByText('Frank Herbert')).toBeTruthy();
    expect(screen.getByText('2d ago')).toBeTruthy();
    expect(screen.getByTestId('cover-fallback-icon')).toBeTruthy();
    expect(document.querySelector('[data-variant="solid"]')?.textContent).toBe('eBook');
  });

  it('empty library offers Discover and a folder scan', () => {
    render(<RecentWidget items={[]} />);
    expect(screen.getByRole('link', { name: /Discover series/ }).getAttribute('href')).toBe(
      '/discover',
    );
    expect(screen.getByRole('link', { name: 'Scan a folder' }).getAttribute('href')).toBe(
      '/library/import',
    );
  });
});
