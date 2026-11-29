import { useEffect, type ReactNode } from 'react';
import { Pressable, Text, View } from 'react-native';
import Animated, {
  Easing,
  useAnimatedStyle,
  useSharedValue,
  withRepeat,
  withTiming,
} from 'react-native-reanimated';
import Svg, { Circle } from 'react-native-svg';
import { AlertTriangle, ArrowDownToLine, CheckCheck, Search } from 'lucide-react-native';
import { useTokens } from '@/theme/ThemeProvider';
import { fonts } from '@/theme/typography';

export interface ActivityState {
  failed: number;
  active: number;
}

/** Spoken label for the activity button (mock wording). */
export function activityLabel(state: ActivityState): string {
  if (state.failed > 0) return `Activity, ${state.failed} failed`;
  if (state.active > 0) return `Activity, ${state.active} downloading`;
  return 'Activity, nothing in progress';
}

/**
 * Activity entry point in the Home header (mock `ActivityButton`); the icon
 * itself tells the state: failed = red warning + red count, busy = spinning
 * primary ring + download arrow + count, idle = muted double check.
 * testID `activity-button`, count badge `activity-button-count`.
 */
export function ActivityButton({
  state,
  onPress,
  testID = 'activity-button',
}: {
  state: ActivityState;
  onPress: () => void;
  testID?: string | undefined;
}) {
  const t = useTokens();
  const failed = state.failed > 0;
  const busy = !failed && state.active > 0;
  const spin = useSharedValue(0);
  useEffect(() => {
    if (!busy) {
      // Assigning a plain value cancels the running repeat.
      spin.value = 0;
      return;
    }
    spin.value = withRepeat(withTiming(360, { duration: 2400, easing: Easing.linear }), -1, false);
  }, [busy, spin]);
  const ringStyle = useAnimatedStyle(() => ({ transform: [{ rotate: `${spin.value}deg` }] }));

  return (
    <Pressable
      testID={testID}
      accessibilityRole="button"
      accessibilityLabel={activityLabel(state)}
      onPress={onPress}
      style={({ pressed }) => ({
        width: 44,
        height: 44,
        borderRadius: 22,
        alignItems: 'center',
        justifyContent: 'center',
        borderWidth: 1,
        borderColor: t.border,
        backgroundColor: pressed ? t.hover : t.elevated,
      })}
    >
      {failed ? (
        <AlertTriangle size={20} color={t.err} />
      ) : busy ? (
        <>
          <Animated.View
            pointerEvents="none"
            style={[{ position: 'absolute', top: -1, left: -1, width: 44, height: 44 }, ringStyle]}
          >
            <Svg width={44} height={44} viewBox="0 0 44 44">
              <Circle
                cx={22}
                cy={22}
                r={20.5}
                fill="none"
                stroke={t.primary}
                strokeWidth={2}
                strokeDasharray="34 96"
                strokeLinecap="round"
              />
            </Svg>
          </Animated.View>
          <ArrowDownToLine size={20} color={t.primary} />
        </>
      ) : (
        <CheckCheck size={20} color={t.textMuted} />
      )}
      {failed || busy ? (
        <View
          testID={`${testID}-count`}
          style={{
            position: 'absolute',
            top: -4,
            right: -4,
            minWidth: 18,
            height: 18,
            paddingHorizontal: 4,
            borderRadius: 9,
            alignItems: 'center',
            justifyContent: 'center',
            borderWidth: 2,
            borderColor: t.bg,
            backgroundColor: failed ? t.err : t.primary,
          }}
        >
          <Text
            style={{
              fontFamily: fonts.mono.medium,
              fontSize: 10,
              lineHeight: 12,
              color: failed ? t.statusFg : t.primaryFg,
            }}
          >
            {failed ? state.failed : state.active}
          </Text>
        </View>
      ) : null}
    </Pressable>
  );
}

/**
 * Material 3 top search bar (Android; mock `AndroidSearchBar`): a 56px
 * `elevated2` pill that opens the search view, with a trailing slot (avatar,
 * filter button). testID `search-bar`.
 */
export function SearchBarButton({
  onOpen,
  trailing,
  placeholder = 'Search your library',
  testID = 'search-bar',
}: {
  onOpen: () => void;
  trailing?: ReactNode | undefined;
  placeholder?: string | undefined;
  testID?: string | undefined;
}) {
  const t = useTokens();
  return (
    <View
      style={{
        flexDirection: 'row',
        alignItems: 'center',
        gap: 4,
        height: 56,
        borderRadius: 28,
        paddingLeft: 16,
        paddingRight: 6,
        backgroundColor: t.elevated2,
      }}
    >
      <Pressable
        testID={testID}
        accessibilityRole="search"
        accessibilityLabel={placeholder}
        onPress={onOpen}
        style={{ flex: 1, height: '100%', flexDirection: 'row', alignItems: 'center', gap: 12 }}
      >
        <Search size={20} color={t.text} />
        <Text
          numberOfLines={1}
          style={{ flex: 1, fontFamily: fonts.sans.regular, fontSize: 16, color: t.textMuted }}
        >
          {placeholder}
        </Text>
      </Pressable>
      {trailing}
    </View>
  );
}
