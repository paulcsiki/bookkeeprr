import { useRef } from 'react';
import { Pressable, Text, View } from 'react-native';
import { ChevronRight } from 'lucide-react-native';
import { Cover, typeColor, type Rect } from '@/components/kit';
import { useTokens } from '@/theme/ThemeProvider';
import { fonts } from '@/theme/typography';
import type { CalendarEntry } from '@/api/schemas';
import { StatusPill } from './StatusPill';
import { isTarget, relDay, releaseStatus, unitLine } from './calendarModel';

/**
 * One release (mock `Row`): 44x64 cover with a content-type stripe, series
 * title, content-aware unit line, status pill (+ relative day), chevron.
 * Unmonitored releases are dimmed. Tapping opens the series.
 */
export function ReleaseRow({
  entry,
  today,
  showDay,
  onOpen,
  onOpenAt,
}: {
  entry: CalendarEntry;
  today: string;
  showDay?: boolean;
  onOpen: (seriesId: number) => void;
  /** Tablet: tapping measures the row and hands its window rect over (a popover anchors to it) instead of opening the series. */
  onOpenAt?: ((entry: CalendarEntry, anchor: Rect) => void) | undefined;
}) {
  const t = useTokens();
  const ref = useRef<View>(null);
  const status = releaseStatus(entry, today);
  const unit = unitLine(entry);
  return (
    <Pressable
      ref={ref}
      testID={`cal-release-${entry.volumeId}`}
      accessibilityRole="button"
      accessibilityLabel={`${entry.seriesTitle}${unit ? `, ${unit}` : ''}, ${status.label}`}
      onPress={() => {
        if (!onOpenAt) return onOpen(entry.seriesId);
        ref.current?.measureInWindow((x, y, width, height) =>
          onOpenAt(entry, { x, y, width, height }),
        );
      }}
      style={({ pressed }) => ({
        flexDirection: 'row',
        alignItems: 'center',
        gap: 12,
        minHeight: 76,
        paddingVertical: 8,
        opacity: (pressed ? 0.7 : 1) * (isTarget(entry) ? 1 : 0.6),
      })}
    >
      <View style={{ width: 44, height: 64 }}>
        <Cover
          uri={entry.coverUrl}
          title={entry.seriesTitle}
          type={entry.contentType}
          size="sm"
          ratio={44 / 64}
          radius={6}
        />
        <View
          style={{
            position: 'absolute',
            left: -6,
            top: 4,
            bottom: 4,
            width: 3,
            borderRadius: 2,
            backgroundColor: typeColor(t, entry.contentType),
          }}
        />
      </View>
      <View style={{ flex: 1, minWidth: 0 }}>
        <Text
          numberOfLines={1}
          style={{ fontFamily: fonts.sans.semibold, fontSize: 15, lineHeight: 20, color: t.text }}
        >
          {entry.seriesTitle}
        </Text>
        {unit ? (
          <Text
            numberOfLines={1}
            style={{
              fontFamily: fonts.sans.regular,
              fontSize: 13,
              lineHeight: 18,
              color: t.textMuted,
            }}
          >
            {unit}
          </Text>
        ) : null}
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 4 }}>
          <StatusPill status={status} testID={`cal-status-${entry.volumeId}`} />
          {showDay ? (
            <Text style={{ fontFamily: fonts.mono.regular, fontSize: 11, color: t.textMuted }}>
              {relDay(entry.date, today)}
            </Text>
          ) : null}
        </View>
      </View>
      <ChevronRight size={16} color={t.textMuted} strokeWidth={2} />
    </Pressable>
  );
}
