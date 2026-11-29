import { Text, View } from 'react-native';
import { Activity, Globe, Grid3x3 } from 'lucide-react-native';
import { useTokens } from '@/theme/ThemeProvider';
import { fonts } from '@/theme/typography';
import { TYPE_NAME, TypePill, typeColor } from '@/components/kit';
import type { DashboardRange } from '@/api/hooks/useDashboard';
import type { DashboardResponse } from '@/api/schemas';
import { PERIOD_NOTE, TYPE_ORDER, compactNum, formatMinutes, minsLabel } from '../model';
import { BigNum, CardNote, Delta, Mins, StatTile, Swatch, TileGrid } from './parts';
import { STAT_ROW_MIN_WIDTH, WidgetCard, useWidgetPanel } from './panel';

const DAY_LETTERS = ['M', 'T', 'W', 'T', 'F', 'S', 'S'];

/**
 * Your reading (mock `PersonalW`): time read, units, finished and streak for
 * the period with deltas vs the previous one (not for All), the favourite
 * format as a pill, and the Monday-first bar chart for the week.
 */
export function PersonalWidget({
  personal,
  period,
  todayIndex,
}: {
  personal: DashboardResponse['personal'];
  period: DashboardRange;
  /** Monday-first index of today (0..6). */
  todayIndex: number;
}) {
  const t = useTokens();
  const panel = useWidgetPanel();
  const statCols = panel.width != null && panel.width >= STAT_ROW_MIN_WIDTH ? 4 : 2;
  const cur = personal.current;
  const prev = personal.previous;
  const showDelta = period !== 'all';
  const week = personal.distribution.slice(0, 7);
  const max = Math.max(1, ...week);
  const empty = cur.minutes === 0;
  return (
    <WidgetCard
      testID="home-widget-personal"
      icon={Activity}
      title="Your reading"
      sub={PERIOD_NOTE[period]}
      action={personal.favType ? <TypePill type={personal.favType} size="xs" /> : undefined}
    >
      <TileGrid columns={statCols}>
        {[
          <StatTile
            key="time"
            label="Time read"
            trailing={showDelta ? <Delta cur={cur.minutes} prev={prev.minutes} /> : undefined}
          >
            <Mins m={cur.minutes} />
          </StatTile>,
          <StatTile
            key="units"
            label="Units"
            trailing={showDelta ? <Delta cur={cur.units} prev={prev.units} /> : undefined}
          >
            <BigNum value={compactNum(cur.units)} />
          </StatTile>,
          <StatTile
            key="finished"
            label="Finished"
            trailing={
              showDelta ? <Delta cur={cur.booksFinished} prev={prev.booksFinished} /> : undefined
            }
          >
            <BigNum value={cur.booksFinished} />
          </StatTile>,
          <StatTile key="streak" label="Streak">
            <BigNum value={cur.streakDays} unit="days" />
          </StatTile>,
        ]}
      </TileGrid>
      {period === 'week' && week.length === 7 ? (
        <View
          testID="home-week-bars"
          accessibilityLabel="Minutes per day this week"
          style={{
            marginTop: 16,
            height: 76,
            flexDirection: 'row',
            alignItems: 'flex-end',
            gap: 8,
          }}
        >
          {week.map((m, i) => {
            const today = i === todayIndex;
            return (
              <View key={i} style={{ flex: 1, alignItems: 'center', gap: 6 }}>
                <View
                  style={{
                    alignSelf: 'stretch',
                    borderRadius: 6,
                    height: Math.max(6, (m / max) * 56),
                    backgroundColor: today ? t.primary : m ? t.elevated2 : t.elevated,
                  }}
                />
                <Text
                  style={{
                    fontFamily: today ? fonts.mono.medium : fonts.mono.regular,
                    fontSize: 10.5,
                    color: today ? t.text : t.textMuted,
                  }}
                >
                  {DAY_LETTERS[i]}
                </Text>
              </View>
            );
          })}
        </View>
      ) : null}
      {empty ? (
        <View style={{ marginTop: 12 }}>
          <CardNote>
            {`Nothing logged ${PERIOD_NOTE[period]}. Time counts as soon as you open the reader or player.`}
          </CardNote>
        </View>
      ) : null}
    </WidgetCard>
  );
}

