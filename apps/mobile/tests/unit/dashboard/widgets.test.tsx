import { fireEvent, screen, within } from '@testing-library/react-native';
import { DashboardResponse } from '@/api/schemas';
import {
  FormatWidget,
  PersonalWidget,
  ServerWidget,
} from '@/features/dashboard/widgets/StatsWidgets';
import { GoalsWidget } from '@/features/dashboard/widgets/GoalsWidget';
import { WidgetPanelProvider } from '@/features/dashboard/widgets/panel';
import { FeedWidget, LeaderboardWidget } from '@/features/dashboard/widgets/HouseholdWidgets';
import { RecentWidget, ReleasesWidget } from '@/features/dashboard/widgets/LibraryWidgets';
import { renderKit } from '../components/kit/helpers';
import { fixtureDashboard } from '../../mocks/dashboard-fixtures';

// Widgets resolve cover / avatar URLs against the signed-in server.
jest.mock('@/auth/AuthContext', () => ({
  useAuth: () => ({
    state: { status: 'authenticated', creds: { serverUrl: 'https://srv', token: 't' } },
    signOut: jest.fn(),
  }),
}));

const D = DashboardResponse.parse(fixtureDashboard);
const NOW = Date.parse('2026-11-21T12:00:00Z');

describe('PersonalWidget', () => {
  it('shows the four tiles with deltas and the week bars', async () => {
    await renderKit(<PersonalWidget personal={D.personal} period="week" todayIndex={5} />);
    expect(screen.getByText('Time read')).toBeTruthy();
    expect(screen.getByText('Units')).toBeTruthy();
    expect(screen.getByText('Finished')).toBeTruthy();
    expect(screen.getByText('Streak')).toBeTruthy();
    // 412 vs 330 minutes -> up 25%; 2 vs 3 finished -> down 33%.
    expect(screen.getByLabelText('Up 25 percent')).toBeTruthy();
    expect(screen.getByLabelText('Down 33 percent')).toBeTruthy();
    expect(screen.getByTestId('home-week-bars')).toBeTruthy();
    // Favourite format pill.
    expect(screen.getByText('Manga')).toBeTruthy();
  });

  it('all time has no deltas and no week bars', async () => {
    await renderKit(<PersonalWidget personal={D.personal} period="all" todayIndex={0} />);
    expect(screen.queryByLabelText(/percent$/)).toBeNull();
    expect(screen.queryByTestId('home-week-bars')).toBeNull();
  });

  it('nothing read says so', async () => {
    const zero = { minutes: 0, units: 0, booksFinished: 0, streakDays: 0 };
    await renderKit(
      <PersonalWidget
        personal={{ ...D.personal, current: zero, previous: zero, favType: null }}
        period="month"
        todayIndex={0}
      />,
    );
    expect(screen.getByText(/Nothing logged this month/)).toBeTruthy();
  });
});

describe('GoalsWidget', () => {
  it('renders a ring per set goal, met goals get a check', async () => {
    const onEdit = jest.fn();
    await renderKit(
      <GoalsWidget
        goals={{ ...D.goals, goals: { yearlyBooks: 52, weeklyMinutes: 300, streakDays: 30 } }}
        year={2026}
        onEdit={onEdit}
      />,
    );
    expect(screen.getByText('2026 books')).toBeTruthy();
    expect(screen.getByText('of 52')).toBeTruthy();
    expect(screen.getByText('6h 52m / 5h')).toBeTruthy();
    // 412 of 300 weekly minutes is met.
    expect(screen.getByTestId('home-goal-weekly-met')).toBeTruthy();
    expect(screen.queryByTestId('home-goal-yearly-met')).toBeNull();
    await fireEvent.press(screen.getByTestId('home-goals-edit'));
    expect(onEdit).toHaveBeenCalled();
  });

  it('stacks goal tiles vertically when paired inside a narrow rail (< 340dp)', async () => {
    const { StyleSheet } = jest.requireActual('react-native');
    await renderKit(
      <WidgetPanelProvider value={{ tablet: true, paired: true, width: 285 }}>
        <GoalsWidget
          goals={{ ...D.goals, goals: { yearlyBooks: 52, weeklyMinutes: 300, streakDays: 30 } }}
          year={2026}
          onEdit={jest.fn()}
        />
      </WidgetPanelProvider>,
    );
    expect(
      StyleSheet.flatten(screen.getByTestId('home-goals-list').props.style).flexDirection,
    ).toBe('column');
    expect(screen.getByText('2026 books')).toBeTruthy();
  });

  it('no goals: "No goals set" with Set a goal', async () => {
    const onEdit = jest.fn();
    await renderKit(<GoalsWidget goals={{ ...D.goals, goals: {} }} year={2026} onEdit={onEdit} />);
    expect(screen.getByText('No goals set')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('home-goals-set'));
    expect(onEdit).toHaveBeenCalled();
  });
});

