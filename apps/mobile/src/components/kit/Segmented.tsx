import { Pressable, Text, View } from 'react-native';
import { Check } from 'lucide-react-native';
import { useTokens } from '@/theme/ThemeProvider';
import { fonts } from '@/theme/typography';
import { mixSolid, TRANSPARENT } from '@/theme/color';
import { useKitPlatform } from './platform';

export interface SegmentedOption<T extends string> {
  value: T;
  label: string;
  /** Overrides the segment's default `${testID}-${value}` id. */
  testID?: string | undefined;
  /** `err` tints an unselected segment's label red (e.g. "Blocked 3" needs attention). */
  tone?: 'err' | undefined;
}

/**
 * Segmented control (mock `Segmented`): `sunken` track with a hairline border,
 * equal-width segments, the selected one a solid primary fill. Used on both
 * platforms (Library grid/list, stats period, calendar Month/Agenda, ...).
 * Android renders M3 segmented buttons instead: an outlined full-radius row,
 * the selected segment a tonal (30% primary) fill with a leading check.
 * testIDs: `${testID}` on the track, `${testID}-${value}` per segment (or the
 * option's own `testID`). Android `dense` uses 13px labels and a smaller
 * check (four-way switchers); the height stays 40dp.
 */
export function Segmented<T extends string>({
  value,
  onChange,
  options,
  label,
  size = 'md',
  dense,
  testID = 'segmented',
}: {
  value: T;
  onChange: (v: T) => void;
  options: readonly SegmentedOption<T>[];
  /** Accessible name of the group. */
  label: string;
  size?: 'sm' | 'md' | undefined;
  /** Android only: 13px labels for switchers with many segments. */
  dense?: boolean | undefined;
  testID?: string | undefined;
}) {
  const t = useTokens();
  const sm = !!dense;
  if (useKitPlatform() === 'android') {
    const tonal = mixSolid(t.primary, t.surface, 0.3);
    return (
      <View
        testID={testID}
        accessibilityRole="radiogroup"
        accessibilityLabel={label}
        style={{
          flexDirection: 'row',
          // M3 segmented buttons are 40dp tall at every size (Mobile.css).
          height: 40,
          borderRadius: 999,
          borderWidth: 1,
          borderColor: t.textMuted,
          overflow: 'hidden',
        }}
      >
        {options.map((o, i) => {
          const on = o.value === value;
          return (
            <Pressable
              key={o.value}
              testID={o.testID ?? `${testID}-${o.value}`}
              accessibilityRole="radio"
              accessibilityState={{ checked: on, selected: on }}
              accessibilityLabel={o.label}
              onPress={() => onChange(o.value)}
              style={{
                flex: 1,
                flexDirection: 'row',
                gap: sm ? 4 : 6,
                alignItems: 'center',
                justifyContent: 'center',
                borderLeftWidth: i === 0 ? 0 : 1,
                borderLeftColor: t.textMuted,
                backgroundColor: on ? tonal : TRANSPARENT,
              }}
            >
              {on ? <Check size={sm ? 14 : 16} color={t.text} strokeWidth={2.4} /> : null}
              <Text
                numberOfLines={1}
                style={{
                  fontFamily: fonts.sans.medium,
                  fontSize: sm ? 13 : 14,
                  color: !on && o.tone === 'err' ? t.err : t.text,
                }}
              >
                {o.label}
              </Text>
            </Pressable>
          );
        })}
      </View>
    );
  }
  return (
    <View
      testID={testID}
      accessibilityRole="radiogroup"
      accessibilityLabel={label}
      style={{
        flexDirection: 'row',
        borderRadius: 12,
        borderWidth: 1,
        borderColor: t.border,
        backgroundColor: t.sunken,
        padding: 3,
      }}
    >
      {options.map((o) => {
        const on = o.value === value;
        return (
          <Pressable
            key={o.value}
            testID={o.testID ?? `${testID}-${o.value}`}
            accessibilityRole="radio"
            accessibilityState={{ checked: on, selected: on }}
            accessibilityLabel={o.label}
            onPress={() => onChange(o.value)}
            style={{
              flex: 1,
              height: size === 'sm' ? 32 : 36,
              borderRadius: 9,
              alignItems: 'center',
              justifyContent: 'center',
              backgroundColor: on ? t.primary : TRANSPARENT,
            }}
          >
            <Text
              numberOfLines={1}
              style={{
                fontFamily: fonts.sans.medium,
                fontSize: size === 'sm' ? 13 : 14,
                color: on ? t.primaryFg : o.tone === 'err' ? t.err : t.textMuted,
              }}
            >
              {o.label}
            </Text>
          </Pressable>
        );
      })}
    </View>
  );
}
