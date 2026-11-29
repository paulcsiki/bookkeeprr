import { fireEvent, render, screen } from '@testing-library/react-native';
import { ThemeProvider } from '@/theme/ThemeProvider';
import {
  ClampedSynopsis,
  CreditsLine,
  DetailStats,
  GenreChips,
  StatusLine,
  detailStatsFor,
} from '@/screens/discover/detailParts';

const wrap = async (node: React.ReactNode) => await render(<ThemeProvider>{node}</ThemeProvider>);
const labels = (s: { label: string }[]) => s.map((x) => x.label);

describe('detailStatsFor', () => {
  it('manga shows chapters and volumes', async () => {
    const s = detailStatsFor('manga', { totalChapters: 120, totalVolumes: 14 });
    expect(labels(s)).toEqual(['120 chapters', '14 volumes']);
  });

  it('light novel shows chapters and volumes', async () => {
    const s = detailStatsFor('novel', { totalChapters: 1, totalVolumes: 1 });
    expect(labels(s)).toEqual(['1 chapter', '1 volume']);
  });

  it('comic shows issues', async () => {
    expect(labels(detailStatsFor('comic', { totalIssues: 66, totalChapters: 9 }))).toEqual([
      '66 issues',
    ]);
  });

  it('comic falls back to chapters when there are no issues', async () => {
    expect(labels(detailStatsFor('comic', { totalIssues: null, totalChapters: 40 }))).toEqual([
      '40 chapters',
    ]);
  });

  it('skips null counts', async () => {
    expect(labels(detailStatsFor('manga', { totalChapters: null, totalVolumes: 3 }))).toEqual([
      '3 volumes',
    ]);
  });

  it('ebook and audiobook have no stats', async () => {
    expect(detailStatsFor('ebook', { totalChapters: 3 })).toEqual([]);
    expect(detailStatsFor('audio', { totalVolumes: 3 })).toEqual([]);
  });
});

describe('DetailStats', () => {
  it('renders one mono label per stat', async () => {
    await wrap(
      <DetailStats contentType="manga" detail={{ totalChapters: 120, totalVolumes: 14 }} />,
    );
    expect(screen.getByLabelText('120 chapters')).toBeTruthy();
    expect(screen.getByLabelText('14 volumes')).toBeTruthy();
    expect(screen.getByText('chapters')).toBeTruthy();
    expect(screen.getByText('120')).toBeTruthy();
  });

  it('renders nothing for ebook', async () => {
    await wrap(<DetailStats contentType="ebook" detail={{}} />);
    expect(screen.queryByTestId('detail-stats')).toBeNull();
  });
});

describe('CreditsLine', () => {
  it('joins manga staff with roles', async () => {
    await wrap(
      <CreditsLine
        contentType="manga"
        staff={[
          { name: 'Shin Noah', role: 'Story' },
          { name: 'Raun', role: 'Art' },
        ]}
      />,
    );
    expect(screen.getByText('Shin Noah (Story) - Raun (Art)')).toBeTruthy();
  });

  it('audiobook shows author and narrators', async () => {
    await wrap(<CreditsLine contentType="audio" author="Andy Weir" narrators={['Ray Porter']} />);
    expect(screen.getByText('by Andy Weir - narrated by Ray Porter')).toBeTruthy();
  });

  it('light novel and ebook use "by"; manga and comic show the bare author', async () => {
    await wrap(<CreditsLine contentType="novel" author="Reki" />);
    expect(screen.getByText('by Reki')).toBeTruthy();
    await wrap(<CreditsLine contentType="ebook" author="Weir" />);
    expect(screen.getByText('by Weir')).toBeTruthy();
    await wrap(<CreditsLine contentType="comic" author="Vaughan" />);
    expect(screen.getByText('Vaughan')).toBeTruthy();
  });

  it('renders nothing without credits', async () => {
    await wrap(<CreditsLine contentType="manga" />);
    expect(screen.queryByTestId('detail-credits')).toBeNull();
  });
});

describe('StatusLine', () => {
  it('shows year and uppercased status', async () => {
    await wrap(<StatusLine year={2020} status="releasing" />);
    expect(screen.getByText('2020 - RELEASING')).toBeTruthy();
  });

  it('turns underscores into spaces', async () => {
    await wrap(<StatusLine status="not_yet_released" />);
    expect(screen.getByText('NOT YET RELEASED')).toBeTruthy();
  });

  it('renders nothing when empty', async () => {
    await wrap(<StatusLine />);
    expect(screen.queryByTestId('detail-status')).toBeNull();
  });
});

describe('GenreChips', () => {
  it('caps at 6 chips plus a +N overflow chip', async () => {
    const genres = ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H', 'I'];
    await wrap(<GenreChips genres={genres} />);
    expect(screen.getAllByTestId('genre-chip')).toHaveLength(6);
    expect(screen.getByText('+3')).toBeTruthy();
    expect(screen.queryByText('G')).toBeNull();
  });

  it('uses solid chip fills', async () => {
    await wrap(<GenreChips genres={['A']} />);
    const style = Object.assign({}, ...[screen.getByTestId('genre-chip').props.style].flat());
    expect(style.backgroundColor).not.toMatch(/rgba|#[0-9a-f]{8}$/i);
  });

  it('renders nothing when empty', async () => {
    await wrap(<GenreChips genres={[]} />);
    expect(screen.queryByTestId('genre-chip')).toBeNull();
  });
});

describe('ClampedSynopsis', () => {
  const lines = (n: number) => ({ nativeEvent: { lines: Array.from({ length: n }, () => ({})) } });

  it('hides the toggle when the text fits', async () => {
    await wrap(<ClampedSynopsis text="short" />);
    await fireEvent(
      screen.getByTestId('synopsis-measure', { includeHiddenElements: true }),
      'textLayout',
      lines(3),
    );
    expect(screen.queryByTestId('synopsis-toggle')).toBeNull();
  });

  it('shows Read more when over 5 lines, then toggles', async () => {
    await wrap(<ClampedSynopsis text="long long" />);
    await fireEvent(
      screen.getByTestId('synopsis-measure', { includeHiddenElements: true }),
      'textLayout',
      lines(7),
    );
    expect(screen.getByText('Read more')).toBeTruthy();
    expect(screen.getByTestId('synopsis-text').props.numberOfLines).toBe(5);
    const toggle = screen.getByTestId('synopsis-toggle');
    expect(toggle.props.accessibilityRole).toBe('button');
    expect(toggle.props.accessibilityState).toMatchObject({ expanded: false });
    await fireEvent.press(toggle);
    expect(screen.getByText('Show less')).toBeTruthy();
    expect(screen.getByTestId('synopsis-toggle').props.accessibilityState).toMatchObject({
      expanded: true,
    });
    expect(screen.getByTestId('synopsis-text').props.numberOfLines).toBeUndefined();
  });
});

it('new copy has no en or em dashes', async () => {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const src = require('fs').readFileSync(
    require.resolve('@/screens/discover/detailParts'),
    'utf8',
  ) as string;
  expect(src).not.toMatch(/[–—]/);
});
