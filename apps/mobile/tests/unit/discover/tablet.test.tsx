import { Text, View } from 'react-native';
import { fireEvent, screen, waitFor } from '@testing-library/react-native';
import { useToasts } from '@/state/toastStore';
import { ShelfRail, shelfPage } from '@/features/discover/ShelfRail';
import { SourcesPill } from '@/features/discover/tablet/SourcesPill';
import { TabletChipBar, sourceMenuItems } from '@/features/discover/tablet/TabletChipBar';
import { DiscoverSearchResults } from '@/features/discover/tablet/DiscoverSearchResults';
import { gridColumns } from '@/features/discover/model';
import { renderKit } from '../components/kit/helpers';

const mockWin = { width: 1180, height: 820 };
jest.mock('react-native/Libraries/Utilities/useWindowDimensions', () => ({
  __esModule: true,
  default: () => mockWin,
}));
jest.mock('@/features/search/DiscoverScope', () => {
  const { Text: T } = jest.requireActual('react-native');
  return {
    DiscoverScope: (p: { submitted: string; type: string; columns: number }) => (
      <T testID="scope-stub">{`${p.submitted}|${p.type}|${p.columns}`}</T>
    ),
  };
});

const OPTIONS = [
  { id: 'anilist', name: 'AniList', reason: null },
  { id: 'mal', name: 'MyAnimeList', reason: 'needs key' },
  { id: 'mangadex', name: 'MangaDex', reason: 'down' },
];

beforeEach(() => {
  mockWin.width = 1180;
  mockWin.height = 820;
  useToasts.setState({ toasts: [] });
});

describe('gridColumns', () => {
  it('auto-fills 176 minimum cards, never fewer than two', () => {
    expect(gridColumns(1116)).toBe(6);
    expect(gridColumns(680)).toBe(3);
    expect(gridColumns(200)).toBe(2);
  });
});

describe('SourcesPill', () => {
  it('shows the ready count and a warn chip when sources need attention', async () => {
    const onPress = jest.fn();
    await renderKit(<SourcesPill ready={4} attention={2} onPress={onPress} />);
    expect(screen.getByText('sources ready', { exact: false })).toBeTruthy();
    expect(screen.getByText('2 need attention')).toBeTruthy();
    expect(screen.getByTestId('discover-sources').props.accessibilityLabel).toBe(
      '4 sources ready, 2 need attention',
    );
    await fireEvent.press(screen.getByTestId('discover-sources'));
    expect(onPress).toHaveBeenCalled();
  });

  it('no chip when everything is ready', async () => {
    await renderKit(<SourcesPill ready={5} attention={0} onPress={jest.fn()} />);
    expect(screen.queryByTestId('discover-sources-badge')).toBeNull();
  });
});

describe('sourceMenuItems', () => {
  it('lists All sources first, marks the current one and carries the reasons', () => {
    const items = sourceMenuItems(OPTIONS, 'anilist', jest.fn());
    expect(items.map((i) => i.label)).toEqual([
      'All sources',
      'AniList',
      'MyAnimeList',
      'MangaDex',
    ]);
    expect(items[2]!.hint).toBe('needs key');
    expect(items[3]!.hint).toBe('down');
    expect(items[0]!.hint).toBeUndefined();
  });

  it('picks a ready source; an off one only says why and does not select', () => {
    const onPick = jest.fn();
    const items = sourceMenuItems(OPTIONS, 'all', onPick);
    items[1]!.onPress();
    expect(onPick).toHaveBeenCalledWith('anilist');
    onPick.mockClear();
    items[2]!.onPress();
    expect(onPick).not.toHaveBeenCalled();
    expect(useToasts.getState().toasts[0]!.message).toBe('MyAnimeList is needs key.');
  });
});

