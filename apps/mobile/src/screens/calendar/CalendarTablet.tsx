import { useCallback, useMemo, useState, type ReactNode } from 'react';
import { Pressable, RefreshControl, ScrollView, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useNavigation } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import type { BottomTabNavigationProp } from '@react-navigation/bottom-tabs';
import {
  ArrowUpRight,
  CalendarPlus,
  ChevronLeft,
  ChevronRight,
  CloudOff,
  EyeOff,
  RefreshCw,
} from 'lucide-react-native';
import {
  BackButton,
  BarIconButton,
  Button,
  Cover,
  EmptyState,
  Glass,
  ProgressBar,
  Segmented,
  Skeleton,
  TabletPopover,
  TypePill,
  useKitPlatform,
  useShellInsets,
  type Rect,
  useBottomClearance,
} from '@/components/kit';
import { useLayout } from '@/responsive/useLayout';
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
  isMonitored,
  isTarget,
  floorUnit,
  longDay,
  monthName,
  monthStats,
  nextAfterMonth,
  relDay,
  releaseStatus,
  typeCounts,
  unitLine,
} from '@/features/calendar/calendarModel';
import { CalendarChips } from '@/features/calendar/CalendarChips';
import { useCalendarPlace, type CalView } from '@/features/calendar/calendarPlace';
import { ReleaseRow } from '@/features/calendar/ReleaseRow';
import { StatusPill } from '@/features/calendar/StatusPill';
import { SubscribeSheet } from '@/features/calendar/SubscribeSheet';
import { TabletMonthGrid } from '@/features/calendar/TabletMonthGrid';
import { openSeriesInLibrary } from '@/navigation/openSeriesInLibrary';
import type { AppTabsParamList, HomeStackParamList } from '@/navigation/types';
import type { CalendarEntry } from '@/api/schemas';

type Pop =
  | { kind: 'release'; entry: CalendarEntry; anchor: Rect }
  | { kind: 'day'; date: string; anchor: Rect };

/** Page column for the agenda (design: 1180, 32 gutters). */
const AGENDA_MAX = 1180;

/**
 * Release calendar on tablets (MagicPath "Tablet - Calendar"), pushed from
 * Home. The iPad Calendar pattern: a toolbar (back, month title with the stats
 * line, Today / previous / next, Month | Upcoming, Subscribe), the filter
 * chips, and a month grid that fills the screen with each day's releases in
 * its cell. A release opens a popover beside it ("Open series"); "+N more"
 * opens the whole day in the same popover. Upcoming is a two-column agenda
 * using the same popover. Subscribe is a sheet. Data and rules are the
 * phone calendar's (`calendarModel`).
 */
