import { Pressable, Text, View } from 'react-native';
import { useTokens } from '@/theme/ThemeProvider';
import { fonts } from '@/theme/typography';
import { Segmented, useKitPlatform, type SegmentedOption } from '@/components/kit';
import type { ActivityView } from '../model';

/**
 * The section switch (tablet design): iPad a segmented control (max 560),
 * Android M3 primary tabs with a rounded indicator under the selected one.
 * testIDs: the options' own (`tab-downloading`, `tab-blocked`, ...), the group
 * `activity-views`.
 */
export function ActivityTabs({
  value,
  onChange,
  options,
}: {
  value: ActivityView;
  onChange: (v: ActivityView) => void;
  options: readonly SegmentedOption<ActivityView>[];
}) {
  const t = useTokens();
  const android = useKitPlatform() === 'android';
  if (!android) {
    return (
      <View style={{ maxWidth: 560 }}>
        <Segmented
          value={value}
          onChange={onChange}
          options={options}
          label="Activity sections"
          testID="activity-views"
        />
      </View>
    );
  }
  return (
    <View
      testID="activity-views"
      accessibilityRole="tablist"
      accessibilityLabel="Activity sections"
      style={{ flexDirection: 'row', borderBottomWidth: 1, borderBottomColor: t.border }}
    >
      {options.map((o) => {
        const on = o.value === value;
        const color = on ? t.primary : o.tone === 'err' ? t.err : t.textMuted;
        return (
          <Pressable
            key={o.value}
            testID={o.testID ?? `activity-views-${o.value}`}
            accessibilityRole="tab"
            accessibilityState={{ selected: on }}
            onPress={() => onChange(o.value)}
            style={({ pressed }) => ({
              flex: 1,
              height: 48,
              alignItems: 'center',
              justifyContent: 'center',
              backgroundColor: pressed ? t.hover : undefined,
            })}
          >
            <Text style={{ fontFamily: fonts.sans.medium, fontSize: 14.5, color }}>{o.label}</Text>
            {on ? (
              <View
                style={{
                  position: 'absolute',
                  left: 32,
                  right: 32,
                  bottom: 0,
                  height: 3,
                  borderTopLeftRadius: 3,
                  borderTopRightRadius: 3,
                  backgroundColor: t.primary,
                }}
              />
            ) : null}
          </Pressable>
        );
      })}
    </View>
  );
}
