import { useCallback, useMemo, useState } from 'react';
import { RefreshControl, ScrollView, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useNavigation } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import type { BottomTabNavigationProp } from '@react-navigation/bottom-tabs';
import { CalendarPlus, CloudOff, RefreshCw } from 'lucide-react-native';
import {
  BarIconButton,
  Button,
  EmptyState,
  LargeTitle,
  PushBar,
  Segmented,
  Skeleton,
  SCREEN_GUTTER,
  TAB_BAR_CLEARANCE,
  useBottomClearance,
  useKitPlatform,
  useScrolled,
  useTabBarInset,
} from '@/components/kit';
import { useCalendar } from '@/api/hooks/useCalendar';
import { useUpcomingReleases } from '@/api/hooks/useUpcomingReleases';
import { useLibrarySummary } from '@/api/hooks/useLibrarySummary';
import { useTokens } from '@/theme/ThemeProvider';
import { fonts, text } from '@/theme/typography';
import { addMonthsUtc, monthKey, parseMonthKey, parseYmd, todayUtc, ymd } from '@/lib/calendar';
import {
  agendaDays,
  filterEntries,
  groupByDay,
  inMonth,
  longDay,
  monthName,
  monthStats,
  nextAfterMonth,
  relDay,
  typeCounts,
  unitLine,
} from '@/features/calendar/calendarModel';
import { CalendarChips } from '@/features/calendar/CalendarChips';
import { useCalendarPlace } from '@/features/calendar/calendarPlace';
import { MonthGrid } from '@/features/calendar/MonthGrid';
import { ReleaseRow } from '@/features/calendar/ReleaseRow';
import { SubscribeSheet } from '@/features/calendar/SubscribeSheet';
import { openSeriesInLibrary } from '@/navigation/openSeriesInLibrary';
import type { AppTabsParamList, HomeStackParamList } from '@/navigation/types';
import type { CalendarEntry } from '@/api/schemas';

/**
 * Release calendar, phone layout (MagicPath "Mobile - Calendar"). Pushed from
 * the Home header: PushBar with a Subscribe action, Month | Upcoming views, a
 * sticky content-type filter, the month grid with the selected day's releases
 * or a day-grouped agenda. Rows open the series. Tablets use CalendarTablet.
 */