export default function CalendarTablet() {
  const t = useTokens();
  const bottomClearance = useBottomClearance(64);
  const android = useKitPlatform() === 'android';
  const insets = useSafeAreaInsets();
  const layout = useLayout();
  const { trailing } = useShellInsets();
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
  const [pop, setPop] = useState<Pop | null>(null);

  const cal = useCalendar(month);
  const upcoming = useUpcomingReleases();
  const summary = useLibrarySummary();
  const nothingMonitored = summary.data?.monitored === 0;
  const calLoading = cal.isPending;
  const calFailed = cal.isError && !cal.data;
  const upcomingFailed = upcoming.isError && !upcoming.data;

  const monthStart = parseMonthKey(month);
  const all = useMemo(() => cal.data?.entries ?? [], [cal.data]);
  const countBase = useMemo(
    () => filterEntries(all, 'all', monitoredOnly).filter((e) => inMonth(e, monthStart)),
    [all, monitoredOnly, monthStart],
  );
  const visibleMonth = useMemo(() => filterEntries(countBase, type, false), [countBase, type]);
  const byDay = useMemo(() => groupByDay(visibleMonth), [visibleMonth]);
  const stats = monthStats(visibleMonth, today);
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
  // A day popover lists the visible releases of that day, whichever view opened it.
  const dayEntries = (date: string): CalendarEntry[] =>
    (view === 'month' ? byDay.get(date) : undefined) ??
    upcomingVisible.filter((e) => e.date === date);

  const openSeries = (seriesId: number) => {
    setPop(null);
    if (tabNav) openSeriesInLibrary(tabNav, seriesId);
  };
  const showMonth = (key: string, day?: string) => {
    setMonth(key);
    setSelected(day ?? (key === monthKey(todayUtc()) ? today : `${key}-01`));
  };
  const go = (delta: number) => showMonth(monthKey(addMonthsUtc(monthStart, delta)));
  const openRelease = (entry: CalendarEntry, anchor: Rect) =>
    setPop({ kind: 'release', entry, anchor });
  const openDay = (date: string, anchor: Rect) => {
    setSelected(date);
    setPop({ kind: 'day', date, anchor });
  };

  const onRefresh = useCallback(() => {
    setRefreshing(true);
    void Promise.all([cal.refetch(), upcoming.refetch(), summary.refetch()]).finally(() =>
      setRefreshing(false),
    );
  }, [cal, upcoming, summary]);

  // ---- toolbar ------------------------------------------------------------

  const pill = (label: string, onPress: () => void, testID: string) => {
    const label_ = (
      <Text
        style={{
          fontFamily: fonts.sans.medium,
          fontSize: 14,
          color: android ? t.primary : t.text,
        }}
      >
        {label}
      </Text>
    );
    return (
      <Pressable
        testID={testID}
        accessibilityRole="button"
        onPress={onPress}
        style={({ pressed }) => ({ opacity: pressed ? 0.8 : 1 })}
      >
        {android ? (
          <View
            style={{
              height: 40,
              justifyContent: 'center',
              paddingHorizontal: 16,
              borderRadius: 20,
              borderWidth: 1,
              borderColor: t.textMuted,
            }}
          >
            {label_}
          </View>
        ) : (
          <Glass
            radius={20}
            shadow={false}
            style={{ height: 40, justifyContent: 'center', paddingHorizontal: 16 }}
          >
            {label_}
          </Glass>
        )}
      </Pressable>
    );
  };

  const statsLine = calLoading ? (
    <View style={{ marginTop: 6 }}>
      <Skeleton testID="cal-stats-skeleton" width={208} height={12} />
    </View>
  ) : nothingMonitored || calFailed || view === 'agenda' ? null : (
    <Text testID="cal-stats" numberOfLines={1} style={[text.mono, { color: t.textMuted }]}>
      {stats.total} in {monthName(monthStart)} / {stats.disk} on disk
      {stats.missing > 0 ? (
        <>
          {' / '}
          <Text style={{ color: t.err }}>{stats.missing} missing</Text>
        </>
      ) : null}
      {` / ${stats.coming} to come`}
    </Text>
  );

  const compactToolbar = layout.width - (android ? 96 : 0) - trailing < 680;
  const monthNav =
    view === 'month' ? (
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
        {pill('Today', () => showMonth(monthKey(todayUtc()), today), 'cal-today')}
        <BarIconButton
          testID="cal-prev"
          icon={ChevronLeft}
          iconSize={20}
          label="Previous month"
          onPress={() => go(-1)}
        />
        <BarIconButton
          testID="cal-next"
          icon={ChevronRight}
          iconSize={20}
          label="Next month"
          onPress={() => go(1)}
        />
      </View>
    ) : null;
  const viewPicker = (
    <View style={{ width: 220, flexShrink: 1 }}>
      <Segmented
        label="View"
        testID="cal-view"
        size="sm"
        value={view}
        onChange={(v: CalView) => {
          setPop(null);
          setView(v);
        }}
        options={[
          { value: 'month', label: 'Month' },
          { value: 'agenda', label: 'Upcoming' },
        ]}
      />
    </View>
  );

  const toolbar = (
    <View testID="cal-toolbar">
      <View
        style={{
          flexDirection: 'row',
          alignItems: 'center',
          gap: 8,
          paddingHorizontal: 20,
          paddingTop: android ? Math.max(insets.top, 20) + 8 : 16,
          paddingBottom: 8,
          paddingRight: 20 + trailing,
        }}
      >
        <BackButton testID="cal-back" label="Back to Home" onBack={() => nav.goBack()} />
        <View style={{ flex: 1, minWidth: 0, paddingLeft: 8 }}>
          <Text
            testID="cal-title"
            accessibilityRole="header"
            numberOfLines={1}
            style={
              android
                ? { fontFamily: fonts.sans.regular, fontSize: 22, lineHeight: 28, color: t.text }
                : {
                    fontFamily: fonts.display.semibold,
                    fontSize: 30,
                    lineHeight: 36,
                    letterSpacing: -0.6,
                    color: t.text,
                  }
            }
          >
            {view === 'month'
              ? `${monthName(monthStart)} ${monthStart.getUTCFullYear()}`
              : 'Upcoming'}
          </Text>
          {statsLine}
        </View>
        {compactToolbar ? null : monthNav}
        {compactToolbar ? null : viewPicker}
        <BarIconButton
          testID="cal-subscribe"
          icon={CalendarPlus}
          iconSize={20}
          label="Subscribe to this calendar"
          onPress={() => setSubscribe(true)}
        />
      </View>
      {compactToolbar ? (
        <View
          style={{
            flexDirection: 'row',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 8,
            paddingHorizontal: 20,
            paddingBottom: 8,
          }}
        >
          {monthNav ?? <View />}
          {viewPicker}
        </View>
      ) : null}
    </View>
  );

  const chips = nothingMonitored ? null : (
    <View style={{ paddingHorizontal: 20, paddingBottom: 12 }}>
      <CalendarChips
        bleed={0}
        type={type}
        onType={setType}
        counts={typeCounts(chipBase)}
        total={chipBase.length}
        monitoredOnly={monitoredOnly}
        onMonitoredOnly={setMonitoredOnly}
      />
    </View>
  );

  // ---- bodies -------------------------------------------------------------

  const emptyMonthCard = (
    <View
      pointerEvents="box-none"
      style={{ position: 'absolute', left: 0, right: 0, top: '38%', alignItems: 'center' }}
    >
      <View
        testID="cal-empty-month"
        style={{
          width: '90%',
          maxWidth: 420,
          borderRadius: 16,
          borderWidth: 1,
          borderColor: t.border,
          backgroundColor: t.surface,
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
    </View>
  );

  const monthBody = (
    <View style={{ flex: 1, minHeight: 0 }}>
      <TabletMonthGrid
        monthStart={monthStart}
        today={today}
        selected={selected}
        byDay={byDay}
        loading={calLoading}
        onSelect={setSelected}
        onOpenRelease={openRelease}
        onOpenDay={openDay}
      />
      {!calLoading && visibleMonth.length === 0 ? emptyMonthCard : null}
    </View>
  );

  const agendaGroups = agenda.map((d) => (
    <View
      key={d.date}
      testID={`cal-agenda-${d.date}`}
      style={{ marginTop: 16, width: layout.twoPane ? '48%' : '100%' }}
    >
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
        <Text style={{ fontFamily: fonts.display.semibold, fontSize: 24, color: t.text }}>
          {parseYmd(d.date).getUTCDate()}
        </Text>
        <Text style={{ fontFamily: fonts.sans.medium, fontSize: 13.5, color: t.text }}>
          {relDay(d.date, today)}
        </Text>
        <Text style={[text.bodySm, { fontSize: 12.5, color: t.textMuted }]}>{longDay(d.date)}</Text>
      </View>
      <View style={{ paddingHorizontal: 8 }}>
        {d.entries.map((e) => (
          <ReleaseRow
            key={e.volumeId}
            entry={e}
            today={today}
            onOpen={openSeries}
            onOpenAt={openRelease}
          />
        ))}
      </View>
    </View>
  ));

  const agendaBody = (
    <ScrollView
      testID="cal-agenda-scroll"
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
      contentContainerStyle={{ paddingBottom: bottomClearance }}
    >
      <View
        style={{
          width: '100%',
          maxWidth: AGENDA_MAX,
          alignSelf: 'center',
          paddingHorizontal: 32,
        }}
      >
        {upcoming.isPending ? (
          <View testID="cal-rows-skeleton" style={{ marginTop: 16, gap: 12 }}>
            {[0, 1, 2].map((i) => (
              <Skeleton key={i} width="100%" height={64} />
            ))}
          </View>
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
          <View
            style={{
              flexDirection: 'row',
              flexWrap: 'wrap',
              justifyContent: 'space-between',
            }}
          >
            {agendaGroups}
          </View>
        )}
      </View>
    </ScrollView>
  );

  let body: ReactNode;
  if (nothingMonitored) {
    body = (
      <View
        testID="cal-nothing-monitored"
        style={{ alignSelf: 'center', width: '100%', maxWidth: 440, paddingTop: 56 }}
      >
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
    );
  } else if (view === 'agenda') {
    body = agendaBody;
  } else if (calFailed) {
    body = (
      <View style={{ paddingTop: 24, paddingHorizontal: 20 }}>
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
    );
  } else {
    body = monthBody;
  }

  return (
    <View testID="screen-calendar" style={{ flex: 1, backgroundColor: t.bg }}>
      {toolbar}
      {chips}
      {body}

      <TabletPopover
        open={pop !== null}
        onClose={() => setPop(null)}
        label={pop?.kind === 'day' ? 'Day releases' : 'Release details'}
        anchor={pop?.anchor ?? null}
        width={340}
        testID="cal-popover"
      >
        {pop?.kind === 'release' ? (
          <ReleaseDetails
            entry={pop.entry}
            today={today}
            onOpenSeries={() => openSeries(pop.entry.seriesId)}
          />
        ) : pop?.kind === 'day' ? (
          <View testID="cal-day-popover">
            <View style={{ flexDirection: 'row', alignItems: 'baseline', gap: 8, marginBottom: 4 }}>
              <Text style={{ fontFamily: fonts.sans.semibold, fontSize: 16, color: t.text }}>
                {relDay(pop.date, today)}
              </Text>
              <Text style={[text.bodySm, { fontSize: 12.5, color: t.textMuted }]}>
                {longDay(pop.date)}
              </Text>
            </View>
            <ScrollView style={{ maxHeight: 360 }} showsVerticalScrollIndicator={false}>
              {dayEntries(pop.date).map((e) => (
                <ReleaseRow
                  key={e.volumeId}
                  entry={e}
                  today={today}
                  onOpen={openSeries}
                  onOpenAt={openRelease}
                />
              ))}
            </ScrollView>
          </View>
        ) : null}
      </TabletPopover>
      <SubscribeSheet open={subscribe} onClose={() => setSubscribe(false)} />
    </View>
  );
}

/**
 * The release popover's content: cover, type and status pills, title, unit
 * line, "by / when", a download bar while one is active, a note when the
 * series is not monitored, and Open series. (Read / Listen and Search now
 * from the design are follow-ups: a calendar entry carries no file or search
 * handle.)
 */
function ReleaseDetails({
  entry,
  today,
  onOpenSeries,
}: {
  entry: CalendarEntry;
  today: string;
  onOpenSeries: () => void;
}) {
  const t = useTokens();
  const status = releaseStatus(entry, today);
  const unit = unitLine(entry);
  const by = [entry.author, relDay(entry.date, today)].filter(Boolean).join(' · ');
  const pct = entry.download?.progress != null ? Math.round(entry.download.progress * 100) : null;
  return (
    <View testID="cal-release-details">
      <View style={{ flexDirection: 'row', gap: 14 }}>
        <View style={{ width: 72 }}>
          <Cover
            uri={entry.coverUrl}
            title={entry.seriesTitle}
            type={entry.contentType}
            ratio={72 / 108}
            radius={10}
          />
        </View>
        <View style={{ flex: 1, minWidth: 0, justifyContent: 'flex-end', gap: 4 }}>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 6 }}>
            <TypePill type={entry.contentType} size="xs" />
            <StatusPill status={status} testID="cal-pop-status" />
          </View>
          <Text
            numberOfLines={3}
            style={{
              fontFamily: fonts.display.semibold,
              fontSize: 19,
              lineHeight: 23,
              color: t.text,
            }}
          >
            {entry.seriesTitle}
          </Text>
          {unit ? (
            <Text style={{ fontFamily: fonts.sans.regular, fontSize: 13.5, color: t.textMuted }}>
              {unit}
            </Text>
          ) : null}
          <Text style={{ fontFamily: fonts.mono.regular, fontSize: 11.5, color: t.textMuted }}>
            {by}
          </Text>
        </View>
      </View>
      {pct !== null ? (
        <View style={{ marginTop: 12 }}>
          <ProgressBar pct={pct} />
        </View>
      ) : null}
      {!isTarget(entry) ? (
        <View
          style={{
            marginTop: 12,
            flexDirection: 'row',
            alignItems: 'center',
            gap: 8,
            borderRadius: 12,
            backgroundColor: t.elevated,
            paddingHorizontal: 12,
            paddingVertical: 10,
          }}
        >
          <EyeOff size={16} color={t.textMuted} />
          <Text
            style={{ flex: 1, fontFamily: fonts.sans.regular, fontSize: 13, color: t.textMuted }}
          >
            {isMonitored(entry)
              ? `Future only grabs ${
                  entry.futureFloor != null
                    ? `what comes after ${floorUnit(entry)}`
                    : 'new releases'
                }, so this one won't be grabbed.`
              : "Not monitored, so it won't be grabbed."}
          </Text>
        </View>
      ) : null}
      <View style={{ marginTop: 16 }}>
        <Button
          testID="cal-pop-open-series"
          label="Open series"
          variant="secondary"
          icon={ArrowUpRight}
          onPress={onOpenSeries}
        />
      </View>
    </View>
  );
}
