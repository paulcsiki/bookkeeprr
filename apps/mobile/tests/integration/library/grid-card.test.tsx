import { fireEvent, render, screen, waitFor, within } from '@testing-library/react-native';
import { AccessibilityInfo, StyleSheet } from 'react-native';
import type { ReactElement } from 'react';
import { ThemeProvider, useTokens } from '@/theme/ThemeProvider';
import { AuthProvider } from '@/auth/AuthContext';
import { GridCard } from '@/features/library/GridCard';
import { ListRow } from '@/features/library/ListRow';
import { GroupCard, GroupListRow, GroupStripTile } from '@/features/library/GroupTile';
import { BookCard, BookListRow } from '@/features/library/BookTile';
import type { BookSeriesSummary } from '@/api/schemas/book-series';
import type { SeriesSummary } from '@/api/schemas';

jest.mock('@/auth/token-store', () => ({
  tokenStore: {
    load: jest.fn().mockResolvedValue({
      serverUrl: 'https://srv',
      token: 't',
      refreshToken: 'r',
      expiresAt: '2099-01-01T00:00:00Z',
      certFingerprint: null,
    }),
    save: jest.fn(),
    clear: jest.fn(),
  },
}));

const series: SeriesSummary = {
  id: 5,
  title: 'Berserk',
  contentType: 'manga',
  coverUrl: null,
  monitored: true,
  volumes: 10,
  downloaded: 4,
  status: 'releasing',
  groupId: null,
  groupPath: '',
};

let tokens: ReturnType<typeof useTokens>;
function Capture() {
  tokens = useTokens();
  return null;
}

async function wrap(ui: ReactElement) {
  return render(
    <ThemeProvider>
      <AuthProvider>
        <Capture />
        {ui}
      </AuthProvider>
    </ThemeProvider>,
  );
}