/** By format (mock `FormatW`): a stacked type bar plus minutes and share per type. */
export function FormatWidget({
  format,
  period,
}: {
  format: DashboardResponse['format'];
  period: DashboardRange;
}) {
  const t = useTokens();
  const f = formatMinutes(format.byType);
  const types = TYPE_ORDER.filter((k) => (f[k] ?? 0) > 0);
  const total = types.reduce((a, k) => a + (f[k] ?? 0), 0);
  const sorted = [...types].sort((a, b) => (f[b] ?? 0) - (f[a] ?? 0));
  return (
    <WidgetCard
      testID="home-widget-format"
      icon={Grid3x3}
      title="By format"
      sub={PERIOD_NOTE[period]}
    >
      {total === 0 ? (
        <CardNote>{`No reading ${PERIOD_NOTE[period]} yet.`}</CardNote>
      ) : (
        <>
          <View
            style={{
              flexDirection: 'row',
              height: 12,
              gap: 2,
              borderRadius: 999,
              overflow: 'hidden',
            }}
          >
            {types.map((k) => (
              <View key={k} style={{ flex: f[k] ?? 0, backgroundColor: typeColor(t, k) }} />
            ))}
          </View>
          <View style={{ marginTop: 12 }}>
            {sorted.map((k, i) => (
              <View
                key={k}
                testID={`home-format-${k}`}
                style={{
                  minHeight: 40,
                  flexDirection: 'row',
                  alignItems: 'center',
                  gap: 10,
                  borderTopWidth: i === 0 ? 0 : 1,
                  borderTopColor: t.border,
                }}
              >
                <Swatch color={typeColor(t, k)} />
                <Text
                  style={{ flex: 1, fontFamily: fonts.sans.regular, fontSize: 14, color: t.text }}
                >
                  {TYPE_NAME[k]}
                </Text>
                <Text style={{ fontFamily: fonts.mono.regular, fontSize: 12.5, color: t.text }}>
                  {minsLabel(f[k] ?? 0)}
                </Text>
                <Text
                  style={{
                    width: 40,
                    textAlign: 'right',
                    fontFamily: fonts.mono.regular,
                    fontSize: 12,
                    color: t.textMuted,
                  }}
                >
                  {`${Math.round(((f[k] ?? 0) / total) * 100)}%`}
                </Text>
              </View>
            ))}
          </View>
        </>
      )}
    </WidgetCard>
  );
}

/** Server totals (mock `ServerW`): household-wide time, finished, units, active members. */
export function ServerWidget({
  server,
  period,
}: {
  server: DashboardResponse['server'];
  period: DashboardRange;
}) {
  const panel = useWidgetPanel();
  const statCols = panel.width != null && panel.width >= STAT_ROW_MIN_WIDTH ? 4 : 2;
  return (
    <WidgetCard
      testID="home-widget-server"
      icon={Globe}
      title="Server totals"
      sub={PERIOD_NOTE[period]}
    >
      <TileGrid columns={statCols}>
        {[
          <StatTile key="time" label="Time read">
            <Mins m={server.minutes} size={18} />
          </StatTile>,
          <StatTile key="finished" label="Finished">
            <BigNum value={server.booksFinished} size={18} />
          </StatTile>,
          <StatTile key="units" label="Units">
            <BigNum value={compactNum(server.units)} size={18} />
          </StatTile>,
          <StatTile key="active" label="Active members">
            <BigNum value={server.activeReaders} size={18} />
          </StatTile>,
        ]}
      </TileGrid>
    </WidgetCard>
  );
}
