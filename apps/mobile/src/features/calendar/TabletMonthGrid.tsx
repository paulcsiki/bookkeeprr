import { useRef, useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import { Check } from 'lucide-react-native';
import { Skeleton, typeColor, type Rect } from '@/components/kit';
import { useTokens } from '@/theme/ThemeProvider';
import { mixSolid } from '@/theme/color';
import { fonts } from '@/theme/typography';
import { ymd } from '@/lib/calendar';
import type { CalendarEntry } from '@/api/schemas';
import {
  WEEKDAY_SHORT,
  cellChips,
  cellFit,
  dayDiff,
  isTarget,
  longDay,
  monthCells,
  releaseStatus,
} from './calendarModel';

/** A press target that reports its window rect (a popover anchors to it). */
function useAnchorPress(onAnchor: (rect: Rect) => void) {
  const ref = useRef<View>(null);
  const press = () =>
    ref.current?.measureInWindow((x, y, width, height) => onAnchor({ x, y, width, height }));
  return { ref, press };
}

/** One release in a day cell: type stripe, series title, on-disk tick. */
function CellChip({
  entry,
  today,
  onOpen,
}: {
  entry: CalendarEntry;
  today: string;
  onOpen: (entry: CalendarEntry, anchor: Rect) => void;
}) {
  const t = useTokens();
  const { ref, press } = useAnchorPress((rect) => onOpen(entry, rect));
  const color = typeColor(t, entry.contentType);
  const status = releaseStatus(entry, today);
  return (
    <Pressable
      ref={ref}
      testID={`cal-cell-release-${entry.volumeId}`}
      accessibilityRole="button"
      accessibilityLabel={`${entry.seriesTitle}, ${status.label}`}
      onPress={press}
      style={{
        height: 19,
        flexDirection: 'row',
        alignItems: 'center',
        gap: 4,
        borderRadius: 6,
        paddingHorizontal: 4,
        backgroundColor: mixSolid(color, t.elevated2, 0.22),
        opacity: isTarget(entry) ? 1 : 0.6,
      }}
    >
      <View style={{ width: 3, height: 12, borderRadius: 2, backgroundColor: color }} />
      <Text
        numberOfLines={1}
        style={{
          flex: 1,
          fontFamily: status.kind === 'missing' ? fonts.sans.semibold : fonts.sans.regular,
          fontSize: 11.5,
          color: t.text,
        }}
      >
        {entry.seriesTitle}
      </Text>
      {status.kind === 'ondisk' ? <Check size={12} color={t.ok} strokeWidth={3} /> : null}
    </Pressable>
  );
}

function MoreLink({
  date,
  extra,
  onOpen,
}: {
  date: string;
  extra: number;
  onOpen: (date: string, anchor: Rect) => void;
}) {
  const t = useTokens();
  const { ref, press } = useAnchorPress((rect) => onOpen(date, rect));
  return (
    <Pressable
      ref={ref}
      testID={`cal-more-${date}`}
      accessibilityRole="button"
      accessibilityLabel={`${extra} more on ${longDay(date)}`}
      onPress={press}
      style={{ paddingHorizontal: 4, minHeight: 16, justifyContent: 'center' }}
    >
      <Text style={{ fontFamily: fonts.mono.regular, fontSize: 10.5, color: t.textMuted }}>
        {`+${extra} more`}
      </Text>
    </Pressable>
  );
}

/**
 * The tablet month grid (design: the iPad Calendar). A weekday header, then 5
 * or 6 week rows that share the available height; each day cell lists as many
 * of its releases as fit (`cellFit` from the measured grid height), one fewer
 * plus "+N more" when there are more. A chip opens the release popover, "+N
 * more" the day popover; a cell press selects the day. Out-of-month days are
 * dimmed and inert.
 * testIDs: `cal-grid`, `cal-day-<date>`, `cal-cell-release-<id>`, `cal-more-<date>`.
 */
export function TabletMonthGrid({
  monthStart,
  today,
  selected,
  byDay,
  loading,
  onSelect,
  onOpenRelease,
  onOpenDay,
}: {
  monthStart: Date;
  today: string;
  selected: string;
  byDay: Map<string, CalendarEntry[]>;
  loading: boolean;
  onSelect: (date: string) => void;
  onOpenRelease: (entry: CalendarEntry, anchor: Rect) => void;
  onOpenDay: (date: string, anchor: Rect) => void;
}) {
  const t = useTokens();
  const cells = monthCells(monthStart);
  const weeks = cells.length / 7;
  const month = monthStart.getUTCMonth();
  const [gridH, setGridH] = useState(0);
  // Until the grid is measured, assume the iPad landscape height.
  const fit = gridH > 0 ? cellFit(gridH / weeks) : 3;

  return (
    <View style={{ flex: 1, minHeight: 0, paddingHorizontal: 12, paddingBottom: 12 }}>
      <View style={{ flexDirection: 'row' }}>
        {WEEKDAY_SHORT.map((d) => (
          <Text
            key={d}
            style={{
              flex: 1,
              paddingVertical: 6,
              paddingRight: 8,
              textAlign: 'right',
              fontFamily: fonts.mono.regular,
              fontSize: 11,
              letterSpacing: 1.1,
              textTransform: 'uppercase',
              color: t.textMuted,
            }}
          >
            {d}
          </Text>
        ))}
      </View>
      <View
        testID="cal-grid"
        onLayout={(e) => setGridH(Math.round(e.nativeEvent.layout.height))}
        style={{
          flex: 1,
          minHeight: 0,
          borderRadius: 16,
          borderWidth: 1,
          borderColor: t.border,
          overflow: 'hidden',
        }}
      >
        {Array.from({ length: weeks }, (_, w) => (
          <View key={w} style={{ flex: 1, flexDirection: 'row', minHeight: 0 }}>
            {cells.slice(w * 7, w * 7 + 7).map((c, i) => {
              const key = ymd(c);
              const out = c.getUTCMonth() !== month;
              const isToday = key === today;
              const isSel = key === selected && !out;
              const past = dayDiff(key, today) < 0;
              const list = byDay.get(key) ?? [];
              const { shown, extra } = cellChips(list, fit);
              const numBg = isToday ? t.primary : isSel ? t.text : undefined;
              const numFg = isToday ? t.primaryFg : isSel ? t.bg : past ? t.textMuted : t.text;
              return (
                <Pressable
                  key={key}
                  testID={`cal-day-${key}`}
                  accessibilityRole="button"
                  accessibilityLabel={`${longDay(key)}, ${list.length} releases`}
                  accessibilityState={{ selected: isSel, disabled: out }}
                  disabled={out}
                  onPress={() => onSelect(key)}
                  style={({ pressed }) => ({
                    flex: 1,
                    minWidth: 0,
                    minHeight: 0,
                    overflow: 'hidden',
                    gap: 3,
                    padding: 6,
                    borderLeftWidth: i === 0 ? 0 : 1,
                    borderTopWidth: w === 0 ? 0 : 1,
                    borderColor: t.border,
                    opacity: out ? 0.3 : 1,
                    backgroundColor: isSel ? t.elevated : pressed && !out ? t.hover : undefined,
                  })}
                >
                  <View
                    style={{
                      alignSelf: 'flex-end',
                      width: 28,
                      height: 28,
                      borderRadius: 14,
                      alignItems: 'center',
                      justifyContent: 'center',
                      backgroundColor: numBg,
                    }}
                  >
                    <Text
                      style={{
                        fontFamily: isToday || isSel ? fonts.mono.medium : fonts.mono.regular,
                        fontSize: 13,
                        color: numFg,
                      }}
                    >
                      {c.getUTCDate()}
                    </Text>
                  </View>
                  {out ? null : loading ? (
                    <Skeleton width="80%" height={16} />
                  ) : (
                    <>
                      {shown.map((e) => (
                        <CellChip key={e.volumeId} entry={e} today={today} onOpen={onOpenRelease} />
                      ))}
                      {extra > 0 ? <MoreLink date={key} extra={extra} onOpen={onOpenDay} /> : null}
                    </>
                  )}
                </Pressable>
              );
            })}
          </View>
        ))}
      </View>
    </View>
  );
}