describe('GridCard', () => {
  it('partial: warn dot top-right, short footer, no cover pill', async () => {
    await wrap(<GridCard series={series} onPress={() => {}} />);
    expect(screen.getByTestId('grid-card-dot-5').props.accessibilityLabel).toBe('Missing');
    expect(screen.getByText('40% on disk')).toBeTruthy();
    expect(screen.queryByTestId('grid-card-health-5')).toBeNull();
    // No counts and no publication status on cards.
    expect(screen.queryByText('4 / 10')).toBeNull();
    expect(screen.queryByText('Ongoing')).toBeNull();
  });

  it('wide grids use the full wording', async () => {
    await wrap(<GridCard series={series} narrow={false} onPress={() => {}} />);
    expect(screen.getByText('6 missing · 40%')).toBeTruthy();
  });

  it('a live download shows a solid info pill and "Grabbing NN%"', async () => {
    await wrap(<GridCard series={series} downloadProgress={0.42} onPress={() => {}} />);
    expect(screen.getByText('42%')).toBeTruthy();
    expect(screen.getByText('Grabbing 42%')).toBeTruthy();
    const badge = screen.getByTestId('grid-card-badge-5');
    expect(StyleSheet.flatten(badge.props.style).backgroundColor).toBe(tokens.info);
    expect(screen.getByTestId('grid-card-dot-5').props.accessibilityLabel).toBe('Downloading');
  });

  it('error shows the err pill and "Grab failed"', async () => {
    await wrap(<GridCard series={{ ...series, health: 'error' }} onPress={() => {}} />);
    expect(screen.getByText('Error')).toBeTruthy();
    expect(screen.getByText('Grab failed')).toBeTruthy();
  });

  it('complete: no pill; finished tick is primary; not monitored and on-phone markers show', async () => {
    await wrap(
      <GridCard
        series={{ ...series, downloaded: 10, monitored: false, readState: 'finished' }}
        onPhone
        onPress={() => {}}
      />,
    );
    expect(screen.queryByTestId('grid-card-health-5')).toBeNull();
    expect(screen.getByText('Complete')).toBeTruthy();
    expect(screen.getByLabelText('Not monitored')).toBeTruthy();
    expect(screen.getByLabelText('On this iPhone')).toBeTruthy();
    const tick = screen.getByLabelText('Finished');
    expect(StyleSheet.flatten(tick.props.style).backgroundColor).toBe(tokens.primary);
  });

  it('ebooks say On disk', async () => {
    await wrap(
      <GridCard
        series={{ ...series, contentType: 'ebook', volumes: 1, downloaded: 1 }}
        onPress={() => {}}
      />,
    );
    expect(screen.getByText('On disk')).toBeTruthy();
  });

  it('new this week: NEW chip, static ring and a ripple', async () => {
    const fresh = { ...series, newestReleaseAt: '2026-11-21T10:00:00Z', newestLabel: 'Vol 14' };
    await wrap(<GridCard series={fresh} onPress={() => {}} />);
    expect(screen.getByTestId('grid-card-new-5')).toBeTruthy();
    expect(screen.getByTestId('grid-card-dot-5-ring')).toBeTruthy();
    expect(screen.getByTestId('grid-card-dot-5-ripple')).toBeTruthy();
    expect(screen.getByTestId('grid-card-5').props.accessibilityLabel).toBe(
      'Berserk, Manga, 6 missing · 40%, new this week: Vol 14',
    );
  });

  it('new and unmonitored: the phone grid drops the NEW chip, the ring stays', async () => {
    const fresh = {
      ...series,
      monitored: false,
      newestReleaseAt: '2026-11-21T10:00:00Z',
      newestLabel: 'Vol 14',
    };
    await wrap(<GridCard series={fresh} onPress={() => {}} />);
    expect(screen.queryByTestId('grid-card-new-5')).toBeNull();
    expect(screen.getByTestId('grid-card-dot-5-ring')).toBeTruthy();
    expect(screen.getByLabelText('Not monitored')).toBeTruthy();
    expect(screen.getByTestId('grid-card-5').props.accessibilityLabel).toBe(
      'Berserk, Manga, 6 missing · 40%, new this week: Vol 14, not monitored',
    );
  });

  it('new and unmonitored on a wide grid keeps the NEW chip', async () => {
    const fresh = { ...series, monitored: false, newestReleaseAt: '2026-11-21T10:00:00Z' };
    await wrap(<GridCard series={fresh} narrow={false} onPress={() => {}} />);
    expect(screen.getByTestId('grid-card-new-5')).toBeTruthy();
  });

  it('reduce motion: static ring only, no ripple', async () => {
    jest.mocked(AccessibilityInfo.isReduceMotionEnabled).mockResolvedValueOnce(true);
    const fresh = { ...series, newestReleaseAt: '2026-11-21T10:00:00Z', newestLabel: 'Vol 14' };
    await wrap(<GridCard series={fresh} onPress={() => {}} />);
    await waitFor(() => expect(screen.queryByTestId('grid-card-dot-5-ripple')).toBeNull());
    expect(screen.getByTestId('grid-card-dot-5-ring')).toBeTruthy();
  });

  it('small covers drop the NEW chip; the ring carries it', async () => {
    const fresh = { ...series, newestReleaseAt: '2026-11-21T10:00:00Z', newestLabel: 'Vol 14' };
    await wrap(<GridCard series={fresh} compact onPress={() => {}} />);
    expect(screen.queryByTestId('grid-card-new-5')).toBeNull();
    expect(screen.getByTestId('grid-card-dot-5-ring')).toBeTruthy();
  });

  it('the type pill hides while one content type is selected', async () => {
    await wrap(<GridCard series={series} showType={false} onPress={() => {}} />);
    expect(screen.queryByTestId('type-pill-manga')).toBeNull();
  });

  it('Read button is a sibling of the card: tap opens the reader, not the series', async () => {
    const onPress = jest.fn();
    const onRead = jest.fn();
    await wrap(<GridCard series={series} onPress={onPress} onRead={onRead} />);
    const card = screen.getByTestId('grid-card-5');
    const read = screen.getByTestId('grid-card-read-5');
    // Not nested: the Read button is not inside the card's tap target.
    expect(within(card).queryByTestId('grid-card-read-5')).toBeNull();
    expect(read.props.accessibilityLabel).toBe('Read: Berserk');
    await fireEvent.press(read);
    expect(onRead).toHaveBeenCalledTimes(1);
    expect(onPress).not.toHaveBeenCalled();
    await fireEvent.press(card);
    expect(onPress).toHaveBeenCalledTimes(1);
    expect(onRead).toHaveBeenCalledTimes(1);
  });

  it('Read button verbs follow the content type and reading state', async () => {
    await wrap(
      <GridCard
        series={{
          ...series,
          contentType: 'audio',
          volumes: 1,
          downloaded: 1,
          readState: 'reading',
        }}
        onPress={() => {}}
        onRead={() => {}}
      />,
    );
    expect(screen.getByTestId('grid-card-read-5').props.accessibilityLabel).toBe(
      'Resume listening: Berserk',
    );
  });

  it('no Read button with nothing on disk', async () => {
    await wrap(
      <GridCard series={{ ...series, downloaded: 0 }} onPress={() => {}} onRead={() => {}} />,
    );
    expect(screen.queryByTestId('grid-card-read-5')).toBeNull();
  });

  it('no Read button in selection mode', async () => {
    await wrap(<GridCard series={series} selected={false} onPress={() => {}} onRead={() => {}} />);
    expect(screen.queryByTestId('grid-card-read-5')).toBeNull();
  });

  it('status dot carries a glyph per state', async () => {
    await wrap(<GridCard series={{ ...series, health: 'error' }} onPress={() => {}} />);
    expect(screen.getByTestId('grid-card-dot-5').props.accessibilityLabel).toBe('Error');
  });

  it('shows the group path in flat mode', async () => {
    await wrap(<GridCard series={series} groupPath="Shonen / Classics" onPress={() => {}} />);
    expect(screen.getByText('Shonen / Classics')).toBeTruthy();
  });

  it('marks selection for Android contextual selection', async () => {
    await wrap(<GridCard series={series} selected onPress={() => {}} />);
    expect(screen.getByTestId('grid-card-5').props.accessibilityState).toEqual({ selected: true });
  });
});

