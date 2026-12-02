import { StyleSheet, Text } from 'react-native';
import { act, fireEvent, screen } from '@testing-library/react-native';
import { Activity } from 'lucide-react-native';
import { TabletHomeLayout } from '@/features/dashboard/tablet/TabletHomeLayout';
import { WidgetCard, useWidgetPanel } from '@/features/dashboard/widgets/panel';
import { TabBarInsetProvider } from '@/components/kit';
import { renderKit } from '../components/kit/helpers';

const mockWin = { width: 1194, height: 834 };
jest.mock('react-native/Libraries/Utilities/useWindowDimensions', () => ({
  __esModule: true,
  default: () => mockWin,
}));
// The docked bar has its own tests; here only whether the page renders it.
jest.mock('@/features/search/DockedSearch', () => {
  const { View } = jest.requireActual('react-native');
  return { DockedSearch: () => <View testID="docked-search" /> };
});

function PanelProbe({ id }: { id: string }) {
  const p = useWidgetPanel();
  return <Text testID={`probe-${id}`}>{`${p.tablet}/${p.paired}/${p.width}`}</Text>;
}

function layout(
  slotIds: string[] = ['personal', 'goals', 'server'],
  over: Partial<Parameters<typeof TabletHomeLayout>[0]> = {},
) {
  return (
    <TabletHomeLayout
      eyebrow="Friday, November 20"
      greeting="Good morning"
      name="Paul"
      period="week"
      onPeriod={jest.fn()}
      showPeriod
      onCustomize={jest.fn()}
      refreshing={false}
      onRefresh={jest.fn()}
      loading={false}
      skeleton={<Text>skeleton</Text>}
      slots={slotIds.map((id) => ({ id: id as never, node: <PanelProbe id={id} /> }))}
      onFindInDiscover={jest.fn()}
      {...over}
    />
  );
}

beforeEach(() => {
  mockWin.width = 1194;
  mockWin.height = 834;
});

describe('TabletHomeLayout', () => {
  it('ends the page clear of the audiobook mini player', async () => {
    const plain = await renderKit(layout());
    expect(
      StyleSheet.flatten(plain.getByTestId('screen-home-column').props.style).paddingBottom,
    ).toBe(64);
    await plain.unmount();
    const withMini = await renderKit(
      <TabBarInsetProvider value={{ overlay: 98 }}>{layout()}</TabBarInsetProvider>,
    );
    expect(
      StyleSheet.flatten(withMini.getByTestId('screen-home-column').props.style).paddingBottom,
    ).toBe(98 + 16);
  });

  it('pairs rails with wide widgets and gives them one fixed height', async () => {
    await renderKit(layout());
    const row = screen.getByTestId('home-row-personal-goals');
    expect(row.props.style.height ?? JSON.stringify(row.props.style)).toBeTruthy();
    expect(JSON.stringify(row.props.style)).toContain('344');
    // min(1194, 1180) - 64 gutters = 1116; minus the 16 gap, 1.6 : 1.
    expect(screen.getByTestId('probe-personal').props.children).toBe('true/true/676');
    expect(screen.getByTestId('probe-goals').props.children).toBe('true/true/424');
    // Full-width widgets are alone, unpaired, at the content width.
    expect(screen.getByTestId('probe-server').props.children).toBe('true/false/1116');
    expect(screen.getByTestId('home-row-server')).toBeTruthy();
  });

  it('stacks everything below 700 of content width', async () => {
    mockWin.width = 744;
    mockWin.height = 1133;
    await renderKit(layout());
    expect(screen.queryByTestId('home-row-personal-goals')).toBeNull();
    expect(screen.getByTestId('probe-personal').props.children).toBe('true/false/680');
    expect(screen.getByTestId('probe-goals').props.children).toBe('true/false/680');
  });

  it('follows the measured width, not the window', async () => {
    await renderKit(layout());
    expect(screen.getByTestId('home-row-personal-goals')).toBeTruthy();
    const col = screen.getByTestId('screen-home-column');
    await act(async () => {
      col.props.onLayout?.({ nativeEvent: { layout: { width: 600 } } });
    });
    expect(screen.queryByTestId('home-row-personal-goals')).toBeNull();
  });

  it('shows the greeting on one line with the name in primary, the period switch and Customize', async () => {
    const onCustomize = jest.fn();
    const onPeriod = jest.fn();
    await renderKit(layout(['personal'], { onCustomize, onPeriod }));
    expect(screen.getByText('Friday, November 20')).toBeTruthy();
    expect(screen.getByTestId('home-greeting-name').props.children).toBe('Paul');
    expect(screen.getByText(/Good morning,/)).toBeTruthy();
    await fireEvent.press(screen.getByTestId('home-customize'));
    expect(onCustomize).toHaveBeenCalled();
    expect(screen.getByTestId('home-period')).toBeTruthy();
  });

  it('hides the period switch when asked and shows the skeleton while loading', async () => {
    await renderKit(layout(['personal'], { showPeriod: false, loading: true }));
    expect(screen.queryByTestId('home-period')).toBeNull();
    expect(screen.getByText('skeleton')).toBeTruthy();
    expect(screen.queryByTestId('home-slot-personal')).toBeNull();
  });

  it('Android leads with the docked search bar, iPad has none', async () => {
    await renderKit(layout(['personal']), 'android');
    expect(screen.getByTestId('docked-search')).toBeTruthy();
    expect(screen.getByTestId('home-docked-search-row')).toBeTruthy();
  });

  it('stacks the toolbar onto two rows below 820 of content width so summary chips do not clip', async () => {
    mockWin.width = 820; // contentWidth = 820 - 64 = 756 (portrait 10" tablet beside M3 rail)
    mockWin.height = 1280;
    await renderKit(layout());
    expect(StyleSheet.flatten(screen.getByTestId('home-toolbar').props.style).flexDirection).toBe(
      'column',
    );
  });

  it('iPad has no page-level search', async () => {
    await renderKit(layout(['personal']), 'ios');
    expect(screen.queryByTestId('docked-search')).toBeNull();
  });
});

describe('WidgetCard', () => {
  it('phone: the plain card with its header', async () => {
    await renderKit(
      <WidgetCard testID="w" icon={Activity} title="Your reading" sub="this week">
        <Text>body</Text>
      </WidgetCard>,
    );
    expect(screen.getByTestId('w')).toBeTruthy();
    expect(screen.getByText('body')).toBeTruthy();
    expect(screen.queryByTestId('w-scroll')).toBeNull();
  });
});
