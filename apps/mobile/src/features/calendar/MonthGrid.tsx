import { useRef } from 'react';
import { Pressable, Text, View } from 'react-native';
import { ChevronLeft, ChevronRight } from 'lucide-react-native';
import { typeColor } from '@/components/kit';
import { useTokens } from '@/theme/ThemeProvider';
import { TRANSPARENT } from '@/theme/color';
import { fonts } from '@/theme/typography';
import { ymd } from '@/lib/calendar';
import type { CalendarEntry } from '@/api/schemas';
import { dayDiff, dayDots, longDay, monthCells, monthName } from './calendarModel';

const DOW = ['S', 'M', 'T', 'W', 'T', 'F', 'S'] as const;
const SWIPE = 50;

/**
 * Compact month grid (mock "compact grid"): month heading with Today and
 * previous / next, weekday initials, 52px day cells with a 32px number circle
 * and up to three content-type dots. A horizontal swipe changes month.
 */
export function MonthGrid({
  monthStart,
  today,
  selected,
  byDay,
  onSelect,
  onMonth,
  onToday,
}: {
  monthStart: Date;
  today: string;
  selected: string;
  byDay: Map<string, CalendarEntry[]>;
  onSelect: (date: string) => void;
  onMonth: (delta: number) => void;
  onToday: () => void;
}) {
  const t = useTokens();
  const start = useRef<{ x: number; y: number } | null>(null);
  const month = monthStart.getUTCMonth();
  const cells = monthCells(monthStart);

  return (
    <View>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4, marginTop: 8 }}>
        <Text
          testID="cal-month-title"
          accessibilityRole="header"
          style={{
            flex: 1,
            fontFamily: fonts.display.semibold,
            fontSize: 20,
            lineHeight: 26,
            color: t.text,
          }}
        >
          {monthName(monthStart)} {monthStart.getUTCFullYear()}
        </Text>
        <Pressable
          testID="cal-today"
          accessibilityRole="button"
          accessibilityLabel="Go to today"
          onPress={onToday}
          style={{ height: 36, paddingHorizontal: 12, justifyContent: 'center', borderRadius: 999 }}
        >
          <Text style={{ fontFamily: fonts.sans.medium, fontSize: 14, color: t.primary }}>
            Today
          </Text>
        </Pressable>
        {(
          [
            ['cal-prev', 'Previous month', ChevronLeft, -1],
            ['cal-next', 'Next month', ChevronRight, 1],
          ] as const
        ).map(([id, label, Icon, delta]) => (
          <Pressable
            key={id}
            testID={id}
            accessibilityRole="button"
            accessibilityLabel={label}
            onPress={() => onMonth(delta)}
            style={({ pressed }) => ({
              width: 40,
              height: 40,
              borderRadius: 20,
              alignItems: 'center',
              justifyContent: 'center',
              backgroundColor: pressed ? t.hover : TRANSPARENT,
            })}
          >
            <Icon size={20} color={t.text} strokeWidth={2} />
          </Pressable>
        ))}
      </View>

      <View
        testID="cal-grid"
        style={{ marginTop: 8 }}
        onTouchStart={(e) => {
          start.current = { x: e.nativeEvent.pageX, y: e.nativeEvent.pageY };
        }}
        onTouchEnd={(e) => {
          const s = start.current;
          start.current = null;
          if (!s) return;
          const dx = e.nativeEvent.pageX - s.x;
          const dy = e.nativeEvent.pageY - s.y;
          if (Math.abs(dx) > SWIPE && Math.abs(dx) > Math.abs(dy)) onMonth(dx < 0 ? 1 : -1);
        }}
      >
        <View style={{ flexDirection: 'row', paddingBottom: 4 }}>
          {DOW.map((d, i) => (
            <Text
              key={i}
              style={{
                flex: 1,
                textAlign: 'center',
                fontFamily: fonts.mono.regular,
                fontSize: 11,
                color: t.textMuted,
              }}
            >
              {d}
            </Text>
          ))}
        </View>
        {/* Explicit week rows with flex cells: percentage widths round past
            100% on iOS and wrap the seventh column. */}
        <View style={{ gap: 4 }}>
          {Array.from({ length: cells.length / 7 }, (_, w) => (
            <View key={w} style={{ flexDirection: 'row' }}>
              {cells.slice(w * 7, w * 7 + 7).map((c) => {
                const key = ymd(c);
                const list = byDay.get(key) ?? [];
                const out = c.getUTCMonth() !== month;
                const isToday = key === today;
                const isSel = key === selected && !out;
                const past = dayDiff(key, today) < 0;
                // Never transparent: on Android a view whose background goes from
                // transparent to a colour can lose its corner radius (renders square).
                const circleBg = isSel ? (isToday ? t.primary : t.text) : t.bg;
                const numColor = isSel
                  ? isToday
                    ? t.primaryFg
                    : t.bg
                  : isToday
                    ? t.primary
                    : past
                      ? t.textMuted
                      : t.text;
                return (
                  <Pressable
                    key={key}
                    testID={`cal-day-${key}`}
                    accessibilityRole="button"
                    accessibilityLabel={`${longDay(key)}, ${list.length} release${list.length === 1 ? '' : 's'}`}
                    accessibilityState={{ selected: isSel, disabled: out }}
                    disabled={out}
                    onPress={() => onSelect(key)}
                    style={({ pressed }) => ({
                      flex: 1,
                      height: 52,
                      alignItems: 'center',
                      paddingTop: 6,
                      gap: 4,
                      borderRadius: 12,
                      opacity: out ? 0.25 : 1,
                      backgroundColor: pressed && !out ? t.hover : TRANSPARENT,
                    })}
                  >
                    <View
                      key={isSel ? `sel-${key}` : key}
                      style={{
                        width: 32,
                        height: 32,
                        borderRadius: 16,
                        alignItems: 'center',
                        justifyContent: 'center',
                        backgroundColor: circleBg,
                      }}
                    >
                      <Text
                        style={{
                          fontFamily: isSel || isToday ? fonts.mono.medium : fonts.mono.regular,
                          fontSize: 14.5,
                          color: numColor,
                        }}
                      >
                        {c.getUTCDate()}
                      </Text>
                    </View>
                    <View style={{ flexDirection: 'row', height: 6, gap: 3 }}>
                      {dayDots(list).map((type) => (
                        <View
                          key={type}
                          testID={`cal-dot-${key}-${type}`}
                          style={{
                            width: 6,
                            height: 6,
                            borderRadius: 3,
                            backgroundColor: typeColor(t, type),
                          }}
                        />
                      ))}
                    </View>
                  </Pressable>
                );
              })}
            </View>
          ))}
        </View>
      </View>
    </View>
  );
}
