import { Pressable, ScrollView, Text, View } from 'react-native';
import { Check, Eye, EyeOff } from 'lucide-react-native';
import { typeColor, useKitPlatform } from '@/components/kit';
import { useTokens } from '@/theme/ThemeProvider';
import { fonts } from '@/theme/typography';
import type { ContentType } from '@/api/schemas';
import { CAL_TYPES, CAL_TYPE_TAB, type TypeFilter } from './calendarModel';

/**
 * Content-type filter chips with this month's counts (zero counts dimmed) and
 * a "Monitored only" toggle. Active chips are solid primary; type chips carry
 * a solid type swatch. Android: M3 filter chips (32dp, 8dp corners, check).
 */
export function CalendarChips({
  type,
  onType,
  counts,
  total,
  monitoredOnly,
  onMonitoredOnly,
  bleed = 20,
}: {
  type: TypeFilter;
  onType: (t: TypeFilter) => void;
  counts: Record<ContentType, number>;
  total: number;
  monitoredOnly: boolean;
  onMonitoredOnly: (on: boolean) => void;
  /** Side padding the strip bleeds into (the phone's 20 gutter; 0 on tablets). */
  bleed?: number | undefined;
}) {
  const t = useTokens();
  const m3 = useKitPlatform() === 'android';

  const chip = ({
    key,
    on,
    label,
    count,
    swatch,
    icon,
    onPress,
  }: {
    key: string;
    on: boolean;
    label: string;
    count?: number;
    swatch?: string;
    icon?: 'eye' | 'eyeOff';
    onPress: () => void;
  }) => {
    const fg = on ? t.primaryFg : t.text;
    const Icon = icon === 'eye' ? Eye : icon === 'eyeOff' ? EyeOff : null;
    return (
      <Pressable
        key={key}
        testID={`cal-chip-${key}`}
        accessibilityRole="button"
        accessibilityState={{ selected: on }}
        onPress={onPress}
        style={{
          flexDirection: 'row',
          alignItems: 'center',
          gap: 6,
          height: m3 ? 32 : 36,
          paddingLeft: m3 && on ? 8 : 12,
          paddingRight: 12,
          borderRadius: m3 ? 8 : 999,
          borderWidth: 1,
          borderColor: on ? t.primary : t.border,
          backgroundColor: on ? t.primary : t.elevated,
          opacity: count === 0 && !on ? 0.5 : 1,
        }}
      >
        {m3 && on ? <Check size={16} color={fg} strokeWidth={2.4} /> : null}
        {swatch ? (
          <View style={{ width: 8, height: 8, borderRadius: 2, backgroundColor: swatch }} />
        ) : null}
        {Icon ? <Icon size={14} color={fg} strokeWidth={2} /> : null}
        <Text style={{ fontFamily: fonts.sans.medium, fontSize: 13.5, color: fg }}>{label}</Text>
        {count !== undefined ? (
          <Text
            style={{
              fontFamily: fonts.mono.regular,
              fontSize: 11,
              color: on ? t.primaryFg : t.textMuted,
              opacity: on ? 0.8 : 1,
            }}
          >
            {count}
          </Text>
        ) : null}
      </Pressable>
    );
  };

  return (
    <ScrollView
      horizontal
      showsHorizontalScrollIndicator={false}
      testID="cal-chips"
      contentContainerStyle={{ gap: 6, paddingHorizontal: bleed }}
      style={{ marginHorizontal: -bleed }}
    >
      {chip({
        key: 'all',
        on: type === 'all',
        label: 'All',
        count: total,
        onPress: () => onType('all'),
      })}
      {CAL_TYPES.map((ct) =>
        chip({
          key: ct,
          on: type === ct,
          label: CAL_TYPE_TAB[ct],
          count: counts[ct],
          swatch: typeColor(t, ct),
          onPress: () => onType(ct),
        }),
      )}
      {chip({
        key: 'monitored',
        on: monitoredOnly,
        label: 'Monitored only',
        icon: monitoredOnly ? 'eye' : 'eyeOff',
        onPress: () => onMonitoredOnly(!monitoredOnly),
      })}
    </ScrollView>
  );
}