describe('TabletChipBar', () => {
  function bar(over: Partial<Parameters<typeof TabletChipBar>[0]> = {}) {
    return (
      <TabletChipBar
        type="manga"
        onType={jest.fn()}
        provider="all"
        options={OPTIONS}
        onProvider={jest.fn()}
        providerLabel="All sources"
        gate={(fn) => fn}
        {...over}
      />
    );
  }

  it('switches type with the chips', async () => {
    const onType = jest.fn();
    await renderKit(bar({ onType }));
    await fireEvent.press(screen.getByTestId('discover-type-comic'));
    expect(onType).toHaveBeenCalledWith('comic');
    expect(screen.getByTestId('discover-type-manga').props.accessibilityState.selected).toBe(true);
  });

  it('the source pill opens a menu under it; a pick selects the source', async () => {
    jest
      .spyOn(View.prototype, 'measureInWindow')
      .mockImplementation((cb: (x: number, y: number, w: number, h: number) => void) =>
        cb(900, 120, 150, 40),
      );
    const onProvider = jest.fn();
    await renderKit(bar({ onProvider }));
    expect(screen.queryByTestId('ctx-menu')).toBeNull();
    await fireEvent.press(screen.getByTestId('discover-provider'));
    await waitFor(() => expect(screen.getByTestId('ctx-menu')).toBeTruthy());
    expect(screen.getByTestId('ctx-provider-all')).toBeTruthy();
    expect(screen.getByTestId('ctx-provider-mal')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('ctx-provider-anilist'));
    expect(onProvider).toHaveBeenCalledWith('anilist');
    jest.restoreAllMocks();
  });

  it('a picked source turns the pill primary and shows its name', async () => {
    await renderKit(bar({ provider: 'anilist', providerLabel: 'AniList' }));
    expect(screen.getByText('AniList')).toBeTruthy();
  });
});

describe('ShelfRail tablet', () => {
  function rail(tablet: boolean) {
    return (
      <ShelfRail
        id="trending"
        title="Trending now"
        source="AniList"
        failure={null}
        onSeeAll={jest.fn()}
        onRetry={jest.fn()}
        tablet={tablet}
        gutter={0}
      >
        <Text>card</Text>
      </ShelfRail>
    );
  }

  it('phone: no scroll arrows', async () => {
    await renderKit(rail(false));
    expect(screen.queryByTestId('discover-row-back-trending')).toBeNull();
    expect(screen.getByTestId('see-all-trending')).toBeTruthy();
  });

  it('tablet: back is disabled at the start, forward at the end', async () => {
    await renderKit(rail(true));
    const scroll = screen.getByTestId('discover-row-scroll-trending');
    await fireEvent(scroll, 'layout', { nativeEvent: { layout: { width: 600, height: 240 } } });
    await fireEvent(scroll, 'contentSizeChange', 1500, 240);
    expect(screen.getByTestId('discover-row-back-trending').props.accessibilityState.disabled).toBe(
      true,
    );
    expect(
      screen.getByTestId('discover-row-forward-trending').props.accessibilityState.disabled,
    ).toBe(false);
    await fireEvent.scroll(scroll, {
      nativeEvent: { contentOffset: { x: 900, y: 0 }, contentSize: { width: 1500 } },
    });
    expect(screen.getByTestId('discover-row-back-trending').props.accessibilityState.disabled).toBe(
      false,
    );
    expect(
      screen.getByTestId('discover-row-forward-trending').props.accessibilityState.disabled,
    ).toBe(true);
  });

  it('a page is one view minus a card of overlap', () => {
    expect(shelfPage(600)).toBe(520);
    expect(shelfPage(50)).toBe(0);
  });
});

describe('DiscoverSearchResults', () => {
  it('scope chips switch the type; the grid gets the tablet column count', async () => {
    const onScope = jest.fn();
    await renderKit(
      <DiscoverSearchResults
        q="berserk"
        scope="manga"
        onScope={onScope}
        width={1116}
        onOpenSeries={jest.fn()}
      />,
      'android',
    );
    expect(screen.getByTestId('scope-stub').props.children).toBe('berserk|manga|6');
    expect(screen.getByTestId('discover-scope-manga').props.accessibilityState.selected).toBe(true);
    await fireEvent.press(screen.getByTestId('discover-scope-all'));
    expect(onScope).toHaveBeenCalledWith('all');
    expect(screen.getByText('All types')).toBeTruthy();
    expect(screen.getByText('Light novels')).toBeTruthy();
  });
});
