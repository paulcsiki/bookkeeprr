import { Pressable, Text, View } from 'react-native';
import { useTokens } from '@/theme/ThemeProvider';
import { fonts } from '@/theme/typography';
import { Glass, Segmented, useKitPlatform, type SegmentedOption } from '@/components/kit';

/**
 * Series detail section tabs on tablets (design `Tabs`): iPad a glass
 * segmented control (max 520 wide), Android M3 primary tabs with a 3dp
 * underline indicator on the selected tab. Same options (and testIDs) as the
 * phone `Segmented`.
 */
export function TabletTabs<T extends string>({
  value,
  onChange,
  options,
  testID = 'series-tabs',
}: {
  value: T;
  onChange: (v: T) => void;
  options: readonly SegmentedOption<T>[];
  testID?: string | undefined;
}) {
  const t = useTokens();
  const android = useKitPlatform() === 'android';
  if (!android) {
    return (
      <Glass radius={15} style={{ maxWidth: 520 }}>
        <Segmented
          size="sm"
          label="Sections"
          testID={testID}
          value={value}
          onChange={onChange}
          options={options}
        />
      </Glass>
    );
  }
  return (
    <View
      testID={testID}
      accessibilityRole="tablist"
      accessibilityLabel="Sections"
      style={{ flexDirection: 'row', borderBottomWidth: 1, borderBottomColor: t.border }}
    >
      {options.map((o) => {
        const on = o.value === value;
        return (
          <Pressable
            key={o.value}
            testID={o.testID ?? `${testID}-${o.value}`}
            accessibilityRole="tab"
            accessibilityState={{ selected: on }}
            accessibilityLabel={o.label}
            onPress={() => onChange(o.value)}
            style={({ pressed }) => ({
              flex: 1,
              height: 48,
              alignItems: 'center',
              justifyContent: 'center',
              backgroundColor: pressed ? t.hover : 'transparent',
            })}
          >
            <Text
              numberOfLines={1}
              style={{
                fontFamily: fonts.sans.medium,
                fontSize: 14.5,
                color: on ? t.primary : t.textMuted,
              }}
            >
              {o.label}
            </Text>
            {on ? (
              <View
                testID={`${o.testID ?? `${testID}-${o.value}`}-indicator`}
                style={{
                  position: 'absolute',
                  left: 24,
                  right: 24,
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