describe('LeaderboardWidget', () => {
  const base = {
    leaderboard: D.leaderboard,
    period: 'week' as const,
    youId: 1,
    onInvite: jest.fn(),
  };

  it('ranks members with a YOU tag and switches metric', async () => {
    await renderKit(<LeaderboardWidget {...base} memberCount={3} isAdmin />);
    expect(screen.getByTestId('leaderboard-row-1')).toBeTruthy();
    expect(screen.getByTestId('leaderboard-you')).toBeTruthy();
    expect(screen.getByText('6h 52m')).toBeTruthy();
    // Zero activity shows a dash.
    expect(screen.getByText('-')).toBeTruthy();
    // Public names only.
    expect(screen.getByText('Member 3')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('home-leader-metric-books'));
    expect(within(screen.getByTestId('leaderboard-row-2')).getByText('3')).toBeTruthy();
  });

  it('solo: admins can invite', async () => {
    const onInvite = jest.fn();
    await renderKit(<LeaderboardWidget {...base} onInvite={onInvite} memberCount={1} isAdmin />);
    expect(screen.getByText('Just you so far')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('home-household-invite'));
    expect(onInvite).toHaveBeenCalled();
  });

  it('solo: members only see the note', async () => {
    await renderKit(<LeaderboardWidget {...base} memberCount={1} isAdmin={false} />);
    expect(screen.getByText('Just you so far')).toBeTruthy();
    expect(screen.queryByTestId('home-household-invite')).toBeNull();
  });

  it('Android renders the M3 segmented control', async () => {
    await renderKit(<LeaderboardWidget {...base} memberCount={3} isAdmin />, 'android');
    expect(screen.getByTestId('home-leader-metric-time')).toBeTruthy();
  });
});

describe('FormatWidget', () => {
  it('lists formats by minutes with shares', async () => {
    await renderKit(<FormatWidget format={D.format} period="week" />);
    expect(screen.getByTestId('home-format-manga')).toBeTruthy();
    expect(screen.getByTestId('home-format-novel')).toBeTruthy();
    expect(screen.getByText('51%')).toBeTruthy(); // 210 of 412
  });

  it('empty period says so', async () => {
    await renderKit(<FormatWidget format={{ byType: {}, totalMinutes: 0 }} period="year" />);
    expect(screen.getByText('No reading this year yet.')).toBeTruthy();
  });
});

describe('FeedWidget', () => {
  it('labels your own events "You" and system events with a capitalised verb', async () => {
    const onSeeAll = jest.fn();
    await renderKit(<FeedWidget feed={D.feed} youId={1} onSeeAll={onSeeAll} now={NOW} />);
    expect(screen.getByText('You')).toBeTruthy();
    expect(screen.getByText('Sam')).toBeTruthy();
    expect(screen.getByText(/^Grabbed /)).toBeTruthy();
    expect(screen.getByText('4h ago')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('home-feed-see-all'));
    expect(onSeeAll).toHaveBeenCalled();
  });

  it('empty feed shows the hint', async () => {
    await renderKit(<FeedWidget feed={[]} youId={1} onSeeAll={jest.fn()} />);
    expect(screen.getByText(/When you read, finish or add titles/)).toBeTruthy();
  });
});

describe('ReleasesWidget', () => {
  it('lists releases, Calendar link and row taps', async () => {
    const onCalendar = jest.fn();
    const onOpenSeries = jest.fn();
    await renderKit(
      <ReleasesWidget releases={D.releases} onCalendar={onCalendar} onOpenSeries={onOpenSeries} />,
    );
    expect(screen.getByText('Tomorrow')).toBeTruthy();
    expect(screen.getByText('Vol. 43')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('home-calendar'));
    expect(onCalendar).toHaveBeenCalled();
    await fireEvent.press(screen.getByTestId('home-release-9102'));
    expect(onOpenSeries).toHaveBeenCalledWith(2);
  });

  it('nothing announced', async () => {
    await renderKit(
      <ReleasesWidget releases={[]} onCalendar={jest.fn()} onOpenSeries={jest.fn()} />,
    );
    expect(screen.getByText('Nothing announced for the series you monitor.')).toBeTruthy();
  });
});

describe('ServerWidget and RecentWidget', () => {
  it('server totals tiles', async () => {
    await renderKit(<ServerWidget server={D.server} period="week" />);
    expect(screen.getByText('Active members')).toBeTruthy();
    expect(screen.getByText('340')).toBeTruthy();
  });

  it('recently added rail with added time and See all', async () => {
    const onSeeAll = jest.fn();
    const onOpenSeries = jest.fn();
    await renderKit(
      <RecentWidget recent={D.recent} onOpenSeries={onOpenSeries} onSeeAll={onSeeAll} now={NOW} />,
    );
    expect(screen.getByText('added 2d ago')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('home-recent-2'));
    expect(onOpenSeries).toHaveBeenCalledWith(2);
    await fireEvent.press(screen.getByTestId('home-recent-see-all'));
    expect(onSeeAll).toHaveBeenCalled();
  });
});
