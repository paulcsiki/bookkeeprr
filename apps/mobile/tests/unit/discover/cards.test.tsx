import { fireEvent, screen } from '@testing-library/react-native';
import { Text } from 'react-native';
import { AuthProvider } from '@/auth/AuthContext';
import { HitCard, hitMeta } from '@/features/discover/HitCard';
import { ShelfRail } from '@/features/discover/ShelfRail';
import { Riffle } from '@/features/discover/Riffle';
import { renderKit, styleOf, T } from '../components/kit/helpers';

jest.mock('@/auth/token-store', () => ({
  tokenStore: { load: jest.fn().mockResolvedValue(null), save: jest.fn(), clear: jest.fn() },
}));

const HIT = {
  contentType: 'manga' as const,
  sourceId: 's1',
  title: 'Chainsaw Man',
  year: 2018,
  detail: '19 vols',
  coverUrl: null,
};

function card(state: 'idle' | 'adding' | 'added' | 'error') {
  const onOpen = jest.fn();
  const onQuick = jest.fn();
  return {
    onOpen,
    onQuick,
    ui: (
      <AuthProvider>
        <HitCard h={HIT} state={state} onOpen={onOpen} onQuick={onQuick} width={124} />
      </AuthProvider>
    ),
  };
}

describe('HitCard', () => {
  it('idle: cover opens the detail, + quick-adds', async () => {
    const c = card('idle');
    await renderKit(c.ui);
    expect(screen.getAllByText('Chainsaw Man').length).toBeGreaterThan(0);
    expect(screen.getByText('2018 · 19 vols')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('discover-add-s1'));
    expect(c.onOpen).toHaveBeenCalled();
    await fireEvent.press(screen.getByLabelText('Add Chainsaw Man with your defaults'));
    expect(c.onQuick).toHaveBeenCalled();
    expect(styleOf(screen.getByTestId('discover-quickadd-s1')).backgroundColor).toBe(T.primary);
  });

  it('error: the + turns into a red retry', async () => {
    const c = card('error');
    await renderKit(c.ui);
    const btn = screen.getByLabelText('Retry adding Chainsaw Man');
    expect(styleOf(btn).backgroundColor).toBe(T.err);
  });

  it('adding: the button is busy and disabled', async () => {
    const c = card('adding');
    await renderKit(c.ui);
    await fireEvent.press(screen.getByTestId('discover-quickadd-s1'));
    expect(c.onQuick).not.toHaveBeenCalled();
  });

  it('added: In library badge, no quick add', async () => {
    const c = card('added');
    await renderKit(c.ui);
    expect(screen.getByTestId('discover-inlib-s1')).toBeTruthy();
    expect(screen.getByText('In library')).toBeTruthy();
    expect(screen.queryByTestId('discover-quickadd-s1')).toBeNull();
  });

  it('meta drops a repeated leading year from the provider detail', () => {
    expect(hitMeta({ ...HIT, year: 2022, detail: '2022 · RELEASING' })).toBe('2022 · RELEASING');
    expect(hitMeta({ ...HIT, year: 2022, detail: '2022', author: 'A' })).toBe('2022 · A');
  });

  it('meta falls back to the author', () => {
    expect(hitMeta({ ...HIT, detail: null, author: 'Fujimoto' })).toBe('2018 · Fujimoto');
  });
});

describe('ShelfRail', () => {
  it('renders the rail with See all', async () => {
    const onSeeAll = jest.fn();
    await renderKit(
      <ShelfRail
        id="trending"
        title="Trending now"
        source="AniList · trending"
        failure={null}
        onSeeAll={onSeeAll}
        onRetry={jest.fn()}
      >
        <Text>card</Text>
      </ShelfRail>,
    );
    expect(screen.getByText('AniList · trending')).toBeTruthy();
    expect(screen.getByText('card')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('see-all-trending'));
    expect(onSeeAll).toHaveBeenCalled();
  });

  it('a failed row shows the provider message and Retry instead of cards', async () => {
    const onRetry = jest.fn();
    await renderKit(
      <ShelfRail
        id="popular"
        title="Popular"
        source="AniList · popular"
        failure={{ provider: 'anilist', contentType: 'manga', message: '429 Too Many Requests' }}
        onSeeAll={jest.fn()}
        onRetry={onRetry}
      >
        <Text>card</Text>
      </ShelfRail>,
    );
    expect(screen.getByText("This list didn't load")).toBeTruthy();
    expect(screen.getByText('AniList: 429 Too Many Requests')).toBeTruthy();
    expect(screen.queryByText('card')).toBeNull();
    expect(screen.queryByTestId('see-all-popular')).toBeNull();
    await fireEvent.press(screen.getByTestId('discover-row-retry-popular'));
    expect(onRetry).toHaveBeenCalled();
  });
});

describe('Riffle', () => {
  it('shows the label and sub line as a busy progress indicator', async () => {
    await renderKit(<Riffle label="Loading manga" sub="Asking AniList · 3 lists" testID="rf" />);
    expect(screen.getByText('Loading manga')).toBeTruthy();
    expect(screen.getByText('Asking AniList · 3 lists')).toBeTruthy();
    expect(screen.getByTestId('rf').props.accessibilityState).toEqual({ busy: true });
  });
});