describe('ListRow', () => {
  it('keeps counts and the health badge, with the dot and publication status', async () => {
    await wrap(<ListRow series={{ ...series, downloaded: 0 }} onPress={() => {}} />);
    expect(screen.getByTestId('type-pill-manga')).toBeTruthy();
    expect(screen.getByText('0 / 10 vols')).toBeTruthy();
    expect(screen.getByText('Missing')).toBeTruthy();
    expect(screen.getByText('Ongoing')).toBeTruthy();
    expect(screen.getByTestId('list-row-dot-5')).toBeTruthy();
    const row = screen.getByTestId('list-row-5');
    expect(row.props.accessibilityLabel).toBe('Berserk, Manga, Not on disk');
  });

  it('shows "NEW · Vol 14" after the title', async () => {
    await wrap(
      <ListRow
        series={{ ...series, newestReleaseAt: '2026-11-21T10:00:00Z', newestLabel: 'Vol 14' }}
        onPress={() => {}}
      />,
    );
    expect(screen.getByTestId('list-row-new-5')).toBeTruthy();
    expect(screen.getByText(' · Vol 14')).toBeTruthy();
    expect(screen.getByTestId('list-row-dot-5-ring')).toBeTruthy();
  });
});

describe('Group tiles', () => {
  const group = {
    id: 3,
    name: 'Shonen',
    parentId: null,
    path: 'Shonen',
    seriesCount: 2,
    subgroupCount: 1,
  };
  it('grid card shows the name, counts and an empty fan', async () => {
    await wrap(<GroupCard group={group} fan={[]} subline="Empty" onPress={() => {}} />);
    expect(screen.getByTestId('group-row-3')).toBeTruthy();
    expect(screen.getByText('EMPTY')).toBeTruthy();
  });
  it('strip tile opens on tap and has a visible menu button (admins)', async () => {
    const onPress = jest.fn();
    const onMenu = jest.fn();
    await wrap(
      <GroupStripTile
        group={group}
        fan={[]}
        subline="2 series"
        onPress={onPress}
        onMenu={onMenu}
      />,
    );
    await fireEvent.press(screen.getByTestId('group-row-3'));
    expect(onPress).toHaveBeenCalled();
    await fireEvent.press(screen.getByTestId('group-menu-3'));
    expect(onMenu).toHaveBeenCalled();
    expect(screen.getByTestId('group-menu-3').props.accessibilityLabel).toBe(
      'Actions for group Shonen',
    );
  });
  it('strip tile without actions has no menu button (members)', async () => {
    await wrap(<GroupStripTile group={group} fan={[]} subline="2 series" onPress={() => {}} />);
    expect(screen.queryByTestId('group-menu-3')).toBeNull();
  });
  it('list row prefixes the counts with Group', async () => {
    await wrap(<GroupListRow group={group} subline="1 group · 2 series" onPress={() => {}} />);
    expect(screen.getByText('Group · 1 group · 2 series')).toBeTruthy();
  });
});

describe('Book tiles', () => {
  const book: BookSeriesSummary = {
    id: 9,
    name: 'The Expanse',
    contentType: 'ebook',
    coverUrl: null,
    totalBooks: 9,
    memberCount: 2,
    source: 'manual',
  };
  const member = (id: number, downloaded: number): SeriesSummary => ({
    ...series,
    id,
    contentType: 'ebook',
    volumes: 1,
    downloaded,
  });
  it('card keeps the books pill and derives its dot and footer from members', async () => {
    await wrap(<BookCard book={book} members={[member(1, 1), member(2, 1)]} onPress={() => {}} />);
    expect(screen.getByTestId('book-series-row-9')).toBeTruthy();
    expect(screen.getByText('2')).toBeTruthy();
    expect(screen.getByText('22% on disk')).toBeTruthy();
    expect(screen.getByTestId('book-card-dot-9').props.accessibilityLabel).toBe('Missing');
    expect(screen.getByTestId('book-series-row-9').props.accessibilityLabel).toBe(
      'The Expanse, book series, 7 missing · 22%, 2 of 9 books',
    );
  });
  it('card is complete when every book is on disk', async () => {
    await wrap(
      <BookCard
        book={{ ...book, totalBooks: 2 }}
        members={[member(1, 1), member(2, 1)]}
        onPress={() => {}}
      />,
    );
    expect(screen.getByText('Complete')).toBeTruthy();
    expect(screen.getByTestId('book-card-dot-9').props.accessibilityLabel).toBe('Complete');
  });
  it('list row says how many books', async () => {
    await wrap(<BookListRow book={book} members={[]} onPress={() => {}} />);
    expect(screen.getByText('Book series · 2 books')).toBeTruthy();
  });
});
