import { Text } from 'react-native';
import { screen } from '@testing-library/react-native';
import { Activity } from 'lucide-react-native';
import { DashboardResponse, type ContinueReadingItem } from '@/api/schemas';
import { ContinueWidget } from '@/features/dashboard/widgets/ContinueWidget';
import { PersonalWidget, ServerWidget } from '@/features/dashboard/widgets/StatsWidgets';
import { RecentWidget } from '@/features/dashboard/widgets/LibraryWidgets';
import { WidgetCard, WidgetPanelProvider } from '@/features/dashboard/widgets/panel';
import { renderKit, styleOf } from '../components/kit/helpers';
import { fixtureDashboard } from '../../mocks/dashboard-fixtures';

jest.mock('@/auth/AuthContext', () => ({
  useAuth: () => ({
    state: { status: 'authenticated', creds: { serverUrl: 'https://srv', token: 't' } },
    signOut: jest.fn(),
  }),
}));
jest.mock('@/api/hooks/useResetReadingProgress', () => ({
  useResetReadingProgress: () => ({ mutate: jest.fn(), isPending: false }),
}));

const D = DashboardResponse.parse(fixtureDashboard);

const tabletPanel = (width: number, paired = false) => ({ tablet: true, paired, width });

function cr(id: number, title: string): ContinueReadingItem {
  return {
    id,
    readableKey: `page:file:${id}`,
    seriesId: id,
    volumeId: id,
    libraryFileId: id,
    contentType: 'comic',
    position: 0.4,
    locatorJson: '{"page":3}',
    finished: false,
    updatedAt: 1_700_000_000_000,
    title,
    coverUrl: null,
  };
}
const ITEMS = [cr(1, 'Berserk'), cr(2, 'Monstress'), cr(3, 'Saga')];

function continueWidget() {
  return (
    <ContinueWidget
      items={ITEMS}
      onOpen={jest.fn()}
      onOpenSeries={jest.fn()}
      onSeeAll={jest.fn()}
      onDiscover={jest.fn()}
    />
  );
}

describe('WidgetCard', () => {
  it('paired: header pinned above a nested scroll view that holds the body', async () => {
    await renderKit(
      <WidgetPanelProvider value={tabletPanel(500, true)}>
        <WidgetCard testID="w" icon={Activity} title="Your reading">
          <Text>body</Text>
        </WidgetCard>
      </WidgetPanelProvider>,
    );
    const scroll = screen.getByTestId('w-scroll');
    expect(scroll.props.nestedScrollEnabled).toBe(true);
    expect(screen.getByText('body')).toBeTruthy();
    expect(screen.getByText('Your reading')).toBeTruthy();
  });

  it('tablet single: natural height with 20px padding', async () => {
    await renderKit(
      <WidgetPanelProvider value={tabletPanel(900)}>
        <WidgetCard testID="w" icon={Activity} title="Your reading">
          <Text>body</Text>
        </WidgetCard>
      </WidgetPanelProvider>,
    );
    expect(styleOf(screen.getByTestId('w')).padding).toBe(20);
    expect(screen.queryByTestId('w-scroll')).toBeNull();
  });
});

describe('container-aware widgets', () => {
  it('Continue reading: hero and shelf side by side from 700, stacked below', async () => {
    const wide = await renderKit(
      <WidgetPanelProvider value={tabletPanel(1116)}>{continueWidget()}</WidgetPanelProvider>,
    );
    const rest = styleOf(screen.getByTestId('home-continue-rest'));
    expect(rest.borderLeftWidth).toBe(1);
    expect(rest.width).toBe('44%');
    await wide.unmount();

    await renderKit(
      <WidgetPanelProvider value={tabletPanel(600)}>{continueWidget()}</WidgetPanelProvider>,
    );
    const stacked = styleOf(screen.getByTestId('home-continue-rest'));
    expect(stacked.borderTopWidth).toBe(1);
    expect(stacked.borderLeftWidth).toBeUndefined();
    // The hero and the shelf cards are all reachable.
    expect(screen.getByTestId('continue-card-1')).toBeTruthy();
    expect(screen.getByTestId('continue-card-3')).toBeTruthy();
  });

  it('Continue reading: the scaled backdrop is clipped to the hero column, not the rail', async () => {
    await renderKit(
      <WidgetPanelProvider value={tabletPanel(1116)}>
        <ContinueWidget
          items={[{ ...cr(1, 'Berserk'), coverUrl: '/api/img/1' }, ...ITEMS.slice(1)]}
          onOpen={jest.fn()}
          onOpenSeries={jest.fn()}
          onSeeAll={jest.fn()}
          onDiscover={jest.fn()}
        />
      </WidgetPanelProvider>,
    );
    const backdrop = screen.getByTestId('home-continue-backdrop');
    expect(styleOf(backdrop.parent!).overflow).toBe('hidden');
  });

  it('phone: the shelf stays outside the hero card (no tablet rest pane)', async () => {
    await renderKit(continueWidget());
    expect(screen.queryByTestId('home-continue-rest')).toBeNull();
    expect(screen.getByTestId('continue-card-2')).toBeTruthy();
  });

  it('Your reading puts its four tiles in one row from a 620 wide card', async () => {
    const wide = await renderKit(
      <WidgetPanelProvider value={tabletPanel(676, true)}>
        <PersonalWidget personal={D.personal} period="week" todayIndex={5} />
      </WidgetPanelProvider>,
    );
    expect(tileRows()).toBe(1);
    await wide.unmount();
    await renderKit(
      <WidgetPanelProvider value={tabletPanel(424, true)}>
        <PersonalWidget personal={D.personal} period="week" todayIndex={5} />
      </WidgetPanelProvider>,
    );
    expect(tileRows()).toBe(2);
  });

  it('Server totals follows the same 620 rule', async () => {
    await renderKit(
      <WidgetPanelProvider value={tabletPanel(1116)}>
        <ServerWidget server={D.server} period="week" />
      </WidgetPanelProvider>,
    );
    expect(tileRows()).toBe(1);
  });

  it('Recently added uses the larger covers on tablets', async () => {
    await renderKit(
      <WidgetPanelProvider value={tabletPanel(1116)}>
        <RecentWidget recent={D.recent} onOpenSeries={jest.fn()} onSeeAll={jest.fn()} />
      </WidgetPanelProvider>,
    );
    const first = D.recent[0]!;
    expect(styleOf(screen.getByTestId(`home-recent-${first.seriesId}`)).width).toBe(132);
  });
});

/** Rows of stat tiles: the tile containers sit in row Views; count the distinct ones. */
function tileRows(): number {
  const labels = ['Time read', 'Units', 'Finished', 'Streak', 'Active members'];
  const parents = new Set<unknown>();
  for (const l of labels) {
    const el = screen.queryByText(l);
    if (el) parents.add(el.parent!.parent!.parent);
  }
  return parents.size;
}