export default function Calendar() {
  const t = useTokens();
  const android = useKitPlatform() === 'android';
  const insets = useSafeAreaInsets();
  const nav = useNavigation<NativeStackNavigationProp<HomeStackParamList>>();
  const tabNav = nav.getParent<BottomTabNavigationProp<AppTabsParamList>>();

  const today = ymd(todayUtc());
  // Held above the phone / tablet swap: a fold keeps the month, day and filters.
  const {
    view,
    setView,
    month,
    setMonth,
    selected,
    setSelected,
    type,
    setType,
    monitoredOnly,
    setMonitoredOnly,
    subscribe,
    setSubscribe,
  } = useCalendarPlace();
  const [refreshing, setRefreshing] = useState(false);
  const { scrolled, onScroll } = useScrolled(android ? 4 : 40);

  const cal = useCalendar(month);
  const upcoming = useUpcomingReleases();
  const summary = useLibrarySummary();
  const nothingMonitored = summary.data?.monitored === 0;
  // Pending covers the moment before auth resolves too (query not yet enabled).
  const calLoading = cal.isPending;
  // Errors only replace content we don't have: a failed refresh keeps the
  // loaded month / agenda on screen.
  const calFailed = cal.isError && !cal.data;
  const upcomingFailed = upcoming.isError && !upcoming.data;

  const monthStart = parseMonthKey(month);
  const all = useMemo(() => cal.data?.entries ?? [], [cal.data]);
  // Chip counts follow "Monitored only" but not the type filter, so every
  // chip keeps showing its own month total.
  const countBase = useMemo(
    () => filterEntries(all, 'all', monitoredOnly).filter((e) => inMonth(e, monthStart)),
    [all, monitoredOnly, monthStart],
  );
  const visibleMonth = useMemo(() => filterEntries(countBase, type, false), [countBase, type]);
  const byDay = useMemo(() => groupByDay(visibleMonth), [visibleMonth]);
  const stats = monthStats(visibleMonth, today);
  const dayList = byDay.get(selected) ?? [];
  const upcomingVisible = useMemo(
    () => filterEntries(upcoming.data?.entries ?? [], type, monitoredOnly),
    [upcoming.data, type, monitoredOnly],
  );
  // The chips count what the current view lists: the month on Month, the
  // whole upcoming list on Upcoming (it spans months).
  const chipBase = useMemo(
    () =>
      view === 'month'
        ? countBase
        : filterEntries(upcoming.data?.entries ?? [], 'all', monitoredOnly),
    [view, countBase, upcoming.data, monitoredOnly],
  );

  const nextAfter = nextAfterMonth(upcomingVisible, monthStart);
  const agenda = agendaDays(upcomingVisible, today);

  const shell = useTabBarInset();
  const clearance = useBottomClearance(TAB_BAR_CLEARANCE);
  const bottom = shell ? (shell.overlay > 0 ? clearance : 32) : 32 + insets.bottom;

  const openSeries = (seriesId: number) => {
    if (tabNav) openSeriesInLibrary(tabNav, seriesId);
  };
  const showMonth = (key: string, day?: string) => {
    setMonth(key);
    setSelected(day ?? (key === monthKey(todayUtc()) ? today : `${key}-01`));
  };
  const go = (delta: number) => showMonth(monthKey(addMonthsUtc(monthStart, delta)));

  const onRefresh = useCallback(() => {
    setRefreshing(true);
    void Promise.all([cal.refetch(), upcoming.refetch(), summary.refetch()]).finally(() =>
      setRefreshing(false),
    );
  }, [cal, upcoming, summary]);

  const statsLine = calLoading ? (
    <View style={{ marginTop: 8 }}>
      <Skeleton testID="cal-stats-skeleton" width={208} height={12} />
    </View>
  ) : nothingMonitored ? (
    <Text style={[text.bodySm, { marginTop: 4, fontSize: 13.5, color: t.textMuted }]}>
      Release dates for the series you monitor.
    </Text>
  ) : calFailed ? null : (
    <Text testID="cal-stats" style={[text.mono, { marginTop: 4, color: t.textMuted }]}>
      {stats.total} in {monthName(monthStart)} · {stats.disk} on disk
      {stats.missing > 0 ? (
        <>
          {' · '}
          <Text style={{ color: t.err }}>{stats.missing} missing</Text>
        </>
      ) : null}
      {` · ${stats.coming} to come`}
    </Text>
  );

  const skeletonRows = (
    <View testID="cal-rows-skeleton" style={{ marginTop: 12, gap: 12 }}>
      {[0, 1].map((i) => (
        <View key={i} style={{ flexDirection: 'row', gap: 12 }}>
          <Skeleton width={44} height={64} style={{ borderRadius: 6 }} />
          <View style={{ flex: 1, gap: 8, paddingTop: 4 }}>
            <Skeleton width="66%" height={14} />
            <Skeleton width="33%" height={10} />
          </View>
        </View>
      ))}
    </View>
  );

  const rows = (list: CalendarEntry[]) =>
    list.map((e) => <ReleaseRow key={e.volumeId} entry={e} today={today} onOpen={openSeries} />);

  const emptyMonth = (
    <View
      testID="cal-empty-month"
      style={{
        marginTop: 16,
        borderRadius: 16,
        borderWidth: 1,
        borderStyle: 'dashed',
        borderColor: t.border,
        padding: 20,
        alignItems: 'center',
      }}
    >
      <Text style={{ fontFamily: fonts.sans.semibold, fontSize: 15, color: t.text }}>
        No releases in {monthName(monthStart)}
      </Text>
      {nextAfter ? (
        <>
          <Text
            style={[
              text.bodySm,
              { marginTop: 4, fontSize: 13.5, textAlign: 'center', color: t.textMuted },
            ]}
          >
            Next up:{' '}
            <Text style={{ fontFamily: fonts.sans.medium, color: t.text }}>
              {[nextAfter.seriesTitle, unitLine(nextAfter)].filter(Boolean).join(' ')}
            </Text>{' '}
            on {relDay(nextAfter.date, today)}, {parseYmd(nextAfter.date).getUTCFullYear()}.
          </Text>
          <View style={{ marginTop: 12 }}>
            <Button
              testID="cal-jump"
              size="sm"
              label={`Jump to ${monthName(parseYmd(nextAfter.date))}`}
              onPress={() => showMonth(nextAfter.date.slice(0, 7), nextAfter.date)}
            />
          </View>
        </>
      ) : upcomingFailed ? (
        <>
          <Text
            style={[
              text.bodySm,
              { marginTop: 4, fontSize: 13.5, textAlign: 'center', color: t.textMuted },
            ]}
          >
            {"Couldn't check what's coming next."}
          </Text>
          <View style={{ marginTop: 12 }}>
            <Button
              testID="cal-next-retry"
              size="sm"
              variant="ghost"
              icon={RefreshCw}
              label="Try again"
              onPress={() => void upcoming.refetch()}
            />
          </View>
        </>
      ) : upcoming.isPending ? null : (
        <Text
          style={[
            text.bodySm,
            { marginTop: 4, fontSize: 13.5, textAlign: 'center', color: t.textMuted },
          ]}
        >
          Nothing scheduled after this either. Dates appear as publishers announce them.
        </Text>
      )}
    </View>
  );

  const monthBody = (
    <>
      <MonthGrid
        monthStart={monthStart}
        today={today}
        selected={selected}
        byDay={byDay}
        onSelect={setSelected}
        onMonth={go}
        onToday={() => showMonth(monthKey(todayUtc()), today)}
      />
      <View
        testID="cal-selected-day"
        style={{ marginTop: 16, borderTopWidth: 1, borderTopColor: t.border, paddingTop: 16 }}
      >
        <View style={{ flexDirection: 'row', alignItems: 'baseline', gap: 8 }}>
          <Text
            testID="cal-selected-title"
            style={{ fontFamily: fonts.sans.semibold, fontSize: 16, color: t.text }}
          >
            {relDay(selected, today)}
          </Text>
          <Text style={[text.bodySm, { color: t.textMuted }]}>{longDay(selected)}</Text>
        </View>
        {calFailed ? (
          // The month grid (and its arrows and Today) stays above, so another
          // month is one tap away; only this month's releases are missing.
          <View style={{ paddingTop: 16 }}>
            <EmptyState
              variant="err"
              icon={CloudOff}
              title="Couldn't load the calendar"
              body="We couldn't reach the server. Check your connection and try again."
              actionLabel="Try again"
              actionTestID="cal-retry"
              onAction={() => void cal.refetch()}
            />
          </View>
        ) : calLoading ? (
          skeletonRows
        ) : dayList.length > 0 ? (
          <View style={{ marginTop: 4 }}>{rows(dayList)}</View>
        ) : visibleMonth.length === 0 ? (
          emptyMonth
        ) : (
          <Text
            testID="cal-day-empty"
            style={[text.body, { paddingVertical: 24, textAlign: 'center', color: t.textMuted }]}
          >
            Nothing on this day.
          </Text>
        )}
      </View>
    </>
  );

  const agendaBody = upcoming.isPending ? (
    skeletonRows
  ) : upcomingFailed ? (
    <View style={{ paddingTop: 24 }}>
      <EmptyState
        variant="err"
        icon={CloudOff}
        title="Couldn't load upcoming releases"
        body="We couldn't reach the server. Check your connection and try again."
        actionLabel="Try again"
        actionTestID="cal-agenda-retry"
        onAction={() => void upcoming.refetch()}
      />
    </View>
  ) : agenda.length === 0 ? (
    <Text
      testID="cal-agenda-empty"
      style={[text.body, { paddingVertical: 56, textAlign: 'center', color: t.textMuted }]}
    >
      Nothing scheduled from here on.
    </Text>
  ) : (
    agenda.map((d) => (
      <View key={d.date} testID={`cal-agenda-${d.date}`} style={{ marginTop: 16 }}>
        <View
          style={{
            flexDirection: 'row',
            alignItems: 'baseline',
            gap: 8,
            borderBottomWidth: 1,
            borderBottomColor: t.border,
            paddingBottom: 6,
          }}
        >
          <Text style={{ fontFamily: fonts.display.semibold, fontSize: 22, color: t.text }}>
            {parseYmd(d.date).getUTCDate()}
          </Text>
          <Text style={{ fontFamily: fonts.sans.medium, fontSize: 13, color: t.text }}>
            {relDay(d.date, today)}
          </Text>
          <Text style={[text.bodySm, { fontSize: 12.5, color: t.textMuted }]}>
            {longDay(d.date)}
          </Text>
        </View>
        {rows(d.entries)}
      </View>
    ))
  );

  const body = nothingMonitored ? (
    <View testID="cal-nothing-monitored" style={{ paddingTop: 24 }}>
      <EmptyState
        layout="screen"
        variant="primary"
        icon={CalendarPlus}
        title="Nothing to show yet"
        body="Release dates appear here for series you monitor. Find something in Discover and turn monitoring on."
        actionLabel="Go to Discover"
        actionTestID="cal-go-discover"
        onAction={() => tabNav?.navigate('Discover', { screen: 'DiscoverHome' })}
      />
    </View>
  ) : view === 'month' ? (
    monthBody
  ) : (
    agendaBody
  );

  return (
    <View testID="screen-calendar" style={{ flex: 1, backgroundColor: t.bg }}>
      <PushBar
        backLabel="Home"
        onBack={() => nav.goBack()}
        title="Calendar"
        scrolled={scrolled}
        actions={
          <BarIconButton
            testID="cal-subscribe"
            icon={CalendarPlus}
            label="Subscribe to this calendar"
            onPress={() => setSubscribe(true)}
          />
        }
      />
      <ScrollView
        testID="screen-calendar-scroll"
        stickyHeaderIndices={[1]}
        onScroll={onScroll}
        scrollEventThrottle={32}
        showsVerticalScrollIndicator={false}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={onRefresh}
            tintColor={t.primary}
            colors={[t.primary]}
            progressBackgroundColor={t.elevated}
          />
        }
        contentContainerStyle={{ paddingTop: 4, paddingBottom: bottom }}
      >
        <View style={{ paddingHorizontal: SCREEN_GUTTER }}>
          {android ? statsLine : <LargeTitle title="Calendar" subtitle={statsLine} />}
          <View style={{ marginTop: 16 }}>
            <Segmented
              label="View"
              testID="cal-view"
              value={view}
              onChange={setView}
              options={[
                { value: 'month', label: 'Month' },
                { value: 'agenda', label: 'Upcoming' },
              ]}
            />
          </View>
        </View>
        <View
          style={{
            marginTop: 12,
            paddingVertical: 10,
            paddingHorizontal: SCREEN_GUTTER,
            backgroundColor: t.bg,
          }}
        >
          <CalendarChips
            type={type}
            onType={setType}
            counts={typeCounts(chipBase)}
            total={chipBase.length}
            monitoredOnly={monitoredOnly}
            onMonitoredOnly={setMonitoredOnly}
          />
        </View>
        <View style={{ paddingHorizontal: SCREEN_GUTTER }}>{body}</View>
      </ScrollView>
      <SubscribeSheet open={subscribe} onClose={() => setSubscribe(false)} />
    </View>
  );
}
